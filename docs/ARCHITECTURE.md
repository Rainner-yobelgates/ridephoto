# Arsitektur yang diimplementasikan

## Jalur request dan antrean

Nginx menerima koneksi lokal pada port 8080. Path `/v1/` diteruskan ke NestJS. Nuxt menangani halaman SSR dan route `/api/health`. Di dalam jaringan Compose, Nuxt memakai `NUXT_API_BASE=http://api:3001`. Browser mengakses origin Nginx yang sama.

| Lokasi | Peran saat ini |
| --- | --- |
| `apps/web` | Nuxt 4, Vue 3, TypeScript, Tailwind CSS. Katalog, akun dan dashboard berbasis API. Halaman `/status` memeriksa liveness. |
| `apps/api/src/main.ts` | Entry point REST. Modul health memeriksa PostgreSQL/pgvector melalui Prisma dan Redis melalui PING. Swagger mendeskripsikan endpoint yang terpasang. |
| `apps/api/src/worker.ts` | Entry point Nest application context untuk BullMQ. Worker menjalankan job probe berisi nonce. CLI produsen menunggu hasil dan mencocokkan nonce untuk membuktikan round trip. |
| `packages/shared-types` | Kontrak TypeScript untuk respons liveness yang digunakan oleh Nuxt dan NestJS. |
| `infrastructure/` dan `compose.yaml` | Build dan startup container, proxy Nginx, konfigurasi role PostgreSQL, Redis dan migrasi. |

Modul `auth` mengelola hash kata sandi, sesi, role guard, verifikasi fotografer dan throttling Redis. Browser mengirim cookie HttpOnly. Server menyimpan hash token dan mencocokkan sesi aktif pada setiap permintaan terlindungi. Mutasi terlindungi memeriksa origin. Modul `catalog` mengelola hierarki lokasi, pengajuan, event, dan partisipasi fotografer pada sesi bersama.

HTTP dan worker dibangun dari satu codebase NestJS. PostgreSQL menyimpan state persisten. Redis mendukung antrean. Status worker diperiksa dengan probe nyata. Integrasi Drive, S3, gateway, dan inference ditambahkan pada fase yang menggunakannya. Kontrak targetnya ada di [arsitektur produk](../architecture.md).

## Konfigurasi

API membaca `DATABASE_URL`, `REDIS_URL`, dan `PORT`. Worker memakai `REDIS_URL`. Gunakan generator environment pada README untuk menghasilkan kredensial lokal. Rahasia ditahan pada sisi server. Aplikasi web menerima alamat API internal melalui runtime config privat. Compose lokal mengekspos Nginx pada loopback. Deployment eksternal memerlukan pengaturan TLS, secret management, backup dan observabilitas pada Phase 6.
