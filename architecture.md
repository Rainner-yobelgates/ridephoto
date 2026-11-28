# Arsitektur Ridephoto

Baseline teknis dari *RideShot Blueprint v1.1*, hlm. 8, 12, dan 14–27. Contoh endpoint, indeks ANN, dan pilihan provider memerlukan validasi sebelum dijadikan kontrak produksi.

## Aplikasi dan infrastruktur

| Bagian | Tanggung jawab |
| --- | --- |
| `apps/web` | Nuxt 4, Vue 3, TypeScript. Satu aplikasi dengan layout rider, fotografer, dan admin. Gunakan SSR/hybrid untuk katalog publik sesuai kebutuhan. |
| `apps/api` | NestJS TypeScript modular monolith. REST v1, auth, master lokasi, sesi/event, sumber Drive, foto dan pencarian, checkout, pembayaran, ledger/payout, moderasi dan notifikasi. |
| Proses `api-http` dan `api-worker` | Proses HTTP melayani API dan webhook. Proses worker dari codebase NestJS yang sama menjalankan job BullMQ untuk scan, indexing, dan delivery. Redis mendukung antrean, retry, progress, dan rate limiting per sumber. |
| PostgreSQL + pgvector | Metadata, transaksi, ledger, dan embedding berversi. Prisma mengelola model relasional, dengan migrasi SQL untuk extension, tipe vektor, dan indeks khusus. |
| Google Drive dan object storage | Drive privat milik fotografer menyimpan original. Object storage S3-compatible dan CDN menyajikan thumbnail/preview ber-watermark. Foto query dan cache delivery berizin (opsional) memakai akses privat dan retensi tersendiri. |
| Inference GPU dan pembayaran | NestJS memanggil provider inference melalui adapter HTTPS. Mitra pembayaran menangani QRIS dan mekanisme settlement/payout yang didukung. |

Monorepo yang diusulkan memakai `apps/web`, `apps/api`, `packages/shared-types`, `packages/validators`, dan `infrastructure/`. Layout frontend membantu navigasi dan UX. API tetap memeriksa RBAC dan ownership. MVP memakai dua aplikasi dan inference eksternal, tanpa layanan Python/FastAPI milik proyek atau microservices per domain.

## Model domain dan transaksi sesi

- `regions` → `areas` → `photo_zones` → `spots`, dengan alias lokasi, catatan bukti, geometri opsional, dan status verifikasi. Zone adalah batas sesi bersama. Spot opsional menunjuk titik pemotretan batch.
- `sessions` → `photographer_shoots` (batch) → `photos`. Setiap batch tertaut satu sesi, fotografer, dan sumber folder. `official_events` opsional dan dibuat melalui alur berwenang.
- `connected_accounts`, `source_folders`, `source_files`, `sync_jobs` menyimpan izin, identitas sumber, dan checkpoint. `photo_variants`, `photo_embeddings`, serta `ocr_observations` menyimpan hasil menurut jenis dan versi model.
- `orders` → `order_items` dan `payments`. Order item mengacu ke foto dan menyimpan snapshot transaksi. Ledger, refund, request payout, payout, dan entitlement delivery memberi jejak finansial dan akses.
- `users`, `roles`, `permissions`, `photographer_profiles`, `audit_logs`, `consent_records`, `reports`, dan `notifications` mendukung otorisasi dan operasi.

Sesi umum memakai unique index parsial `(zone_id, session_date, slot_key, category)` untuk `official_event_id IS NULL`. Normalisasi tanggal/slot ke zona lokasi, `Asia/Jakarta` untuk cluster awal, dan simpan waktu pengambilan asli terpisah. Kategori eksplisit meski hari dapat dihitung dari tanggal. Buat atau ambil sesi secara atomik, lalu tautkan batch dan sumber dalam transaksi yang sama. Kirim job setelah commit, dengan outbox sebagai pola pilihan bila perlu menjamin pengiriman ulang.

Contoh SQL di hlm. 22 menghilangkan kategori dari kunci sesi event. Phase 2 mengikuti definisi di hlm. 8 dan memasukkan kategori. Sesi acara menggunakan `(official_event_id, zone_id, session_date, slot_key, category)` dengan indeks parsial tersendiri agar tetap terpisah dari sesi umum.

Sesi terlihat jika memiliki inventory yang memenuhi syarat atau jadwal fotografer yang diumumkan dengan label terpisah. Beri flag `DATE_MISMATCH` jika EXIF bertentangan dengan tanggal sesi. Koreksi zone atau pemindahan batch oleh admin perlu audit dan pembaruan indeks.

## Drive dan indexing

1. Verifikasi fotografer dan hak jual. Gunakan OAuth dengan scope minimum, simpan token terenkripsi, dan batasi ke folder yang dipilih sejauh mekanisme izin mendukungnya.
2. Scan folder secara bertahap dengan cursor/checkpoint dan batas concurrency per sumber. Gunakan identitas file per connected account dan revision atau metadata perubahan yang tersedia. Terapkan backoff untuk kuota; perlakukan pencabutan izin sebagai status terpisah dari throttling.
3. Worker memvalidasi file terotorisasi, membuat thumbnail/preview ber-watermark, meminta deteksi/crop dan embedding, lalu menyimpan metadata serta versi model. OCR opsional. Kunci job contoh `source_account_id:file_id:revision:model_version`. Revisi sama dapat diproses ulang tanpa menghasilkan duplikat.
4. Hasil valid dapat berstatus indeks `READY`. Penjualan mensyaratkan status publikasi, hak jual, lisensi, moderasi, dan original yang tersedia. Pisahkan status indeks, publikasi, dan sellable. Duplikasi lintas akun melalui perceptual hash hanya menjadi bahan review.
5. Jika akses dicabut, tandai `SOURCE_DISCONNECTED`. Original yang hilang berstatus `ORIGINAL_UNAVAILABLE`. Hentikan penjualan terdampak, pertahankan preview hanya sesuai izin, dan purge cache saat unpublish atau takedown.

## Pencarian visual dan privasi

Batasi inventory ke sesi, tanggal lokal, zone/slot terpilih, dan foto `READY` + published + sellable. Buat embedding query dari crop motor, dengan full image sebagai sinyal tambahan bila hasil benchmark mendukung. Ambil kandidat vektor, lalu rerank dengan sinyal yang tersedia, seperti warna, tampilan, waktu, spot, atau OCR ber-confidence cukup. Jika OCR gagal, pertahankan pencarian visual. Sediakan browse manual.

Uji DINOv2/SigLIP dan detektor seperti YOLO sesuai lisensi. Pemilihan provider, dimensi vektor, dan bobot reranking mengikuti hasil benchmark. Gunakan SQL berparameter untuk operator pgvector, validasi dimensi, dan evaluasi HNSW/IVFFlat dengan filter sesi pada workload pilot. Uji dataset representatif berizin. Blueprint mengusulkan 1.000–3.000 query berlabel, dipisahkan berdasarkan motor unik antara split. Catat Recall@10, Recall@50, MRR, false match, p95 latency, dan biaya per 1.000 foto. Sertakan motor serupa, perubahan sudut, cahaya/hujan, dan plat kabur.

Simpan foto query secara privat dan hapus sesuai retensi. OCR/plat perlu akses terbatas, rate limit lebih ketat, audit yang menjaga data sensitif, dan review privasi sebelum beta. Hasil search adalah kandidat kemiripan. Face recognition dan pelacakan real-time berada di luar cakupan.

## Checkout, ledger, dan delivery

1. Backend memvalidasi item jual, menghitung ulang harga, dan menyimpan snapshot harga, lisensi, dan fotografer. Buat order `PENDING` sebelum meminta invoice gateway.
2. Webhook memverifikasi signature, identitas event, dan kecocokan referensi serta jumlah pembayaran dengan order. Deduplikasi di database dan jaga transisi, entri ledger, serta penjadwalan delivery tetap idempoten. Redirect browser hanya menampilkan status dari backend.
3. Pisahkan state order (`PENDING`, `PAID`, `EXPIRED`, `CANCELLED`, `REFUNDED`), payment, delivery, dan payout. Order paid menjalankan verifikasi ulang original. Jika Drive gagal, order tetap `PAID` dan delivery masuk pending/retrying, review, atau penanganan refund.
4. Terbitkan URL bertanda tangan dengan TTL hanya setelah pemeriksaan entitlement, status order, dan ketersediaan file. Audit unduhan. Tentukan mekanisme revoke sesuai cara penyajian file.
5. Simpan ledger append-only. Rekonsiliasi settlement, fee, refund, adjustment, dan kewajiban fotografer. Payout mengikuti kelayakan settlement dan hold sengketa.

## Permukaan API dan job awal

| Kontrak ilustratif | Otorisasi dan aturan |
| --- | --- |
| `GET /v1/areas`, `GET /v1/zones/:id/sessions?date=` | Katalog publik dengan visibilitas dan cache yang sesuai. |
| `POST /v1/search/images`, `POST /v1/search/plates` | Batas ukuran/upload dan rate limit. Endpoint plat untuk beta berpagar. |
| `POST /v1/photographers/connect/google`, `POST /v1/source-folders`, `GET /v1/index-jobs/:id` | Fotografer terverifikasi, izin sumber, dan ownership. Progres juga bisa dibaca admin berwenang. |
| `POST /v1/orders`, `POST /v1/payments/webhook`, `GET /v1/orders/:id/downloads` | Checkout terautentikasi, signature webhook, dan pemeriksaan entitlement. |
| `POST /v1/admin/spots` | RBAC admin/moderator yang berwenang dan audit. |

Job utama mencakup scan sumber, ingest/index foto, refresh inventory pada publikasi, persiapan delivery setelah pembayaran, review original hilang, dan proses payout. Worker harus aman menerima pekerjaan lebih dari sekali. Gunakan log terstruktur, metrik, dan tracing untuk Drive 403/429, umur antrean, laju ingest, p95 search latency, webhook gagal, waktu paid-to-ready, dan keterlambatan payout. Kontrol admin mencakup MFA, hak minimum, dan audit. Lindungi token dan media privat dari kebocoran lewat log atau URL publik.

Lihat [PRD.md](PRD.md) untuk kriteria MVP dan [location-seed.md](location-seed.md) untuk aturan data lokasi.
