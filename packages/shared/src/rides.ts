import { z } from 'zod';
import { placeSchema } from './maps';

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

export const RIDE_DAYS_AHEAD = 14;

export const rideSearchSchema = z.object({
  pickup: placeSchema,
  drop: placeSchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fromTime: hhmm,
  toTime: hhmm,
  seats: z.number().int().min(1).max(4).default(1),
  vehicleType: z.enum(['CAR', 'BIKE']).optional(),
  /** Only these car types (Hatchback / Sedan / SUV). Rides whose car type is not set never match a car-type filter. */
  carTypes: z.array(z.enum(['HATCHBACK', 'SEDAN', 'SUV'])).min(1).max(3).optional(),
  /** true = AC only, false = non-AC only, left out = either. */
  ac: z.boolean().optional(),
  womenOnly: z.boolean().default(false),
});
/**
 * How a rider's pickup and drop are matched to a ride. The drop must be the same place as the ride's drop (within DROP_SAME_METERS).
 * The pickup is not a fixed cut-off: any ride whose route passes within PICKUP_MAX_METERS is shown, and the closer the pickup the higher
 * the match percent (full marks inside the company's own pickup distance).
 */
export const DROP_SAME_METERS = 1000;
export const PICKUP_MAX_METERS = 5000;

export type RideSearch = z.infer<typeof rideSearchSchema>;

export interface RideMatch {
  rideId: string;
  /** The driver's company. `otherCompany` = a ride from another company in the shared network. */
  company?: string;
  otherCompany?: boolean;
  score: number;
  reasons: string[];
  departAt: string;
  pickupEta: string;
  dropEta: string;
  pickupDistanceMeters: number;
  dropDistanceMeters: number;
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
  vehicle: { type: 'CAR' | 'BIKE'; carType: 'HATCHBACK' | 'SEDAN' | 'SUV' | null; make: string; model: string; color: string; plateNumber: string; hasAc: boolean; verified?: boolean; photoUrl?: string | null };
  from: string;
  to: string;
  /** The driver's road route as an encoded polyline (simplified for maps). */
  route: string | null;
}

export const rideRequestSchema = z.object({
  pickup: placeSchema,
  drop: placeSchema,
  seats: z.number().int().min(1).max(4).default(1),
  autoRematch: z.boolean().default(true),
});
export type RideRequestInput = z.infer<typeof rideRequestSchema>;

export const cancelSchema = z.object({ reason: z.string().trim().max(200).optional() });

export const adminRidesQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['SCHEDULED', 'FULL', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
});