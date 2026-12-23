-- An optional second phone number people add in their profile (the sign-up phone stays fixed).
ALTER TABLE "users" ADD COLUMN "additional_phone" TEXT;
