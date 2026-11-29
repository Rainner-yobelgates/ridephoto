# RidePhoto Phase 4

Publish reviewed previews across photographers in a public gallery scoped by photo zone and Jakarta calendar date. Offer visual similarity over the same sellable inventory when an inference provider is configured.

- [x] Enforce verified location ancestry, active photo and published batch status, verified photographer and current Drive generation for lists, search and preview.
- [x] Index versioned embeddings with a background worker. Keep reference images in memory, cap upload size and protect the search endpoint with rate limiting.
- [x] Add a gallery and visual search interface. Show ranked candidates and the manual gallery option. Keep plate search off until OCR accuracy and privacy controls have been evaluated.
- [x] Test vector SQL and visibility with pgvector and test controlled provider responses. Report the external provider and pilot accuracy separately.
