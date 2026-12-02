import { z } from 'zod';
import { placeSchema } from './maps';
import { CAR_TYPES, type CarType } from './drivers';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time like 08:30');

/** What a verified driver publishes once; rides are generated from it for the next 14 days. */
export const ridePlanSchema = z
  .object({
    vehicleId: z.string().uuid(),
    origin: placeSchema,
    destination: placeSchema,
    departTime: hhmm,
    returnTime: hhmm.optional(),
    daysOfWeek: z.array(z.number().int().min(1).max(7)).max(7).default([]),
    oneOffDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    seats: z.number().int().min(1).max(6),
    womenOnly: z.boolean().default(false),
    notes: z.string().trim().max(200).optional(),
  })
  .refine((p) => p.daysOfWeek.length > 0 || !!p.oneOffDate, { message: 'Pick repeat days or a date', path: ['daysOfWeek'] });
export type RidePlanInput = z.infer<typeof ridePlanSchema>;

/**
 * Editing a posted ride (PATCH /ride-plans/:id). Route and days stay as published; times, seats and women-only can change.
 * returnTime null removes the return trip. notifyRiders: tell booked riders whose ride time changed.
 */
export const ridePlanEditSchema = z
  .object({
    departTime: hhmm.optional(),
    returnTime: hhmm.nullable().optional(),
    seats: z.number().int().min(1).max(6).optional(),
    womenOnly: z.boolean().optional(),
    notifyRiders: z.boolean().default(false),
  })
  .refine((v) => v.departTime !== undefined || v.returnTime !== undefined || v.seats !== undefined || v.womenOnly !== undefined, { message: 'Nothing to change' });
export type RidePlanEdit = z.infer<typeof ridePlanEditSchema>;

/** GET /ride-plans/:id: a posted ride with its upcoming rides. */
export interface RidePlanView {
  id: string;
  active: boolean;
  originLabel: string;
  destinationLabel: string;
  departTime: string;
  returnTime: string | null;
  daysOfWeek: number[];
  oneOffDate: string | null;
  seats: number;
  womenOnly: boolean;
  vehicle: { id: string; make: string; model: string; plateNumber: string; type: 'CAR' | 'BIKE'; seatCapacity: number };
  /** Upcoming rides (not cancelled), soonest first. leg: OUT = leave time, RETURN = return time. */
  rides: { id: string; departAt: string; status: string; leg: 'OUT' | 'RETURN'; seatsBooked: number; seatsTotal: number; riders: number }[];
  /** People booked on upcoming rides (each counted once). */
  bookedRiders: number;
}

export const RIDE_DAYS_AHEAD = 14;
/** A one-off ride can be published up to this many days ahead (its ride is created once it is within RIDE_DAYS_AHEAD). */
export const ONE_OFF_DAYS_AHEAD = 60;

/** A rider always books one seat (search, seat request and waitlist). Drivers still offer several seats. */
export const RIDER_SEATS = 1;
const riderSeats = z.number().int().min(1).max(RIDER_SEATS, { message: 'A rider can book one seat.' }).default(RIDER_SEATS);

export const rideSearchSchema = z.object({
  pickup: placeSchema,
  drop: placeSchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fromTime: hhmm,
  toTime: hhmm,
  seats: riderSeats,
  vehicleType: z.enum(['CAR', 'BIKE']).optional(),
  /** Only these car types (CAR_TYPES). Rides whose car type is not set never match a car-type filter. */
  carTypes: z.array(z.enum(CAR_TYPES)).min(1).max(CAR_TYPES.length).optional(),
  /** true = AC only, false = non-AC only, left out = either. */
  ac: z.boolean().optional(),
  womenOnly: z.boolean().default(false),
});
export type RideSearch = z.infer<typeof rideSearchSchema>;

/** POST /rides/search/alternatives: when the search finds little, the same day at other times and the next two days. */
export interface RideAlternatives {
  sameDay: RideMatch[];
  nextDays: { date: string; rides: RideMatch[] }[];
}

export interface RideMatch {
  rideId: string;
  score: number;
  reasons: string[];
  departAt: string;
  pickupEta: string;
  dropEta: string;
  pickupDistanceMeters: number;
  dropDistanceMeters: number;
  /**
   * A suggestion, not a direct match: the route passes further than the company's pickup distance from the pickup or
   * drop (up to a few km), or the ride starts or ends somewhere between them. The rider meets the car at `pickupPoint`
   * and leaves it at `dropPoint` (the nearest spots on the driver's route).
   */
  nearby: boolean;
  pickupPoint: { lat: number; lng: number };
  dropPoint: { lat: number; lng: number };
  seatsLeft: number;
  womenOnly: boolean;
  alreadyRequested: boolean;
  /** My own open request on this ride, if any (ACCEPTED = I'm booked). */
  requestStatus: 'PENDING' | 'ACCEPTED' | null;
  /** The rider saved this driver as a preferred driver. */
  preferred: boolean;
  /** `photoUrl` is the driver's profile photo, so the rider can check who arrives. */
  driver: { membershipId: string; name: string; rating: number | null; ratingCount: number; photoUrl?: string | null };
  /** `verified` = the vehicle passed RYDO's vehicle check. `photoUrl` = its front photo. */
  vehicle: { type: 'CAR' | 'BIKE'; carType: CarType | null; make: string; model: string; color: string; plateNumber: string; hasAc: boolean; verified?: boolean; photoUrl?: string | null };
  from: string;
  to: string;
  /** The driver's road route as an encoded polyline (simplified for maps). */
  route: string | null;
}

export const rideRequestSchema = z.object({
  pickup: placeSchema,
  drop: placeSchema,
  seats: riderSeats,
  autoRematch: z.boolean().default(true),
});
export type RideRequestInput = z.infer<typeof rideRequestSchema>;

/** Ride history pages: newest first, 30 at a time; pass the last item's time as `before` for the next page. */
export const historyQuerySchema = z.object({ before: z.string().datetime().optional() });
export type HistoryQuery = z.infer<typeof historyQuerySchema>;
export const HISTORY_PAGE = 30;

export const cancelSchema = z.object({ reason: z.string().trim().max(200).optional() });

export const adminRidesQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['SCHEDULED', 'FULL', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
});