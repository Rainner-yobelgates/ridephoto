# RidePhoto Phase 6

Prepare the local stack for pilot operation with monitoring, audited payout reconciliation, and a production runbook. Payouts are tracked in RidePhoto after the operator completes a verified external transfer.

- [x] Keep private financial operations inside authenticated role boundaries. Compute available balance from settled ledger amounts minus open and paid payouts.
- [x] Make payout requests and reviews transactional and auditable. Expose admin monitoring of batches, embeddings, orders, ledger and payouts.
- [x] Provide security headers and production configuration for an HTTPS origin, secure cookies and provider callbacks.
- [x] Verify migration, test review and concurrency, build the production images, and smoke the local deployment. Validate backup and restore on an isolated database. Live provider and production hosting checks require their respective accounts and configuration.
