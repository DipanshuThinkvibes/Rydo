ALTER TABLE "campus_buses" ADD COLUMN "gps_device_id" TEXT;
ALTER TABLE "campus_buses" ADD COLUMN "gps_token" TEXT;
ALTER TABLE "campus_buses" ADD COLUMN "gps_last_lat" DOUBLE PRECISION;
ALTER TABLE "campus_buses" ADD COLUMN "gps_last_lng" DOUBLE PRECISION;
ALTER TABLE "campus_buses" ADD COLUMN "gps_speed_kph" DOUBLE PRECISION;
ALTER TABLE "campus_buses" ADD COLUMN "gps_heading" DOUBLE PRECISION;
ALTER TABLE "campus_buses" ADD COLUMN "gps_last_seen_at" TIMESTAMPTZ;
CREATE UNIQUE INDEX "campus_buses_organization_id_gps_device_id_key" ON "campus_buses"("organization_id", "gps_device_id");
