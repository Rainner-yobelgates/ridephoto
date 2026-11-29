# RidePhoto Phase 2

Phase 2 implements identity, the location catalog, shared sessions and role-specific web dashboards. NestJS owns the authorization and transaction boundaries. Nuxt uses same-origin API requests. PostgreSQL enforces the canonical session key and photographer ownership relations.

## Implementation

- [x] Identity. Test registration, denied role escalation and log-out. Add opaque, revocable sessions, secure password hashing, role guards, login and registration throttling, admin bootstrapping, and photographer review.
- [x] Catalog. Test candidate exclusion and seed retries. Add master location hierarchy, alias search, proposal submission and audited review. Keep seed geometry nullable and preserve decisions on rerun.
- [x] Sessions. Test three simultaneous schedule requests and ownership isolation. Implement a single session for a zone, local date, predefined slot and category. Official events use their own unique key with category. Validate active hierarchy and scheduled dates.
- [x] Dashboard. Connect guest discovery and signed-in rider, photographer, and admin views to the API. Verify role guards and test browser login, reload, and logout.
- [x] Integration. Apply the forward migration onto Phase 1 in an isolated database, rerun the seed, run unit and HTTP checks, and update the API, database, and progress docs.
- [x] Start the final Compose stack against the project volume and verify migration, seed, public and protected routes, readiness, and the queue worker. See [progress](PROGRESS.md).
