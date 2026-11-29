# RidePhoto

RidePhoto adalah marketplace foto riding. Fotografer terverifikasi bisa menghubungkan Google Drive, memasukkan folder foto ke sesi, lalu meninjau dan memublikasikan preview ber-watermark. Katalog lokasi dan jadwal dapat diakses pengunjung.

## Jalankan stack lokal

Prasyarat: Node.js 24, Docker Engine dengan Linux containers, dan Docker Compose. Untuk development native gunakan pnpm 10.34.5. Jalankan dari root proyek.

```sh
node scripts/init-env.mjs
docker compose up -d --build --wait
docker compose ps -a
node scripts/smoke.mjs
docker compose exec worker node apps/api/dist/queue/probe.js
```

Generator membuat password acak unik di `.env` pada pemakaian pertama. Simpan file tersebut secara privat. Gunakan `.env.example` sebagai referensi untuk konfigurasi manual. Password bootstrap PostgreSQL berlaku ketika volume database baru diinisialisasi. Untuk volume yang sudah digunakan, rotasi password juga membutuhkan perubahan role di database.

- Katalog dan dashboard tersedia di [RidePhoto](http://127.0.0.1:8080). Pemeriksaan koneksi API tersedia di [Status layanan](http://127.0.0.1:8080/status).
- Kontrak endpoint dan respons: [Swagger UI](http://127.0.0.1:8080/v1/docs).
- Readiness dengan PostgreSQL, operasi pgvector, dan Redis: [health/ready](http://127.0.0.1:8080/v1/health/ready).

Untuk memeriksa startup jalankan `docker compose logs migrate api worker`. Compose menjalankan migrasi dan seed lokasi sebelum membuka API. Perintah `docker compose down` menghentikan stack dan menyimpan volume lokal.

## Akun demo lokal

Untuk menyiapkan akun admin, fotografer terverifikasi, dan rider pada stack lokal yang sudah berjalan, jalankan:

```powershell
docker compose build api
docker compose run --rm --no-deps api node apps/api/dist/auth/seed-demo-accounts.js
```

Perintah mencetak email dan kata sandi acak untuk akun yang baru dibuat. Simpan kata sandi lalu masuk lewat [halaman akun](http://127.0.0.1:8080/akun). Menjalankan ulang seed membiarkan akun yang sudah ada beserta kata sandinya. Seeder ini dijalankan secara manual untuk database lokal.

## Buat akun admin pertama

Admin dibuat oleh operator lewat CLI. Di PowerShell, jalankan dari root proyek setelah stack hidup. Gunakan email yang khusus untuk akun admin dan kata sandi unik.

```powershell
$env:ADMIN_EMAIL = Read-Host 'Email admin'
$env:ADMIN_DISPLAY_NAME = Read-Host 'Nama admin'
$env:ADMIN_PASSWORD = Read-Host 'Kata sandi admin (minimal 12 karakter)' -MaskInput
try {
  docker compose exec -T -e ADMIN_EMAIL -e ADMIN_DISPLAY_NAME -e ADMIN_PASSWORD api node apps/api/dist/auth/bootstrap-admin.js
} finally {
  Remove-Item Env:ADMIN_EMAIL, Env:ADMIN_DISPLAY_NAME, Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
}
```

Masuk dengan akun itu melalui web. Data seed tampil di panel admin dengan status kandidat. Verifikasi lokasi dari tingkat provinsi sampai zona untuk membuatnya muncul dalam katalog, lalu verifikasi akun fotografer agar dapat mengumumkan jadwal.

## Hubungkan Google Drive

Aktifkan Drive API dan buat OAuth client jenis Web application di Google Cloud. Daftarkan callback yang tepat, misalnya `http://127.0.0.1:8080/v1/photographer/drive/callback` untuk stack loopback. Isi `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REDIRECT_URI`, dan `DRIVE_TOKEN_KEY` pada `.env` server. Buat kunci enkripsi acak 32 byte dalam format hex dengan `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`, lalu simpan hasilnya secara privat. Pertahankan kunci yang sama selama grant lama masih digunakan.

Restart layanan API dan worker dengan Compose setelah mengganti konfigurasi. Fotografer terverifikasi dapat menghubungkan Drive, memilih folder dan sesi sendiri, menyetujui hak jual, serta memasukkan harga rupiah dan lisensi. Tinjau hasil pemrosesan sebelum terbitkan. File asli tetap berada di Drive. Untuk penggunaan publik, ikuti persyaratan verifikasi Google untuk scope Drive baca saja. [Panduan scope Google Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)

Preview WebP disimpan di volume `previews` secara bawaan. Untuk penyimpanan lintas host, isi pengaturan `PREVIEW_S3_*` dan gunakan bucket privat yang hanya dapat dibaca atau ditulis oleh aplikasi.

## Galeri dan pencarian visual

Galeri manual menampilkan preview dari batch terbit pada zona dan tanggal yang dipilih. Untuk mengaktifkan pencarian visual, isi `AI_EMBEDDING_URL`, `AI_EMBEDDING_MODEL`, dan token provider jika diperlukan. Worker membuat embedding foto terbit secara bertahap. Ubah pengenal model saat versi inference berubah. Galeri manual tetap dapat digunakan selama pemrosesan. [Kontrak endpoint dan provider](docs/API.md)

## Development dan pemeriksaan

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm build
pnpm test
```

Untuk hot reload, gunakan Docker untuk database dan Redis, lalu jalankan proses Node dari terminal terpisah. Jalankan stack berikut dari kondisi stack Compose berhenti agar hanya satu worker yang mengonsumsi antrean.

```sh
node scripts/init-env.mjs
docker compose -f compose.yaml -f infrastructure/compose.dev.yaml up -d postgres redis
docker compose -f compose.yaml -f infrastructure/compose.dev.yaml run --rm migrate
pnpm --filter @ridephoto/api db:generate
```

Buka tiga terminal di root proyek dan jalankan masing-masing `pnpm dev:api`, `pnpm dev:worker`, dan `pnpm dev:web`. Pada mode ini frontend tersedia di port 3000 dan API di 3001. Perintah hot reload Nuxt menggunakan alamat API loopback default. Override Compose membuka PostgreSQL dan Redis hanya di loopback, pada port 15432 dan 16379.

Untuk login lewat Nuxt lokal, atur `AUTH_ORIGIN=http://127.0.0.1:3000` dan `AUTH_COOKIE_SECURE=false` di `.env`. Buka web menggunakan origin yang sama. Pada deployment HTTPS dengan Compose, atur `RIDEPHOTO_AUTH_ORIGIN` ke origin publik yang tepat dan `AUTH_COOKIE_SECURE=true`.

## Checkout dan operasional

Checkout memakai Midtrans Core API QRIS. Isi `MIDTRANS_SERVER_KEY`, `MIDTRANS_SIGNATURE_SECRET_KEY`, `RIDEPHOTO_COMMISSION_BPS`, dan kunci acak `DOWNLOAD_TOKEN_KEY` (32 byte dalam format hex). `MIDTRANS_ENV=sandbox` adalah mode awal. Atur notifikasi Midtrans ke `/v1/payments/midtrans` melalui origin HTTPS proyek. Dalam pengujian loopback, pembeli dapat menyegarkan status pesanan untuk membaca status langsung dari Midtrans. Aktifkan produksi setelah QRIS dan webhook tervalidasi menggunakan akun merchant. [Midtrans QRIS](https://docs.midtrans.com/reference/qris) · [Access keys](https://docs.midtrans.com/docs/access-keys)

## Panduan proyek

| Dokumen | Isi |
| --- | --- |
| [Arsitektur implementasi](docs/ARCHITECTURE.md) | Proses, dependensi, dan konfigurasi yang digunakan |
| [Database](docs/DATABASE.md) dan [API](docs/API.md) | Migrasi dan kontrak yang tersedia |
| [Aturan bisnis](docs/BUSINESS_RULES.md) dan [PRD](PRD.md) | Kebutuhan produk dan batas per fase |
| [Rencana implementasi](docs/IMPLEMENTATION_PLAN.md) | Fase 1–6 dan kriteria pengujian |
| [Evaluasi visual](docs/VISUAL_EVALUATION.md) | Dataset berizin, pemisahan kendaraan, dan metrik pencarian |
| [Deployment](docs/DEPLOYMENT.md) | Origin HTTPS, konfigurasi provider, monitoring, backup, dan pemulihan |
| [Progres](docs/PROGRESS.md) | Hasil verifikasi dan pekerjaan berikutnya |
| [Panduan kontributor](AGENTS.md) | Aturan kerja, ownership, dan penggunaan data sensitif |
