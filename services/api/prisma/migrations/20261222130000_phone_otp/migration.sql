ALTER TABLE "otp_codes" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "otp_codes" ADD COLUMN "phone" TEXT;
CREATE INDEX "otp_codes_phone_created_at_idx" ON "otp_codes"("phone", "created_at");
