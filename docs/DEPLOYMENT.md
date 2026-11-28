# Deployment RideShot

## Stack lokal dan staging

Jalankan Compose dari root. PostgreSQL, Redis, dan penyimpanan preview memakai volume terpisah. Hanya Nginx terikat ke loopback. API dan worker dapat memakai image NestJS yang sama.

```sh
docker compose build api
docker image tag rideshot-api:latest rideshot-worker:latest
docker image tag rideshot-api:latest rideshot-migrate:latest
docker compose build web
docker compose up -d --no-build --wait
node scripts/smoke.mjs
docker compose exec -T worker node apps/api/dist/queue/probe.js
```

## Origin publik dan akun penyedia

Tempatkan reverse proxy TLS di depan Nginx. Set `RIDESHOT_AUTH_ORIGIN` ke origin HTTPS publik dan `AUTH_COOKIE_SECURE=true`. Teruskan header Host asal. Matikan logging query string untuk callback Google dan tautan unduhan bertoken. Pertahankan tiga password Compose dan kunci OAuth/unduhan sebagai rahasia dengan akses operator terbatas.

Daftarkan callback Google Drive dan webhook Midtrans pada origin HTTPS yang sama. Lakukan persetujuan OAuth dengan akun uji berizin. Uji QRIS di sandbox menggunakan nominal pilot dan verifikasi transaksi pada dashboard Midtrans sebelum beralih mode. Pencarian visual membutuhkan provider yang sudah dievaluasi. [Dokumentasi notifikasi Midtrans](https://docs.midtrans.com/docs/https-notification-webhooks)

## Monitoring

Admin bisa memantau batch, embedding, pesanan, ledger, dan payout dari dasbor. Periksa `/v1/health/live` dan `/v1/health/ready` lewat monitor server. Gunakan log `migrate`, `api`, dan `worker` untuk diagnosis dan probe BullMQ untuk membedakan antrean macet dari API sehat. Catat waktu antrean, jumlah job gagal, status pembayaran yang tertahan, dan deadline operasional di monitor yang digunakan saat produksi.

Payout dicatat setelah operator memverifikasi transfer di luar RideShot. Setel ambang `RIDESHOT_PAYOUT_MIN_IDR` sebelum membuka permintaan. Simpan bukti dan referensi transfer bersama rekonsiliasi internal.

## Cadangan dan pemulihan

Jalankan `pg_dump -U postgres -Fc rideshot` di container PostgreSQL, simpan cadangan terenkripsi, dan sertakan volume preview atau backup bucket privat. Uji `pg_restore --exit-on-error` ke database terpisah dengan pgvector. Periksa riwayat migrasi, jumlah pesanan, total ledger dan checksum sampel preview. Role `rideshot_app` perlu tersedia sebelum memulihkan ACL. Simpan kunci enkripsi Drive dan data provider secara terpisah agar grant bisa dibaca setelah restore. Jangan pakai volume proyek utama untuk uji pemulihan.

Sebelum pilot publik, uji sandbox gateway, OAuth nyata, kapasitas dan akurasi model dengan data berizin, serta tinjau kebijakan refund dan settlement. [Rencana evaluasi visual](VISUAL_EVALUATION.md)
