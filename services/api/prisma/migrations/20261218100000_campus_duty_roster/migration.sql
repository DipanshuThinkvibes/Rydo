-- RYDO Campus W-05 Duty roster: one-day crew changes for leave or breakdown.
CREATE TYPE "CampusCoverReason" AS ENUM ('LEAVE', 'BREAKDOWN', 'OTHER');

CREATE TABLE "campus_duty_changes" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "route_id" UUID NOT NULL,
  "date" DATE NOT NULL,
  "bus_id" UUID,
  "driver_id" UUID,
  "attendant_id" UUID,
  "reason" "CampusCoverReason" NOT NULL,
  "note" TEXT,
  "created_by_user_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "campus_duty_changes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campus_duty_changes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "campus_duty_changes_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "campus_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "campus_duty_changes_bus_id_fkey" FOREIGN KEY ("bus_id") REFERENCES "campus_buses"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "campus_duty_changes_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "campus_staff"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "campus_duty_changes_attendant_id_fkey" FOREIGN KEY ("attendant_id") REFERENCES "campus_staff"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "campus_duty_changes_route_id_date_key" ON "campus_duty_changes"("route_id", "date");
CREATE INDEX "campus_duty_changes_organization_id_date_idx" ON "campus_duty_changes"("organization_id", "date");
