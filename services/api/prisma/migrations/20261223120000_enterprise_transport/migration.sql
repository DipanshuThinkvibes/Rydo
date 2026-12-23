-- RYDO Enterprise: practical company transport operations.
CREATE TYPE "EnterpriseVehicleStatus" AS ENUM ('READY', 'MAINTENANCE', 'INACTIVE');
CREATE TYPE "EnterpriseShift" AS ENUM ('MORNING', 'EVENING', 'FLEX');
CREATE TYPE "EnterpriseBookingStatus" AS ENUM ('REQUESTED', 'CONFIRMED', 'CANCELLED');

CREATE TABLE "enterprise_vehicles" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "plate_number" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "capacity" INTEGER NOT NULL,
  "vendor" TEXT,
  "driver_name" TEXT,
  "driver_phone" TEXT,
  "status" "EnterpriseVehicleStatus" NOT NULL DEFAULT 'READY',
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "enterprise_vehicles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "enterprise_vehicles_organization_id_plate_number_key" ON "enterprise_vehicles"("organization_id", "plate_number");
CREATE INDEX "enterprise_vehicles_organization_id_status_idx" ON "enterprise_vehicles"("organization_id", "status");
ALTER TABLE "enterprise_vehicles" ADD CONSTRAINT "enterprise_vehicles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "enterprise_routes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID NOT NULL,
  "vehicle_id" UUID,
  "name" TEXT NOT NULL,
  "shift" "EnterpriseShift" NOT NULL,
  "origin" TEXT NOT NULL,
  "destination" TEXT NOT NULL,
  "start_time" TEXT NOT NULL,
  "end_time" TEXT NOT NULL,
  "capacity" INTEGER NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "enterprise_routes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "enterprise_routes_organization_id_active_idx" ON "enterprise_routes"("organization_id", "active");
ALTER TABLE "enterprise_routes" ADD CONSTRAINT "enterprise_routes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "enterprise_routes" ADD CONSTRAINT "enterprise_routes_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "enterprise_vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "enterprise_route_stops" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "route_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "pickup_time" TEXT NOT NULL,
  CONSTRAINT "enterprise_route_stops_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "enterprise_route_stops_route_id_sequence_key" ON "enterprise_route_stops"("route_id", "sequence");
ALTER TABLE "enterprise_route_stops" ADD CONSTRAINT "enterprise_route_stops_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "enterprise_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "enterprise_bookings" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID NOT NULL,
  "membership_id" UUID NOT NULL,
  "route_id" UUID NOT NULL,
  "travel_date" DATE NOT NULL,
  "status" "EnterpriseBookingStatus" NOT NULL DEFAULT 'REQUESTED',
  "notes" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "enterprise_bookings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "enterprise_bookings_membership_id_route_id_travel_date_key" ON "enterprise_bookings"("membership_id", "route_id", "travel_date");
CREATE INDEX "enterprise_bookings_organization_id_travel_date_status_idx" ON "enterprise_bookings"("organization_id", "travel_date", "status");
ALTER TABLE "enterprise_bookings" ADD CONSTRAINT "enterprise_bookings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "enterprise_bookings" ADD CONSTRAINT "enterprise_bookings_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "enterprise_bookings" ADD CONSTRAINT "enterprise_bookings_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "enterprise_routes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
