-- RYDO Share extras: ride alerts, regular riders, rider comfort preferences.
ALTER TABLE "users" ADD COLUMN "ride_preferences" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE "ride_alerts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "rider_membership_id" UUID NOT NULL,
    "criteria" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notified_ride_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "last_notified_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ride_alerts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ride_alerts_organization_id_active_idx" ON "ride_alerts"("organization_id", "active");
CREATE INDEX "ride_alerts_rider_membership_id_idx" ON "ride_alerts"("rider_membership_id");

CREATE TYPE "RegularRideStatus" AS ENUM ('PENDING', 'ACTIVE', 'DECLINED', 'STOPPED');
CREATE TABLE "regular_rides" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "ride_plan_id" UUID NOT NULL,
    "rider_membership_id" UUID NOT NULL,
    "driver_membership_id" UUID NOT NULL,
    "leg" TEXT NOT NULL,
    "pickup_label" TEXT NOT NULL,
    "pickup_lat" DOUBLE PRECISION NOT NULL,
    "pickup_lng" DOUBLE PRECISION NOT NULL,
    "drop_label" TEXT NOT NULL,
    "drop_lat" DOUBLE PRECISION NOT NULL,
    "drop_lng" DOUBLE PRECISION NOT NULL,
    "status" "RegularRideStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ,
    "stopped_at" TIMESTAMPTZ,
    CONSTRAINT "regular_rides_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "regular_rides_ride_plan_id_status_idx" ON "regular_rides"("ride_plan_id", "status");
CREATE INDEX "regular_rides_rider_membership_id_status_idx" ON "regular_rides"("rider_membership_id", "status");
CREATE INDEX "regular_rides_driver_membership_id_status_idx" ON "regular_rides"("driver_membership_id", "status");
