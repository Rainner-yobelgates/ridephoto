# Progres RidePhoto

## 28 November 2026 · Phase 1 selesai

Repository awal berisi lima dokumen spesifikasi: `AGENTS.md`, `PRD.md`, `design.md`, `architecture.md`, dan `location-seed.md`. Blueprint v1.1 dibaca dari lampiran percakapan. Fondasi saat ini mencakup monorepo pnpm, Nuxt 4/Tailwind, satu codebase NestJS untuk HTTP dan worker, Prisma/PostgreSQL 17 dengan pgvector, Redis/BullMQ, serta Docker Compose dan Nginx.

| Pemeriksaan di D:\ridephoto | Hasil |
| --- | --- |
| `pnpm install --frozen-lockfile --offline` | Lulus dengan lockfile yang sama. |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Lulus. Build Nuxt mencetak peringatan deprekasi `css.devSourcemap`. |
| `pnpm test` | 3 lulus, 0 gagal. Cakupan mencakup validasi konfigurasi, pemrosesan probe, endpoint HTTP, dan OpenAPI. |
| `docker compose config` | Konfigurasi dasar dan override development lulus validasi. |
| `docker compose up -d --build --wait --wait-timeout 120` | Stack berjalan pada 127.0.0.1:8080. Migrasi awal berhasil pada volume baru. PostgreSQL melaporkan extension `vector`, dan role aplikasi tidak memiliki hak superuser atau CREATE pada skema publik. |
| `node scripts/smoke.mjs` dan pemeriksaan Swagger | Nuxt SSR, route Nitro, REST liveness/readiness, JSON OpenAPI dan stylesheet Swagger dapat diakses lewat Nginx. |
| `docker compose exec -T worker node apps/api/dist/queue/probe.js` | Worker menyelesaikan job lewat Redis. |
| Redis dihentikan sementara lalu dinyalakan kembali | Readiness 503 saat Redis berhenti, liveness tetap 200. Readiness dan job worker lulus setelah Redis kembali. |

## 28 November 2026 · Phase 2 diimplementasikan dan diuji lokal

Web menyediakan direktori jadwal, akun rider dan fotografer, serta dasbor sesuai peran. Admin dapat memverifikasi fotografer, meninjau usulan, mengelola status lokasi, dan membuat acara resmi. Fotografer terverifikasi dapat mengusulkan spot dan mengumumkan jadwal. Identitas sesi dibagi lintas fotografer, sementara kepemilikan partisipasi tetap terpisah.

Seed mengisi Senayan, Puncak, Ciwidey, Lembang, Naringgul, Sentul, dan BSD sebagai kandidat dengan koordinat kosong. Puncak memakai Kabupaten Bogor sebagai induk dengan alias koridor Bogor–Cianjur. Kunci sesi resmi menyertakan kategori dan ID event.

| Pemeriksaan | Hasil |
| --- | --- |
| Lint, typecheck, production build dari `D:\ridephoto` | Lulus. Peringatan deprekasi `css.devSourcemap` dari Nuxt masih muncul. |
| Suite API dengan PostgreSQL 17 dan Redis uji | 18 lulus, tanpa tes dilewati. Mencakup RBAC, origin, pembatasan laju, audit, kerahasiaan partisipasi, seed ulang, dan sesi serentak. |
| Migrasi Phase 2 di database Docker yang sudah menjalankan migrasi Phase 1 | Lulus pada database uji. Seed berhasil dijalankan dua kali dengan role aplikasi. |
| HTTP smoke dan browser desktop serta ponsel | Lulus dengan build Nuxt/NestJS dan layanan uji lokal. Termasuk login admin, cookie HttpOnly, sesi setelah reload, logout, katalog kandidat, pengajuan dan review, serta sesi lintas fotografer. |
| Peluncuran Compose akhir | Docker pulih. Image NestJS dan Nuxt berhasil dibangun. Migrasi dan seed lulus pada volume PostgreSQL proyek utama. Katalog, penolakan akses tanpa sesi, OpenAPI, SSR, readiness, dan worker BullMQ lulus melalui stack lokal. |

Phase 3 berikutnya menambah OAuth Google Drive, pemilihan folder, harga dan lisensi, metadata foto, antrean indexing, serta preview ber-watermark. Lihat [rencana implementasi](IMPLEMENTATION_PLAN.md).

## Phase 3 · Alur fotografer

Fotografer terverifikasi bisa memulai OAuth Drive, memilih folder dan sesi sendiri, mengisi harga dan lisensi, lalu meninjau batch sebelum publikasi. BullMQ dapat memulihkan antrean dari database, menggunakan kembali preview revisi yang sama dan menonaktifkan foto yang hilang ketika scan selesai. Pencabutan koneksi menghentikan publikasi terkait.

32 tes API lulus pada PostgreSQL dan Redis uji. Uji browser mencakup folder dan sesi, retry, preview, publikasi, dan putus koneksi dengan respons Google simulasi. Migrasi diterapkan ke volume utama. Smoke Docker, probe BullMQ, dan baca WebP dari volume privat bersama lulus. Foto asli tetap di Drive. Persetujuan Google langsung dan penyimpanan S3 eksternal masih memerlukan konfigurasi penyedia.

## Phase 4 · Galeri dan pencarian visual

Galeri manual dan pencarian multipart tersedia dalam cakupan zona dan tanggal. PostgreSQL/pgvector mengurutkan kemiripan pada foto yang masih terbit, memiliki koneksi Drive aktif, dan cocok dengan versi model. Worker memiliki lease dan retry. Tes pgvector, visibilitas, batas unggah, rate limit, dan provider simulasi lulus. Akurasi pada data pilot dan aktivasi OCR masih terbuka.

## Phase 5 · Keranjang, Midtrans QRIS, dan unduhan

Rider dapat mengisi keranjang, membuat pesanan, menyegarkan status QRIS dan meminta unduhan revisi asli setelah pembayaran terkonfirmasi. Server menggunakan Midtrans Core API, Signature Secret Key, dan Get Transaction Status. Tes mencakup harga berubah, idempotensi, nominal berbeda, replay, refund, ledger, kepemilikan dan masa berlaku tautan. Suite gabungan lulus 55 tes pada PostgreSQL dan Redis QA. Uji browser memakai respons gateway simulasi. Persetujuan live bergantung pada akun merchant dan aktivasi QRIS.


## 28 November 2026 · Phase 6 aktif di stack lokal

Dasbor admin menampilkan status batch, embedding, pesanan, payout dan total ledger. Fotografer terverifikasi dapat mengajukan payout dari saldo yang tersedia setelah ambang diatur. Admin mencatat transfer eksternal dengan referensi unik. Pengajuan dan keputusan dicatat dalam audit.

- Lint, typecheck dan 56 tes API lulus pada PostgreSQL dan Redis QA. Tes payout mencakup otorisasi, permintaan serentak, penahanan saldo, penolakan referensi ganda dan audit.
- Backup PostgreSQL QA berhasil dipulihkan ke database terpisah. Enam migrasi, extension pgvector, dan tabel payout terverifikasi.
- Image API dan web dibangun dari sumber proyek. Migrasi galeri, checkout Midtrans, dan payout diterapkan pada volume utama.
- Smoke di http://127.0.0.1:8080 lulus untuk SSR, galeri, keranjang, readiness, otorisasi, OpenAPI dan konfigurasi Nginx. Probe BullMQ lulus.
- Checkout Midtrans masih nonaktif dalam konfigurasi lokal. Uji sandbox live menunggu kunci merchant dan aktivasi QRIS. Google Drive live, provider visual, evaluasi dengan data pilot, dan origin HTTPS publik mengikuti [panduan deployment](DEPLOYMENT.md).

## Optimasi inventori dan operasional

Galeri manual memakai cursor waktu dan ID dengan satu baris tambahan untuk mendeteksi halaman berikut. Akses preview memeriksa publikasi saat permintaan. Scan Drive menulis satu bulk upsert per halaman. Publikasi menandai batch untuk embedding di transaksi yang sama. Worker juga menelusuri kandidat tertinggal untuk pemulihan. Ringkasan admin memiliki cache 15 detik per proses. Persetujuan payout memeriksa dana yang masih tersedia setelah reservasi. Worker memelihara sesi login dan storage preview sesuai panduan deployment.

Pada fixture satu sesi dengan 8.000 foto, EXPLAIN ANALYZE (20 eksekusi hangat) menghasilkan p95 7,33 ms untuk OFFSET 6.000, 4,02 ms untuk COUNT tersendiri, dan 2,57 ms untuk cursor tanpa indeks tambahan. Planner tidak memilih kedua varian indeks parsial foto aktif yang dicoba. Ulangi pada campuran zona dan ukuran batch produksi sebelum menambah indeks.

Tes mencabut publikasi dan menonaktifkan region setelah preview berhasil dibuka. Pada benchmark lokal dengan cache OS hangat, membaca satu WebP ber-watermark berukuran 181.064 byte sampai selesai menghasilkan p95 0,99 ms (100 pengulangan). Query pemeriksaan kelayakan p95 0,15 ms pada fixture di atas. Header `no-store` dipertahankan. Pengukuran ini belum mencakup latensi bucket S3 atau jaringan rider.

## Pemulihan pembayaran, pengiriman HD, dan revisi Drive

Pengecekan ulang dan webhook Midtrans dapat menyelesaikan pesanan REVIEW setelah status, nominal, pesanan dan identitas transaksi cocok. Transaksi database menjaga satu entri penjualan per item. Transfer HD memakai slot Redis per akun dan global, file sementara privat, pemeriksaan checksum serta verifikasi entitlement sebelum byte pertama. Worker preview dan embedding membaca revisi Drive yang sama dengan snapshot. Deployment HTTPS menggunakan alamat peer tepercaya pada tiap lapisan proxy. Lihat panduan deployment untuk konfigurasi ingress serta indexing ulang koleksi lama.

## Penelusuran album rider

Beranda memiliki tautan ke `/jelajahi`. Rider dapat membuka album melalui sampul, memilih sesi waktu dan tanggal riding yang tersedia, lalu melihat foto dari fotografer lain di sesi yang sama. Fotografer dapat menyalin tautan album terbit dari dasbor. Galeri manual dan pencarian visual berbagi filter spot, fotografer, album, dan perkiraan jam lewat. Foto tanpa waktu kamera muncul ketika filter jam dilepas. Pengujian akurasi visual di lapangan tetap membutuhkan provider dan foto pilot berizin; OCR plat belum diaktifkan.

Tombol **Cari pakai foto motor** membuka pencarian visual setelah rider menentukan zona dan tanggal, selama foto terindeks untuk model aktif. Galeri manual tersedia ketika pencarian visual belum siap. Pengumpulan hasil untuk pengujian pilot dapat dijalankan dari manifest foto berizin ke API uji.
