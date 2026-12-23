-- RYDO Campus, Phase 1 "Set up the institute": client kind, Campus roles, licence limits,
-- buses, staff, routes and stops, students, parent access, pickup persons and holidays.

-- Client kind: a company holds Share and Enterprise; a school or college holds only Campus.
CREATE TYPE "OrgKind" AS ENUM ('COMPANY', 'SCHOOL', 'COLLEGE');
ALTER TABLE "organizations" ADD COLUMN "kind" "OrgKind" NOT NULL DEFAULT 'COMPANY';
ALTER TABLE "organizations" ADD COLUMN "campus_settings" JSONB NOT NULL DEFAULT '{}';
-- Clients that already hold Campus are institutes.
UPDATE "organizations" SET "kind" = 'SCHOOL' WHERE id IN (SELECT organization_id FROM "licenses" WHERE product = 'CAMPUS')
  AND id NOT IN (SELECT organization_id FROM "licenses" WHERE product IN ('SHARE', 'ENTERPRISE'));

-- What a licence counts (Campus: students and buses). NULL = no limit.
ALTER TABLE "licenses" ADD COLUMN "seat_limit" INTEGER;
ALTER TABLE "licenses" ADD COLUMN "vehicle_limit" INTEGER;
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_limits_check" CHECK (("seat_limit" IS NULL OR "seat_limit" >= 0) AND ("vehicle_limit" IS NULL OR "vehicle_limit" >= 0));

-- Campus roles (not used in this migration, so adding them inside the transaction is safe).
ALTER TYPE "OrgRole" ADD VALUE 'TRANSPORT_INCHARGE';
ALTER TYPE "OrgRole" ADD VALUE 'PRINCIPAL';
ALTER TYPE "OrgRole" ADD VALUE 'FRONT_OFFICE';
ALTER TYPE "OrgRole" ADD VALUE 'ACCOUNTS';
ALTER TYPE "OrgRole" ADD VALUE 'BUS_DRIVER';
ALTER TYPE "OrgRole" ADD VALUE 'ATTENDANT';
ALTER TYPE "OrgRole" ADD VALUE 'PARENT';
ALTER TYPE "OrgRole" ADD VALUE 'STUDENT';

CREATE TYPE "CampusStaffKind" AS ENUM ('DRIVER', 'ATTENDANT');
CREATE TYPE "PoliceCheck" AS ENUM ('PENDING', 'VERIFIED', 'FAILED');
CREATE TYPE "StudentTransport" AS ENUM ('ACTIVE', 'STOPPED');
CREATE TYPE "GuardianLinkStatus" AS ENUM ('INVITED', 'PENDING', 'APPROVED', 'REMOVED');

CREATE TABLE "campus_buses" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "number" TEXT NOT NULL,
  "plate_number" TEXT NOT NULL,
  "seats" INTEGER NOT NULL,
  "has_cctv" BOOLEAN NOT NULL DEFAULT false,
  "has_gps" BOOLEAN NOT NULL DEFAULT false,
  "in_workshop" BOOLEAN NOT NULL DEFAULT false,
  "fitness_until" DATE,
  "insurance_until" DATE,
  "permit_until" DATE,
  "puc_until" DATE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "campus_buses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campus_buses_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "campus_buses_seats_check" CHECK ("seats" BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX "campus_buses_organization_id_plate_number_key" ON "campus_buses"("organization_id", "plate_number");

CREATE TABLE "campus_staff" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "kind" "CampusStaffKind" NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "email" CITEXT,
  "membership_id" UUID,
  "police_check" "PoliceCheck" NOT NULL DEFAULT 'PENDING',
  "licence_number" TEXT,
  "licence_until" DATE,
  "on_leave_from" DATE,
  "on_leave_until" DATE,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "campus_staff_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campus_staff_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "campus_staff_membership_id_key" ON "campus_staff"("membership_id");
CREATE INDEX "campus_staff_organization_id_kind_idx" ON "campus_staff"("organization_id", "kind");

CREATE TABLE "campus_routes" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "bus_id" UUID,
  "driver_id" UUID,
  "attendant_id" UUID,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "campus_routes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campus_routes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "campus_routes_bus_id_fkey" FOREIGN KEY ("bus_id") REFERENCES "campus_buses"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "campus_routes_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "campus_staff"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "campus_routes_attendant_id_fkey" FOREIGN KEY ("attendant_id") REFERENCES "campus_staff"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "campus_routes_organization_id_name_key" ON "campus_routes"("organization_id", "name");

CREATE TABLE "campus_route_stops" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "route_id" UUID NOT NULL,
  "position" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "landmark" TEXT,
  "lat" DOUBLE PRECISION NOT NULL,
  "lng" DOUBLE PRECISION NOT NULL,
  "pickup_time" TEXT NOT NULL,
  "drop_time" TEXT NOT NULL,
  "monthly_fee" INTEGER,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "campus_route_stops_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campus_route_stops_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "campus_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "campus_route_stops_times_check" CHECK ("pickup_time" ~ '^[0-2][0-9]:[0-5][0-9]$' AND "drop_time" ~ '^[0-2][0-9]:[0-5][0-9]$')
);
CREATE INDEX "campus_route_stops_route_id_position_idx" ON "campus_route_stops"("route_id", "position");

CREATE TABLE "students" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "admission_no" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "class_name" TEXT NOT NULL,
  "section" TEXT,
  "stop_id" UUID,
  "transport" "StudentTransport" NOT NULL DEFAULT 'ACTIVE',
  "staff_note" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "students_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "students_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "students_stop_id_fkey" FOREIGN KEY ("stop_id") REFERENCES "campus_route_stops"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "students_organization_id_admission_no_key" ON "students"("organization_id", "admission_no");
CREATE INDEX "students_organization_id_stop_id_idx" ON "students"("organization_id", "stop_id");

CREATE TABLE "guardian_links" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "relation" TEXT NOT NULL,
  "email" CITEXT NOT NULL,
  "phone" TEXT,
  "membership_id" UUID,
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "status" "GuardianLinkStatus" NOT NULL DEFAULT 'INVITED',
  "invited_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "decided_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "guardian_links_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "guardian_links_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "guardian_links_student_id_email_key" ON "guardian_links"("student_id", "email");
CREATE INDEX "guardian_links_organization_id_status_idx" ON "guardian_links"("organization_id", "status");

CREATE TABLE "pickup_persons" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "relation" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "approved" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "pickup_persons_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pickup_persons_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "campus_holidays" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "date" DATE NOT NULL,
  "name" TEXT NOT NULL,
  CONSTRAINT "campus_holidays_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campus_holidays_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "campus_holidays_organization_id_date_key" ON "campus_holidays"("organization_id", "date");
