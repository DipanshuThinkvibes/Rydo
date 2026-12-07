import { z } from 'zod';
import { placeSchema } from './maps';

/** RYDO Share extras for employees: ride alerts, regular riders, and comfort preferences. */

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time like 08:30');

// ── Ride alerts ──

/** One person keeps at most this many alerts. */
export const RIDE_ALERTS_MAX = 5;
/** Alerts look this many days ahead for new rides. */
export const RIDE_ALERT_DAYS_AHEAD = 7;

/** POST /me/ride-alerts: tell me when a new ride matches this route on these weekdays and times. */
export const rideAlertSchema = z
  .object({
    pickup: placeSchema,
    drop: placeSchema,
    /** 1 = Monday … 7 = Sunday. */
    daysOfWeek: z.array(z.number().int().min(1).max(7)).min(1, 'Pick at least one day').max(7),
    fromTime: hhmm,
    toTime: hhmm,
    vehicleType: z.enum(['CAR', 'BIKE']).optional(),
    womenOnly: z.boolean().default(false),
  })
  .refine((a) => a.fromTime < a.toTime, { message: 'The end time must be after the start time', path: ['toTime'] });
export type RideAlertInput = z.infer<typeof rideAlertSchema>;

export interface RideAlertView {
  id: string;
  criteria: RideAlertInput;
  active: boolean;
  lastNotifiedAt: string | null;
  createdAt: string;
}

// ── Regular riders ──

/** POST /rides/:rideId/regular: ride this leg of the driver's posted ride every day it runs. */
export const regularRideSchema = z.object({ pickup: placeSchema, drop: placeSchema });
export type RegularRideInput = z.infer<typeof regularRideSchema>;
/** Regular riders are booked this many days ahead (the same window rides are published for). */
export const REGULAR_DAYS_AHEAD = 14;

export interface RegularRideView {
  id: string;
  status: 'PENDING' | 'ACTIVE' | 'DECLINED' | 'STOPPED';
  leg: 'OUT' | 'RETURN';
  ridePlanId: string;
  pickupLabel: string;
  dropLabel: string;
  createdAt: string;
  /** The other person: the driver for the rider, the rider for the driver. */
  with: { membershipId: string; name: string; photoUrl: string | null };
  /** The posted ride: route and the time of this leg. */
  plan: { from: string; to: string; time: string; daysOfWeek: number[] };
  /** Seats booked from now on through this arrangement. */
  upcomingBookings: number;
}

// ── Comfort preferences ──

/** What a rider likes in a ride; drivers set the same keys as their "ride rules". */
export const RIDE_PREFERENCE_KEYS = ['quiet', 'musicOk', 'ac', 'noSmoking'] as const;
export type RidePreferenceKey = (typeof RIDE_PREFERENCE_KEYS)[number];
export const RIDE_PREFERENCE_LABEL: Record<RidePreferenceKey, string> = { quiet: 'Quiet ride', musicOk: 'Music is fine', ac: 'AC on', noSmoking: 'No smoking' };
/** PATCH /me/ride-preferences: only the keys sent change. */
export const ridePreferencesSchema = z
  .object({ quiet: z.boolean(), musicOk: z.boolean(), ac: z.boolean(), noSmoking: z.boolean() })
  .partial()
  .refine((p) => Object.keys(p).length > 0, { message: 'Nothing to change' });
export type RidePreferences = Partial<Record<RidePreferenceKey, boolean>>;

