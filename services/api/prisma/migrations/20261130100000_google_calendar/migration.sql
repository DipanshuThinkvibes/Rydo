-- Google Calendar for riders and drivers: each person's link, and one row per ride in their calendar.
CREATE TYPE "CalendarPriority" AS ENUM ('ASK', 'RIDE', 'EVENT');
CREATE TYPE "CalendarConflict" AS ENUM ('NONE', 'PENDING', 'RIDE_FIRST', 'EVENT_FIRST');

CREATE TABLE "calendar_connections" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "google_email" TEXT NOT NULL,
    "calendar_id" TEXT NOT NULL,
    "refresh_token_enc" TEXT NOT NULL,
    "auto_add" BOOLEAN NOT NULL DEFAULT true,
    "reminder_minutes" INTEGER NOT NULL DEFAULT 15,
    "color_id" TEXT NOT NULL DEFAULT '7',
    "conflict_priority" "CalendarPriority" NOT NULL DEFAULT 'ASK',
    "revoked_at" TIMESTAMPTZ,
    "last_synced_at" TIMESTAMPTZ,
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "calendar_connections_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "calendar_connections_membership_id_key" ON "calendar_connections"("membership_id");
CREATE INDEX "calendar_connections_organization_id_idx" ON "calendar_connections"("organization_id");

CREATE TABLE "calendar_entries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "ride_id" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "included" BOOLEAN NOT NULL DEFAULT true,
    "google_event_id" TEXT,
    "synced_hash" TEXT,
    "conflict" "CalendarConflict" NOT NULL DEFAULT 'NONE',
    "busy" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "calendar_entries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "calendar_entries_membership_id_ride_id_key" ON "calendar_entries"("membership_id", "ride_id");
CREATE INDEX "calendar_entries_organization_id_idx" ON "calendar_entries"("organization_id");
