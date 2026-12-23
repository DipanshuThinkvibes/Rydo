-- Paid extras on a licence (RYDO Campus: Fees, SMS, RFID). Switched on per institute in the owner console.
ALTER TABLE "licenses" ADD COLUMN "add_ons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
