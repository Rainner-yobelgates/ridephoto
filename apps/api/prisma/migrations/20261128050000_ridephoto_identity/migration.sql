-- Prior migrations retain their deployed checksums.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'ridephoto_app') THEN
    GRANT USAGE ON SCHEMA public TO ridephoto_app;
    GRANT SELECT, INSERT ON "User", "LocationAlias", "OfficialEvent", "PhotoSession",
      "AuditLog", "PurchaseItem", "LedgerEntry" TO ridephoto_app;
    GRANT SELECT, INSERT, UPDATE ON "PhotographerProfile", "Location", "LocationProposal",
      "SessionParticipation", "Batch", "Photo", "PhotoEmbedding", "PurchaseOrder", "PayoutRequest" TO ridephoto_app;
    GRANT SELECT, INSERT, DELETE ON "AuthSession" TO ridephoto_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "DriveConnection" TO ridephoto_app;
  END IF;
END $$;

UPDATE "User" AS account
SET email = demo.new_email
FROM (VALUES
  ('admin@rideshot.test', 'admin@ridephoto.test', 'ADMIN'),
  ('fotografer@rideshot.test', 'fotografer@ridephoto.test', 'PHOTOGRAPHER'),
  ('rider@rideshot.test', 'rider@ridephoto.test', 'RIDER')
) AS demo(old_email, new_email, role)
WHERE account.email = demo.old_email AND account.role::text = demo.role
  AND NOT EXISTS (SELECT 1 FROM "User" WHERE email = demo.new_email);
