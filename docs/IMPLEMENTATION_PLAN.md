# Rencana implementasi RidePhoto

Folder proyek tetap bernama `ridephoto`. Pada awal Phase 1 repository berisi lima dokumen desain root. Blueprint v1.1 tersedia sebagai lampiran percakapan. Belum ada manifest, aplikasi, migrasi, atau test. [PRD](../PRD.md) memuat tujuan produk dan tahapan validasi pasar. Nomor phase di bawah mengikuti urutan pengembangan pada instruksi proyek.

| Phase | Pekerjaan | Bukti sebelum melanjutkan |
| --- | --- | --- |
| 1 · Foundation | Monorepo TypeScript, Nuxt 4/Tailwind, NestJS HTTP dan worker, Prisma/pgvector, Redis/BullMQ, konfigurasi lokal, Compose dan Nginx. | Build, typecheck, lint, unit test dan HTTP test. Jalankan migrasi pada database kosong, readiness, smoke melalui Nginx dan satu job yang diselesaikan worker. |
| 2 · Core platform | Auth, peran, verifikasi fotografer, proposal lokasi, seed tujuh area awal, spot dan sesi bersama. | Seed idempoten, data kandidat terlindungi, akses antar-akun ditolak, tiga fotografer mendapat satu sesi saat membuat batch bersamaan. |
| 3 · Photographer | OAuth Drive, pemilihan folder, harga/lisensi, metadata, ingest bertahap dan preview ber-watermark. | Uji folder berizin, retry/resume, pencabutan token, perubahan revisi, kepemilikan dan unpublish. |
| 4 · AI search | Adapter inference untuk deteksi, embedding dan OCR, pencarian pgvector berfilter, rerank dan galeri. | Ukur kualitas pencarian dengan ground truth berizin, pisahkan motor antar-split dan evaluasi motor serupa. OCR beta memerlukan evaluasi privasi. |
| 5 · Marketplace | Cart, invoice QRIS, webhook, order, ledger komisi, entitlement dan unduhan HD. | Uji sandbox gateway, nominal server-side, signature, event duplikat, original hilang setelah paid, TTL dan pencabutan akses. |
| 6 · Admin dan produksi | Dashboard admin, audit, monitoring, laporan, payout, optimasi dan deployment. | Tinjau hak akses, rekonsiliasi, pemulihan backup, beban pilot, observabilitas dan konfigurasi produksi. |

Phase 2 memasukkan kategori pada unique key sesi umum dan sesi official event. Lihat [rencana Phase 2](PHASE_2_PLAN.md) dan [progres](PROGRESS.md) untuk pelaksanaan. Komisi, gateway, kebijakan lisensi dan retensi menunggu keputusan produk.
