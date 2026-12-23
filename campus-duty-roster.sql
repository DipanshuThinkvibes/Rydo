-- RYDO Campus: Duty roster (W-05) table. Safe to run more than once.
-- Run from the TV-RYDO folder:
--   docker compose cp campus-duty-roster.sql db:/tmp/campus-duty-roster.sql
--   docker compose exec db psql -U rydo -d rydo -v ON_ERROR_STOP=1 -f /tmp/campus-duty-roster.sql
DO $roster$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE migration_name = '20261218100000_campus_duty_roster' AND finished_at IS NOT NULL) THEN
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
    INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
    VALUES ('4735c673-c98e-4e6d-bb90-3cb62e8f1beb', '55dba6da131ed2a043ec2de4793109aa6187b3c2ca76476ac742682e237e6db4', now(), '20261218100000_campus_duty_roster', NULL, NULL, now(), 1);
    RAISE NOTICE 'Applied 20261218100000_campus_duty_roster';
  ELSE
    RAISE NOTICE '20261218100000_campus_duty_roster was already applied';
  END IF;
END
$roster$;
