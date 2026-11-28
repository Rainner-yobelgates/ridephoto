# Panduan kerja Ridephoto

Ridephoto adalah proyek marketplace foto riding. Sumber rancangan awalnya adalah *RideShot Blueprint v1.1*, 27 November 2026. RideShot adalah nama kerja dalam PDF. Nama merek publik masih terbuka.

## Mulai dari dokumen yang sesuai

| Dokumen | Gunakan untuk |
| --- | --- |
| [PRD.md](PRD.md) | Cakupan MVP, aturan produk, acceptance criteria, dan keputusan terbuka |
| [design.md](design.md) | Alur, layar, state, dan copy antarmuka |
| [architecture.md](architecture.md) | Stack, kontrak domain, integrasi, dan konsistensi data |
| [location-seed.md](location-seed.md) | Kandidat lokasi, bukti awal, dan langkah verifikasi |

## Batas implementasi

- Gunakan TypeScript. Pertahankan dua aplikasi: Nuxt 4/Vue 3 di `apps/web` dan NestJS di `apps/api`. Proses HTTP dan BullMQ worker memakai codebase NestJS yang sama. PostgreSQL/pgvector, Prisma, Redis/BullMQ, dan adapter inference adalah baseline.
- Mulai alur rider dengan lokasi dan tanggal. Pencarian visual dan galeri manual adalah jalur MVP. OCR plat menunggu benchmark dan kontrol privasi yang tercatat di PRD.
- Master region, area, photo zone, dan spot dikelola platform. Session umum dibentuk secara atomik dari zone, tanggal lokal, slot, dan kategori. Setiap batch tetap dimiliki fotografernya.
- Tegakkan RBAC, ownership, validasi input, dan harga di server. Lindungi token OAuth dan file privat. Hindari nilai token, plat mentah, foto query, atau URL bertanda tangan di log.
- Pisahkan status indeks, publikasi, kelayakan jual, pembayaran, dan delivery. Pencarian hanya menampilkan foto yang memenuhi seluruh syarat. Order paid tetap tercatat paid ketika original hilang dan delivery perlu ditangani.
- Buat scan, indexing, webhook, ledger, dan delivery aman terhadap retry. Foto asli tetap privat di Drive saat MVP. Akses unduh HD memerlukan entitlement yang diverifikasi server.
- Seed harus idempoten. Gunakan sumber dan hasil survei untuk memverifikasi spot. Biarkan geometri kosong saat belum diketahui. Jangan pakai angka simulasi sebagai konfigurasi bisnis atau klaim produk.

## Verifikasi perubahan

- Periksa alur normal dan akses lintas akun yang ditolak. Untuk perubahan asinkron, periksa retry, event duplikat, dan pemulihan setelah proses terputus.
- Untuk perubahan transaksi, periksa konsistensi order, ledger, entitlement, refund, dan payout yang terdampak.
- Gunakan acceptance criteria di PRD untuk skenario yang relevan. Jalankan perintah dari manifest dan CI setelah aplikasi tersedia, lalu laporkan pemeriksaan yang dijalankan.
- Perbarui dokumen terkait ketika perubahan menyentuh cakupan, perilaku layar, kontrak domain, atau keputusan yang masih terbuka.
