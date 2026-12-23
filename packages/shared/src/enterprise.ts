import { z } from 'zod';

export const enterpriseShiftSchema = z.enum(['MORNING', 'EVENING', 'FLEX']);
export type EnterpriseShift = z.infer<typeof enterpriseShiftSchema>;
export const enterpriseVehicleStatusSchema = z.enum(['READY', 'MAINTENANCE', 'INACTIVE']);
export const enterpriseBookingStatusSchema = z.enum(['REQUESTED', 'CONFIRMED', 'CANCELLED']);

export const enterpriseVehicleSchema = z.object({
  name: z.string().trim().min(2).max(80),
  plateNumber: z.string().trim().min(3).max(30),
  type: z.string().trim().min(2).max(40),
  capacity: z.number().int().min(1).max(100),
  vendor: z.string().trim().max(120).optional().default(''),
  driverName: z.string().trim().max(100).optional().default(''),
  driverPhone: z.string().trim().max(30).optional().default(''),
  status: enterpriseVehicleStatusSchema.default('READY'),
});
export type EnterpriseVehicleInput = z.infer<typeof enterpriseVehicleSchema>;

export const enterpriseRouteSchema = z.object({
  name: z.string().trim().min(2).max(100),
  shift: enterpriseShiftSchema,
  origin: z.string().trim().min(2).max(160),
  destination: z.string().trim().min(2).max(160),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  capacity: z.number().int().min(1).max(100),
  vehicleId: z.string().uuid().nullable().optional(),
  active: z.boolean().default(true),
});
export type EnterpriseRouteInput = z.infer<typeof enterpriseRouteSchema>;

export const enterpriseStopSchema = z.object({
  name: z.string().trim().min(2).max(120),
  sequence: z.number().int().min(1).max(100),
  pickupTime: z.string().regex(/^\d{2}:\d{2}$/),
});
export type EnterpriseStopInput = z.infer<typeof enterpriseStopSchema>;

export const enterpriseBookingSchema = z.object({
  membershipId: z.string().uuid(),
  routeId: z.string().uuid(),
  travelDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(300).optional().default(''),
});
export type EnterpriseBookingInput = z.infer<typeof enterpriseBookingSchema>;
