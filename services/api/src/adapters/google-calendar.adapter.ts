import { HttpStatus, Injectable } from '@nestjs/common';
import { env } from '../config/env';
import { AppError } from '../common/app-error';

/** One ride as an event in the person's "RYDO rides" calendar. */
export interface CalendarEventInput {
  summary: string;
  description: string;
  location: string;
  start: Date;
  end: Date;
  timeZone: string;
  reminderMinutes: number;
  colorId: string;
  /** Kept in the event's private properties, so it can be traced back to the ride. */
  rideId: string;
}

export interface BusyTime {
  start: string;
  end: string;
}

/** Google said the person took RYDO's access back (or it expired). They have to connect again. */
export class CalendarAccessRevoked extends Error {}

/**
 * Google Calendar for one person. Feature code depends on this, not on Google's web addresses.
 * Scopes are narrow: RYDO may manage only the calendar it made, and see free/busy times (never titles) of the rest.
 */
export interface GoogleCalendarAdapter {
  /** False when the server has no Google client id and secret: the calendar feature is off. */
  available(): boolean;
  authUrl(state: string, redirectUri: string): string;
  /** Exchanges the code Google returned for a lasting refresh token and the Google account's email. */
  exchangeCode(code: string, redirectUri: string): Promise<{ refreshToken: string; email: string }>;
  /** Short-lived access token. Throws CalendarAccessRevoked when Google refuses the refresh token. */
  accessToken(refreshToken: string): Promise<string>;
  createCalendar(token: string, name: string, timeZone: string): Promise<string>;
  deleteCalendar(token: string, calendarId: string): Promise<void>;
  /** Busy times in the person's main calendar between the two moments. */
  busy(token: string, from: Date, to: Date, timeZone: string): Promise<BusyTime[]>;
  /** Creates the event, or updates it when eventId is given. Returns the event id. */
  putEvent(token: string, calendarId: string, eventId: string | null, e: CalendarEventInput): Promise<string>;
  deleteEvent(token: string, calendarId: string, eventId: string): Promise<void>;
  revoke(refreshToken: string): Promise<void>;
}
export const GOOGLE_CALENDAR = Symbol('GOOGLE_CALENDAR');

export const CALENDAR_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.app.created', 'https://www.googleapis.com/auth/calendar.freebusy'];

const API = 'https://www.googleapis.com/calendar/v3';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

const unreachable = () => new AppError('CALENDAR_UNAVAILABLE', 'We could not reach Google Calendar. Please try again in a moment.', HttpStatus.SERVICE_UNAVAILABLE);

/** Talks to Google over HTTPS with fetch. No extra package needed. */
@Injectable()
export class HttpGoogleCalendar implements GoogleCalendarAdapter {
  available() {
    const e = env();
    return !!(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
  }

  authUrl(state: string, redirectUri: string) {
    const q = new URLSearchParams({
      client_id: env().GOOGLE_CLIENT_ID ?? '',
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: CALENDAR_SCOPES.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  }

  private async token(body: Record<string, string>) {
    const e = env();
    let res: Response;
    try {
      res = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ ...body, client_id: e.GOOGLE_CLIENT_ID ?? '', client_secret: e.GOOGLE_CLIENT_SECRET ?? '' }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw unreachable();
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, string>;
    return { ok: res.ok, json };
  }

  async exchangeCode(code: string, redirectUri: string) {
    const { ok, json } = await this.token({ code, redirect_uri: redirectUri, grant_type: 'authorization_code' });
    if (!ok || !json.refresh_token) throw new AppError('CALENDAR_DENIED', 'Google did not give access to your calendar. Please try again.', HttpStatus.BAD_REQUEST);
    const granted = (json.scope ?? '').split(' ');
    if (!CALENDAR_SCOPES.slice(2).every((s) => granted.includes(s))) {
      await this.revoke(json.refresh_token).catch(() => undefined);
      throw new AppError('CALENDAR_DENIED', 'Please tick both calendar boxes on the Google screen: RYDO needs its own calendar and your free/busy times.', HttpStatus.BAD_REQUEST);
    }
    // The ID token came straight from Google over HTTPS, so its contents can be read without another check.
    const payload = JSON.parse(Buffer.from((json.id_token ?? '..').split('.')[1] ?? '', 'base64url').toString('utf8') || '{}') as { email?: string };
    return { refreshToken: json.refresh_token, email: (payload.email ?? '').toLowerCase() };
  }

  async accessToken(refreshToken: string) {
    const { ok, json } = await this.token({ refresh_token: refreshToken, grant_type: 'refresh_token' });
    if (!ok) {
      if (json.error === 'invalid_grant') throw new CalendarAccessRevoked();
      throw unreachable();
    }
    return json.access_token;
  }

  private async call<T>(token: string, method: string, path: string, body?: object): Promise<T | null> {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw unreachable();
    }
    if (res.status === 401) throw new CalendarAccessRevoked();
    // Already gone is fine when deleting.
    if (method === 'DELETE' && (res.status === 404 || res.status === 410)) return null;
    if (!res.ok) throw unreachable();
    return res.status === 204 ? null : ((await res.json()) as T);
  }

  async createCalendar(token: string, name: string, timeZone: string) {
    const c = await this.call<{ id: string }>(token, 'POST', '/calendars', { summary: name, description: 'Your RYDO carpool rides. RYDO keeps this calendar up to date.', timeZone });
    return c!.id;
  }

  async deleteCalendar(token: string, calendarId: string) {
    await this.call(token, 'DELETE', `/calendars/${encodeURIComponent(calendarId)}`);
  }

  async busy(token: string, from: Date, to: Date, timeZone: string) {
    const r = await this.call<{ calendars: Record<string, { busy?: BusyTime[] }> }>(token, 'POST', '/freeBusy', { timeMin: from.toISOString(), timeMax: to.toISOString(), timeZone, items: [{ id: 'primary' }] });
    return r?.calendars?.primary?.busy ?? [];
  }

  async putEvent(token: string, calendarId: string, eventId: string | null, e: CalendarEventInput) {
    const body = {
      summary: e.summary,
      description: e.description,
      location: e.location,
      start: { dateTime: e.start.toISOString(), timeZone: e.timeZone },
      end: { dateTime: e.end.toISOString(), timeZone: e.timeZone },
      colorId: e.colorId,
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: e.reminderMinutes }] },
      extendedProperties: { private: { rydoRideId: e.rideId } },
    };
    const cal = encodeURIComponent(calendarId);
    const r = eventId
      ? await this.call<{ id: string }>(token, 'PATCH', `/calendars/${cal}/events/${encodeURIComponent(eventId)}`, body)
      : await this.call<{ id: string }>(token, 'POST', `/calendars/${cal}/events`, body);
    return r!.id;
  }

  async deleteEvent(token: string, calendarId: string, eventId: string) {
    await this.call(token, 'DELETE', `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`);
  }

  async revoke(refreshToken: string) {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refreshToken)}`, { method: 'POST', signal: AbortSignal.timeout(8000) }).catch(() => undefined);
  }
}
