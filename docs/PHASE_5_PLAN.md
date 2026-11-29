# RidePhoto Phase 5

Midtrans QRIS is the payment gateway. Start in sandbox and use the payment provider's server status before settling an order. The server snapshots current price, license, photographer, and Drive revision. Commission is explicit configuration.

- [x] An authenticated rider can maintain a client cart and create a pending order using a stable idempotency key.
- [x] Integrate QRIS charge and status, verify webhook signatures and reconcile amount, order identity and state. Record sale and reversal ledger entries transactionally without duplicates.
- [x] Give the paid buyer a short-lived signed download URL. Serve the confirmed original revision through the app, checking authorization at download.
- [x] Test duplicate or mismatched payment events, stale cart totals, and cross-account or expired download grants. Live transactions require configured Midtrans credentials and QRIS activation.
