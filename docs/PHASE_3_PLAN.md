# RidePhoto Phase 3

Phase 3 connects a verified photographer's Google Drive, imports files from an authorized folder into a session the photographer joined, and publishes reviewed watermarked previews. Originals stay private in Drive.

- [x] OAuth uses state bound to the photographer, PKCE, encrypted grants, and a connection generation.
- [x] Batch registration enforces session membership, license, price, and the photographer's confirmation of rights. Retrying the same import preserves indexes and publication is an explicit action.
- [x] BullMQ runs indexing with resumable reconciliation, records photos by Drive ID and version, and writes previews to private storage. An interrupted run can retry without duplicating photo records.
- [x] The dashboard connects Drive, chooses a session and folder, shows indexing details and displays private previews.
- [x] Verify schema migration, ownership, worker retries, revoked access, and API contracts before moving to Phase 4. Live Google consent requires credentials configured by the operator.
