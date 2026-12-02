import { z } from 'zod';

/**
 * Google Calendar for riders and drivers. RYDO keeps each person's rides in a calendar of its own ("RYDO rides") in
 * their Google account, with a reminder before every ride. RYDO checks only free/busy times in their main calendar to
 * spot clashes; it never reads the titles of their own events.
 */

/** Minutes before a ride that the reminder pops up. */
export const CALENDAR_REMINDER_MINUTES = [5, 10, 15, 30, 60] as const;
export const CALENDAR_REMINDER_DEFAULT = 15;

/**
 * What wins when a ride clashes with something already in the person's own calendar.
 * ASK: leave the ride out until they choose. RIDE: add the ride anyway. EVENT: their own event wins, the ride stays out.
 */
export const CALENDAR_PRIORITIES = ['ASK', 'RIDE', 'EVENT'] as const;
export type CalendarPriority = (typeof CALENDAR_PRIORITIES)[number];
export const CALENDAR_PRIORITY_LABEL: Record<CalendarPriority, string> = {
  ASK: 'Ask me each time',
  RIDE: 'My ride comes first',
  EVENT: 'My own events come first',
};

/** Google Calendar event colours (Google's own ids). */
export const CALENDAR_COLORS = [
  { id: '7', label: 'Peacock', hex: '#039BE5' },
  { id: '2', label: 'Sage', hex: '#33B679' },
  { id: '10', label: 'Basil', hex: '#0B8043' },
  { id: '5', label: 'Banana', hex: '#F6BF26' },
  { id: '6', label: 'Tangerine', hex: '#F4511E' },
  { id: '11', label: 'Tomato', hex: '#D50000' },
  { id: '4', label: 'Flamingo', hex: '#E67C73' },
  { id: '3', label: 'Grape', hex: '#8E24AA' },
  { id: '1', label: 'Lavender', hex: '#7986CB' },
  { id: '9', label: 'Blueberry', hex: '#3F51B5' },
  { id: '8', label: 'Graphite', hex: '#616161' },
] as const;
const colorIds = CALENDAR_COLORS.map((c) => c.id) as [string, ...string[]];

/** The browser sends what Google put in the address after the person allowed access. */
export const calendarConnectSchema = z.object({
  code: z.string().min(10).max(2048),
  state: z.string().min(10).max(1024),
});
export type CalendarConnect = z.infer<typeof calendarConnectSchema>;

export const calendarSettingsSchema = z
  .object({
    autoAdd: z.boolean(),
    reminderMinutes: z.number().int().refine((n) => (CALENDAR_REMINDER_MINUTES as readonly number[]).includes(n), 'Choose 5, 10, 15, 30 or 60 minutes'),
    colorId: z.enum(colorIds),
    conflictPriority: z.enum(CALENDAR_PRIORITIES),
  })
  .partial();
export type CalendarSettings = z.infer<typeof calendarSettingsSchema>;

/** The per-ride switch: keep this ride in the calendar or not. */
export const calendarRideSchema = z.object({ included: z.boolean() });

/** The person's choice for one clash. */
export const calendarResolveSchema = z.object({ priority: z.enum(['RIDE', 'EVENT']) });
export type CalendarResolve = z.infer<typeof calendarResolveSchema>;

/** Where a ride stands in the person's calendar. */
export type CalendarRideState = 'IN_CALENDAR' | 'OFF' | 'CLASH' | 'EVENT_FIRST' | 'WAITING';

export interface CalendarRideView {
  rideId: string;
  role: 'RIDER' | 'DRIVER';
  state: CalendarRideState;
  included: boolean;
  departAt: string;
  endsAt: string;
  title: string;
  /** Busy times in their own calendar that overlap this ride. */
  busy: { start: string; end: string }[];
  /** Set when they chose for a clash: RIDE_FIRST or EVENT_FIRST. */
  decision: 'RIDE_FIRST' | 'EVENT_FIRST' | null;
}

export interface CalendarView {
  /** False when RYDO has not set up Google Calendar on this server. */
  available: boolean;
  connected: boolean;
  /** Google said access was taken back: connect again. */
  needsReconnect: boolean;
  googleEmail: string | null;
  autoAdd: boolean;
  reminderMinutes: number;
  colorId: string;
  conflictPriority: CalendarPriority;
  lastSyncedAt: string | null;
  lastError: string | null;
  rides: CalendarRideView[];
}
