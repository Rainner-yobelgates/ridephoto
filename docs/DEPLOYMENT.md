# Deployment RidePhoto

## Stack lokal dan staging

Jalankan Compose dari root. PostgreSQL, Redis, dan penyimpanan preview memakai volume terpisah. Hanya Nginx terikat ke loopback. API dan worker dapat memakai image NestJS yang sama.

```sh
docker compose build api
docker image tag ridephoto-api:latest ridephoto-worker:latest
docker image tag ridephoto-api:latest ridephoto-migrate:latest
docker compose build web
docker compose up -d --no-build --wait
node scripts/smoke.mjs
docker compose exec -T worker node apps/api/dist/queue/probe.js
```

## Origin publik dan akun penyedia

Tempatkan reverse proxy TLS di depan Nginx. Set `RIDEPHOTO_AUTH_ORIGIN` ke origin HTTPS publik dan `AUTH_COOKIE_SECURE=true`. Teruskan header Host asal. Matikan logging query string untuk callback Google dan tautan unduhan bertoken. Pertahankan tiga password Compose dan kunci OAuth/unduhan sebagai rahasia dengan akses operator terbatas.

Daftarkan callback Google Drive dan webhook Midtrans pada origin HTTPS yang sama. Lakukan persetujuan OAuth dengan akun uji berizin. Uji QRIS di sandbox menggunakan nominal pilot dan verifikasi transaksi pada dashboard Midtrans sebelum beralih mode. Pencarian visual membutuhkan provider yang sudah dievaluasi. [Dokumentasi notifikasi Midtrans](https://docs.midtrans.com/docs/https-notification-webhooks)

## Monitoring

Admin bisa memantau batch, embedding, pesanan, ledger, dan payout dari dasbor. Periksa `/v1/health/live` dan `/v1/health/ready` lewat monitor server. Gunakan log `migrate`, `api`, dan `worker` untuk diagnosis dan probe BullMQ untuk membedakan antrean macet dari API sehat. Catat waktu antrean, jumlah job gagal, status pembayaran yang tertahan, dan deadline operasional di monitor yang digunakan saat produksi.

Payout dicatat setelah operator memverifikasi transfer di luar RidePhoto. Setel ambang `RIDEPHOTO_PAYOUT_MIN_IDR` sebelum membuka permintaan. Simpan bukti dan referensi transfer bersama rekonsiliasi internal.

## Cadangan dan pemulihan

Jalankan `pg_dump -U postgres -Fc ridephoto` di container PostgreSQL, simpan cadangan terenkripsi, dan sertakan volume preview atau backup bucket privat. Uji `pg_restore --exit-on-error` ke database terpisah dengan pgvector. Periksa riwayat migrasi, jumlah pesanan, total ledger dan checksum sampel preview. Role `ridephoto_app` perlu tersedia sebelum memulihkan ACL. Simpan kunci enkripsi Drive dan data provider secara terpisah agar grant bisa dibaca setelah restore. Jangan pakai volume proyek utama untuk uji pemulihan.

Sebelum pilot publik, uji sandbox gateway, OAuth nyata, kapasitas dan akurasi model dengan data berizin, serta tinjau kebijakan refund dan settlement. [Rencana evaluasi visual](VISUAL_EVALUATION.md)

## Upgrade instalasi sebelum penggantian nama

Untuk instalasi Compose yang sudah memiliki data, cadangkan PostgreSQL dan preview. Temukan nama volume lama dengan `docker volume ls`. Set `RIDEPHOTO_VOLUME_PREFIX` di `.env` ke prefiks ketiga volume yang sudah ada agar Compose memakai kembali PostgreSQL, Redis, dan preview tersebut. Instalasi baru membuat volume mengikuti nama proyek Compose.

1. Ganti awalan variabel konfigurasi terkait proyek menjadi `RIDEPHOTO_` dan pertahankan nilainya. Untuk koneksi PostgreSQL langsung, ubah nama role aplikasi menjadi `ridephoto_app` serta nama database menjadi `ridephoto` di `DATABASE_URL`.
2. Siapkan image baru dengan `docker compose build`. Hentikan API dan worker lama sebelum mengubah PostgreSQL. Dari koneksi administratif yang memakai database `postgres`, jalankan `ALTER DATABASE <nama_db_lama> RENAME TO ridephoto` dan `ALTER ROLE <role_aplikasi_lama> RENAME TO ridephoto_app`. Pastikan role memakai password SCRAM, atau set ulang password role agar sesuai dengan `APP_DB_PASSWORD`.
3. Hentikan PostgreSQL, Redis, dan Nginx lama sebelum menjalankan `docker compose up -d --wait`. Jalankan perintah tanpa menghapus volume. Migrasi menambah hak role baru dan memindahkan email akun demo ke domain `@ridephoto.test`.
4. Periksa kesiapan API, login di alamat baru, dan isi katalog. Cookie sesi memiliki nama baru sehingga pengguna masuk lagi. Tautan unduhan yang diterbitkan sebelumnya bisa diminta ulang dari pesanan.
