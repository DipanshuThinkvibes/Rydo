-- RYDO Campus: adds the Campus tables and the demo school "Greenfield Public School" with its logins.
-- Safe to run more than once. Password for the office logins and admin@rydo.local (if it had none): Rydo@2026
-- Run from the TV-RYDO folder (PowerShell):
--   docker compose cp campus-users.sql db:/tmp/campus-users.sql
--   docker compose exec db psql -U rydo -d rydo -v ON_ERROR_STOP=1 -f /tmp/campus-users.sql
\set ON_ERROR_STOP on

-- ───────── Part 1: Campus tables (the same as the two Campus migrations; recorded so Prisma won't run them again) ─────────
DO $mig$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE migration_name = '20261215100000_campus_setup' AND finished_at IS NOT NULL) THEN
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
    INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
    VALUES ('2d998195-4c6c-478f-bb50-2dbb9312bd8e', '8d2d1cab489cdde7e96f31af3267018df865858298bd825493bfd99fe60377f4', now(), '20261215100000_campus_setup', NULL, NULL, now(), 1);
    RAISE NOTICE 'Applied 20261215100000_campus_setup';
  ELSE
    RAISE NOTICE '20261215100000_campus_setup was already applied';
  END IF;
END
$mig$;

DO $mig$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE migration_name = '20261215110000_license_add_ons' AND finished_at IS NOT NULL) THEN
    -- Paid extras on a licence (RYDO Campus: Fees, SMS, RFID). Switched on per institute in the owner console.
    ALTER TABLE "licenses" ADD COLUMN "add_ons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
    INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
    VALUES ('46cc35a8-a06b-4a50-9f1b-9d65f80bddf9', '86b501b3d611315107ee33770b33932d69f70f75184f2052f494a2e410ffa206', now(), '20261215110000_license_add_ons', NULL, NULL, now(), 1);
    RAISE NOTICE 'Applied 20261215110000_license_add_ons';
  ELSE
    RAISE NOTICE '20261215110000_license_add_ons was already applied';
  END IF;
END
$mig$;


-- ───────── Part 2: the demo school and its logins (runs once) ─────────
DO $seed$
DECLARE
  pw text := 'scrypt$16384$8$1$vJ+yJl9qAHNyk1PPhX+VuA==$l2V4vRCwizK3OUSQM26cgEuZUVjt2eK8B6vJjrWo3U9r4G5bsw3rYwirLKu6JmKHKopOogz3eudsZiqFMivKEQ==';
  org uuid; m uuid; u uuid;
  b7 uuid; b12 uuid; d1 uuid; d2 uuid; a1 uuid; a2 uuid; r7 uuid; r12 uuid;
  s71 uuid; s72 uuid; s73 uuid; s74 uuid; s121 uuid; s122 uuid; s123 uuid; st uuid;
  rec record;
BEGIN
  IF EXISTS (SELECT 1 FROM organizations WHERE slug = 'greenfield') THEN
    RAISE NOTICE 'Greenfield Public School is already there: nothing added.';
    RETURN;
  END IF;

  org := gen_random_uuid();
  INSERT INTO organizations (id, name, slug, kind, email_domains, status, timezone, features, contact_name, contact_email, campus_settings, updated_at)
  VALUES (org, 'Greenfield Public School', 'greenfield', 'SCHOOL', ARRAY['greenfield.test'], 'ACTIVE', 'Asia/Kolkata',
          '{"share": false, "enterprise": false, "campus": true}', 'Sunita Sharma', 'transport@greenfield.test',
          '{"handoverCodeUpToClass":5,"maxRideMinutes":60,"alertStopsBefore":1,"womanAttendantRequired":true,"morningShiftStart":"07:45","afternoonShiftEnd":"14:00"}', now());
  INSERT INTO licenses (id, organization_id, product, notes, seat_limit, vehicle_limit, expires_at, add_ons, updated_at)
  VALUES (gen_random_uuid(), org, 'CAMPUS', 'Demo licence', 600, 20, now() + interval '365 days', ARRAY['FEES'], now());

  -- Office logins (password Rydo@2026)
  FOR rec IN SELECT * FROM (VALUES
      ('transport@greenfield.test', 'Sunita Sharma', ARRAY['ORG_ADMIN','TRANSPORT_INCHARGE']),
      ('principal@greenfield.test', 'Dr. Anil Joshi', ARRAY['PRINCIPAL']),
      ('office@greenfield.test',    'Ritu Agarwal',  ARRAY['FRONT_OFFICE'])) AS t(email, name, roles)
  LOOP
    INSERT INTO users (id, email, name, password_hash, updated_at) VALUES (gen_random_uuid(), rec.email, rec.name, pw, now())
      ON CONFLICT (email) DO UPDATE SET password_hash = COALESCE(users.password_hash, EXCLUDED.password_hash)
      RETURNING id INTO u;
    m := gen_random_uuid();
    INSERT INTO memberships (id, organization_id, user_id, status, joined_via, decided_at, updated_at) VALUES (m, org, u, 'ACTIVE', 'ADDED_BY_ADMIN', now(), now());
    INSERT INTO membership_roles (membership_id, role) SELECT m, r::"OrgRole" FROM unnest(rec.roles) AS r;
  END LOOP;

  -- Buses
  b7 := gen_random_uuid(); b12 := gen_random_uuid();
  INSERT INTO campus_buses (id, organization_id, number, plate_number, seats, has_cctv, has_gps, in_workshop, fitness_until, insurance_until, permit_until, puc_until, updated_at) VALUES
    (b7,  org, 'Bus 7',  'RJ14 PA 7009', 40, true, true, false, current_date + 240, current_date + 300, current_date + 400, current_date + 90, now()),
    (b12, org, 'Bus 12', 'RJ14 PB 1212', 32, true, true, false, current_date + 240, current_date + 12,  current_date + 400, current_date + 90, now()),
    (gen_random_uuid(), org, 'Bus 3', 'RJ14 PA 3003', 40, true, true, true, current_date + 240, current_date + 300, current_date + 400, current_date + 90, now());

  -- Drivers and attendants
  d1 := gen_random_uuid(); d2 := gen_random_uuid(); a1 := gen_random_uuid(); a2 := gen_random_uuid();
  INSERT INTO campus_staff (id, organization_id, kind, name, phone, police_check, licence_number, licence_until, updated_at) VALUES
    (d1, org, 'DRIVER', 'Suresh Meena', '98290 11001', 'VERIFIED', 'RJ14 2011 1001', current_date + 700, now()),
    (d2, org, 'DRIVER', 'Ramesh Gurjar', '98290 11002', 'VERIFIED', 'RJ14 2011 1002', current_date + 700, now()),
    (gen_random_uuid(), org, 'DRIVER', 'Mahesh Saini', '98290 11003', 'PENDING', 'RJ14 2011 1003', current_date + 700, now()),
    (a1, org, 'ATTENDANT', 'Sunita Devi', '98290 22001', 'VERIFIED', NULL, NULL, now()),
    (a2, org, 'ATTENDANT', 'Kavita Sharma', '98290 22002', 'VERIFIED', NULL, NULL, now()),
    (gen_random_uuid(), org, 'ATTENDANT', 'Pooja Verma', '98290 22003', 'PENDING', NULL, NULL, now());

  -- Routes, crew and stops
  r7 := gen_random_uuid(); r12 := gen_random_uuid();
  INSERT INTO campus_routes (id, organization_id, name, bus_id, driver_id, attendant_id, updated_at) VALUES
    (r7, org, 'Route 7 Vaishali Nagar', b7, d1, a1, now()),
    (r12, org, 'Route 12 Jagatpura', b12, d2, a2, now());
  s71 := gen_random_uuid(); s72 := gen_random_uuid(); s73 := gen_random_uuid(); s74 := gen_random_uuid();
  s121 := gen_random_uuid(); s122 := gen_random_uuid(); s123 := gen_random_uuid();
  INSERT INTO campus_route_stops (id, organization_id, route_id, position, name, landmark, lat, lng, pickup_time, drop_time, monthly_fee) VALUES
    (s71, org, r7, 1, 'Amrapali Circle', 'Near the fountain', 26.9105, 75.7366, '07:05', '14:34', 1800),
    (s72, org, r7, 2, 'Gandhi Path', 'Opposite the petrol pump', 26.9047, 75.7448, '07:12', '14:26', 1800),
    (s73, org, r7, 3, 'Chitrakoot Stadium', 'Gate 2', 26.8979, 75.7509, '07:20', '14:18', 1800),
    (s74, org, r7, 4, 'Queens Road', 'Bus stand', 26.8921, 75.7626, '07:28', '14:10', 1800),
    (s121, org, r12, 1, 'Jagatpura Flyover', 'Below the flyover', 26.8279, 75.8441, '07:00', '14:40', 1800),
    (s122, org, r12, 2, 'Akshaya Patra', 'Temple gate', 26.8357, 75.8312, '07:10', '14:30', 1800),
    (s123, org, r12, 3, 'Malviya Nagar Sector 6', 'Park corner', 26.8541, 75.8167, '07:22', '14:16', 1800);

  -- Students and their parents (parents sign in with an email code, read it in Mailpit)
  FOR rec IN SELECT * FROM (VALUES
      ('GF-1001', 'Aarav Mehta', '4', 'B', s71, 'Neha Mehta', 'neha.mehta@parents.test', 'APPROVED'),
      ('GF-1002', 'Siya Mehta', 'UKG', 'A', s71, 'Neha Mehta', 'neha.mehta@parents.test', 'APPROVED'),
      ('GF-1003', 'Kabir Singh', '7', 'A', s72, 'Harpreet Singh', 'harpreet@parents.test', 'APPROVED'),
      ('GF-1004', 'Ananya Gupta', '2', 'C', s72, 'Pooja Gupta', 'pooja.gupta@parents.test', 'APPROVED'),
      ('GF-1005', 'Vihaan Jain', '9', 'B', s73, 'Rakesh Jain', 'rakesh.jain@parents.test', 'APPROVED'),
      ('GF-1006', 'Myra Khandelwal', '1', 'A', s74, 'Shalini Khandelwal', 'shalini@parents.test', 'APPROVED'),
      ('GF-1007', 'Reyansh Sharma', '5', 'A', s121, 'Amit Sharma', 'amit.sharma@parents.test', 'APPROVED'),
      ('GF-1008', 'Ira Choudhary', '3', 'B', s122, 'Deepa Choudhary', 'deepa@parents.test', 'APPROVED'),
      ('GF-1009', 'Dev Malhotra', '11', 'A', s123, 'Vikram Malhotra', 'vikram@parents.test', 'PENDING'),
      ('GF-1010', 'Tanya Rathore', '6', 'C', s123, NULL, NULL, NULL)) AS t(adm, name, cls, sec, stop, pname, pemail, pstatus)
  LOOP
    st := gen_random_uuid();
    INSERT INTO students (id, organization_id, admission_no, name, class_name, section, stop_id, staff_note, updated_at)
    VALUES (st, org, rec.adm, rec.name, rec.cls, rec.sec, rec.stop, CASE WHEN rec.adm = 'GF-1001' THEN 'Inhaler in the school bag' END, now());
    IF rec.pemail IS NOT NULL THEN
      INSERT INTO users (id, email, name, updated_at) VALUES (gen_random_uuid(), rec.pemail, rec.pname, now())
        ON CONFLICT (email) DO UPDATE SET name = users.name RETURNING id INTO u;
      SELECT id INTO m FROM memberships WHERE organization_id = org AND user_id = u;
      IF m IS NULL THEN
        m := gen_random_uuid();
        INSERT INTO memberships (id, organization_id, user_id, status, joined_via, decided_at, updated_at) VALUES (m, org, u, 'ACTIVE', 'ADDED_BY_ADMIN', now(), now());
        INSERT INTO membership_roles (membership_id, role) VALUES (m, 'PARENT');
      END IF;
      INSERT INTO guardian_links (id, organization_id, student_id, name, relation, email, membership_id, is_primary, status, decided_at)
      VALUES (gen_random_uuid(), org, st, rec.pname, 'Parent', rec.pemail, m, true, rec.pstatus::"GuardianLinkStatus", now());
      m := NULL;
    END IF;
  END LOOP;

  INSERT INTO pickup_persons (id, organization_id, student_id, name, relation, phone, approved)
  SELECT gen_random_uuid(), org, id, 'Ramesh Mehta', 'Grandfather', '98290 33001', true FROM students WHERE organization_id = org AND admission_no = 'GF-1001';

  INSERT INTO campus_holidays (id, organization_id, date, name) VALUES
    (gen_random_uuid(), org, current_date + 10, 'Winter break'),
    (gen_random_uuid(), org, current_date + 11, 'Winter break'),
    (gen_random_uuid(), org, current_date + 41, 'Republic Day');

  RAISE NOTICE 'Added Greenfield Public School with its logins.';
END
$seed$;

-- RYDO owner login (only adds a password if it has none)
INSERT INTO users (id, email, name, password_hash, updated_at) VALUES (gen_random_uuid(), 'admin@rydo.local', 'RYDO Admin', 'scrypt$16384$8$1$vJ+yJl9qAHNyk1PPhX+VuA==$l2V4vRCwizK3OUSQM26cgEuZUVjt2eK8B6vJjrWo3U9r4G5bsw3rYwirLKu6JmKHKopOogz3eudsZiqFMivKEQ==', now())
  ON CONFLICT (email) DO UPDATE SET password_hash = COALESCE(users.password_hash, EXCLUDED.password_hash);
INSERT INTO platform_admins (user_id, role) SELECT id, 'SUPER_ADMIN' FROM users WHERE email = 'admin@rydo.local'
  ON CONFLICT DO NOTHING;

SELECT u.email AS "login", string_agg(r.role::text, ', ') AS "roles"
FROM users u JOIN memberships m ON m.user_id = u.id JOIN organizations o ON o.id = m.organization_id AND o.slug = 'greenfield'
JOIN membership_roles r ON r.membership_id = m.id
WHERE u.email LIKE '%@greenfield.test' GROUP BY u.email ORDER BY u.email;
