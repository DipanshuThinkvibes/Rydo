-- Why the rider cancelled the seat (picked from the list, or typed in).
ALTER TABLE "bookings" ADD COLUMN "cancel_reason" VARCHAR(200);
