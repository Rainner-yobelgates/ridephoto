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

## Pemeliharaan inventori

Worker membersihkan hingga 250 sesi login kedaluwarsa per siklus (30 detik). Pemindaian preview membaca hingga 100 objek terkelola per siklus, dengan jeda satu jam setelah putaran selesai. File berumur lebih dari 24 jam dapat dihapus setelah worker mengunci batch dan memeriksa semua referensi foto, termasuk foto nonaktif. Batch dalam antrean atau sedang diproses dilewati. Objek dari batch yang telah dihapus tetap diperiksa referensinya. Setiap render baru memiliki key unik sehingga percobaan penghapusan lama tidak dapat menyentuh render berikutnya. Gunakan volume atau bucket privat yang khusus untuk satu deployment. Untuk S3, worker memerlukan ListBucket dan DeleteObject selain GetObject dan PutObject. Pada bucket dengan versioning, atur retensi versi noncurrent sesuai kebijakan backup.

## IP klien di belakang TLS

Compose menempatkan Nginx di alamat khusus pada network aplikasi. API hanya membaca header terusan dari alamat tersebut. Jika subnet bentrok, ganti `RIDEPHOTO_APPLICATION_SUBNET` dan `RIDEPHOTO_NGINX_IP` bersama. Di luar Compose, isi `AUTH_TRUST_PROXY_IP` dengan alamat Nginx yang dilihat socket API. Konfigurasi kosong menggunakan alamat koneksi langsung.

Untuk proxy TLS, set `RIDEPHOTO_TLS_TRUST_FILE` ke path file konfigurasi privat yang berisi `set_real_ip_from <IP-peer-TLS>;` dengan IP aktual yang dilihat Nginx. Proxy TLS harus menimpa X-Forwarded-For dari alamat koneksi klien. Batasi akses ke port ingress agar hanya peer itu yang dapat terhubung. Jika NAT membuat beberapa pengirim terlihat sebagai satu peer, beri proxy jalur jaringan khusus sebelum mempercayai alamat tersebut. Cek dua klien berbeda melalui origin HTTPS sesudah deployment.

## Pengiriman HD dan revisi lama

Semua replika API berbagi kuota Redis. Default 2 transfer per akun dan 8 total, dengan batas waktu 120 detik. Siapkan ruang temporer privat hingga 25 MiB per transfer aktif. API menulis sambil menghitung SHA-256, kemudian memeriksa metadata Drive, status paid dan token sebelum mengirim file. Batas tercapai menghasilkan HTTP 429. Jika Redis tidak tersedia API menolak transfer baru. Nginx mengalirkan unduhan tanpa buffering respons.

Deploy migrasi `20261128070000_embedding_revision` sebelum kode API/worker baru. Untuk koleksi sebelum perubahan ini, jalankan indexing ulang per batch dan tinjau lalu publikasikan kembali preview. Preview lama tetap mengikuti status publikasi sampai batch diindeks ulang. Key render baru membedakan sumber terverifikasi dari cache lama. Embedding lama keluar dari hasil visual sampai worker memverifikasi ulang sumbernya.
