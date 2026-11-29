# API RidePhoto

Akses melalui Nginx di `http://127.0.0.1:8080`. NestJS menerbitkan OpenAPI melalui `GET /v1/docs-json` dan Swagger UI di `/v1/docs`.

| Metode dan path | Hasil |
| --- | --- |
| `GET /v1/health/live` | 200 dengan `{"status":"ok"}` saat proses HTTP melayani permintaan. |
| `GET /v1/health/ready` | 200 dengan `{"status":"ok"}` setelah operasi jarak vektor PostgreSQL dan Redis PING berhasil. Saat dependensi gagal, 503 dengan `{"status":"unavailable"}`. |
| `GET /api/health` | Route Nitro yang meneruskan liveness ke API melalui URL internal. Mengembalikan 200 saat tersambung, 503 saat upstream gagal, dan mencegah caching. |

Halaman `/status` memeriksa liveness melalui SSR. Tombol **Periksa lagi** menjalankan pemeriksaan ulang lewat origin yang sama. Perintah probe BullMQ pada README memeriksa worker.

## Akun dan katalog

Path endpoint di bawah memakai prefiks `/v1`. Selain galeri publik, daftar menggunakan respons `{items,page,limit,total}`. Kirim mutasi dari origin web yang sesuai. Endpoint terlindungi menggunakan cookie `ridephoto_session`. Klien menerima `401` saat sesi tidak berlaku dan `403` jika peran atau origin ditolak.

| Endpoint | Akses dan hasil |
| --- | --- |
| `POST /auth/register`, `POST /auth/login` | Publik. Membuat sesi untuk rider atau fotografer. Login juga menerima admin yang dibuat operator. |
| `GET /auth/me`, `POST /auth/logout` | Melihat akun pemilik sesi dan mencabut sesi yang sedang dipakai. |
| `GET /locations`, `GET /sessions` | Katalog publik dengan filter lokasi, tanggal, atau nama sesuai endpoint. Publik hanya melihat hierarki terverifikasi. |
| `GET /events` | Fotografer terverifikasi melihat event resmi di zona terverifikasi. |
| `GET /location-proposals`, `POST /location-proposals` | Fotografer melihat pengajuannya sendiri dan mengusulkan lokasi. |
| `GET /photographer/sessions`, `POST /photographer/sessions` | Fotografer melihat jadwalnya sendiri. Hanya fotografer terverifikasi dapat mengumumkan jadwal. |
| `GET /admin/photographers`, `PATCH /admin/photographers/:id` | Admin meninjau dan memutuskan verifikasi fotografer. |
| `GET /admin/locations`, `POST /admin/locations`, `PATCH /admin/locations/:id` | Admin melihat seluruh status master lokasi, membuat entri, dan mengubah status. |
| `GET /admin/location-proposals`, `PATCH /admin/location-proposals/:id` | Admin meninjau pengajuan. Persetujuan membuat entri kandidat. |
| `GET /admin/sessions`, `GET /admin/events`, `POST /admin/events` | Admin melihat sesi dan membuat event resmi menurut zona dan tanggal. |

Tanggal kalender memakai `YYYY-MM-DD` dan filter sesi mengikuti tanggal lokal zona. Lihat [arsitektur produk](../architecture.md) untuk jalan pengembangan indexing, pencarian, dan order.

## Foto dan Google Drive

Route di bawah memakai prefiks `/v1/photographer` dan membutuhkan akun fotografer terverifikasi. Rute mutasi terikat origin web. Callback OAuth terikat ke akun dan state sekali pakai.

| Endpoint | Hasil |
| --- | --- |
| `GET /drive`, `POST /drive/connect`, `GET /drive/callback`, `DELETE /drive` | Periksa konfigurasi dan status, mulai OAuth, selesaikan callback, atau putuskan koneksi lokal. |
| `GET /drive/folders` | Cari folder dengan `q` dan lanjutkan halaman dengan `pageToken`. |
| `GET /batches`, `POST /batches` | Daftar milik fotografer dan impor folder ke sesi yang ia ikuti. |
| `POST /batches/:id/retry`, `PATCH /batches/:id/publication` | Ulangi indexing atau atur publikasi setelah batch siap. |
| `GET /batches/:id/photos`, `GET /batches/:id/photos/:photoId/preview` | Daftar metadata dan akses WebP ber-watermark bagi pemilik. |

## Galeri dan pencarian visual

| Endpoint | Hasil |
| --- | --- |
| `GET /v1/gallery` | Daftar preview terbit lintas fotografer dengan `zoneId`, `date`, `sessionId` opsional, `limit` (1–100) dan `cursor`. Respons berisi `items`, `zone`, `limit`, `hasNext`, `nextCursor` dan `visualSearchEnabled`. Kirim kembali `nextCursor` dengan filter yang sama. Mulai dari awal saat filter berubah. |
| `GET /v1/gallery/:id/preview` | WebP ber-watermark untuk foto yang masih memenuhi syarat publikasi. |
| `POST /v1/gallery/search` | Unggah multipart berupa `image`, `zoneId`, `date`, dan `sessionId` opsional. Batas gambar 8 MiB. Mengembalikan maksimal 24 kandidat. Akses dibatasi per IP dan bergantung pada provider. |

Pencarian menormalkan foto di memori. Provider eksternal menerima `POST` JSON `{model,imageBase64}` dan mengembalikan JSON `{embedding}` berisi 512 angka hingga dan bukan vektor nol. `AI_EMBEDDING_TOKEN` dikirim sebagai bearer token jika diatur. Provider bertanggung jawab atas deteksi/crop kendaraan dan model embedding yang konsisten. Batas waktu diatur lewat `AI_EMBEDDING_TIMEOUT_MS`. RidePhoto menyimpan embedding foto terbit dan membuang gambar query dari memori setelah permintaan. Periksa kebijakan retensi provider sebelum penggunaan publik.

## Checkout Midtrans QRIS

| Endpoint | Hasil |
| --- | --- |
| `GET /v1/orders/config` | Status ketersediaan checkout berdasarkan konfigurasi server. |
| `POST /v1/orders` | Rider mengirim `photoIds` (maksimal 20), `idempotencyKey`, dan `expectedTotalIdr`. Server memotret harga dan lisensi dari inventori yang masih dapat dijual. Perubahan harga menghasilkan `409 PRICE_CHANGED` dengan total dan harga baru. |
| `GET /v1/orders`, `GET /v1/orders/:id` | Riwayat dan rincian bagi pembeli. |
| `POST /v1/orders/:id/refresh` | Periksa status QRIS dan pulihkan invoice yang belum tampil. |
| `POST /v1/payments/midtrans` | Callback bertanda tangan. Status, nominal, dan ID transaksi dikonfirmasi melalui Get Transaction Status. |
| `POST /v1/orders/:id/items/:itemId/download`, `GET` pada path yang sama dengan token | Pembeli pesanan lunas dapat meminta tautan lima menit untuk original dengan revisi yang dibeli. GET mengulang pemeriksaan entitlement. |

Jika file sumber hilang atau berubah, unduhan tertahan dan status pembayaran tetap tercatat. Refund membatalkan hak unduh. [Midtrans Status API](https://docs.midtrans.com/reference/get-transaction-status) · [Notifikasi Midtrans](https://docs.midtrans.com/docs/https-notification-webhooks)

## Operasional dan payout

| Endpoint | Hasil |
| --- | --- |
| `GET /v1/admin/operations` | Ringkasan status batch, embedding, order dan payout, serta total ledger. Ringkasan dapat tertinggal 15 detik per proses API. |
| `GET /v1/photographer/payouts` | Saldo yang tersedia, ambang minimum, dan riwayat pencairan milik akun. |
| `POST /v1/photographer/payouts` | Fotografer terverifikasi mengajukan nominal rupiah. Satu pengajuan aktif menahan dana hingga ditinjau. |
| `GET /v1/admin/payouts` | Antrean pencairan dari semua fotografer. |
| `PATCH /v1/admin/payouts/:id` | Admin menolak pengajuan atau mencatat transfer eksternal yang sudah diverifikasi. Referensi unik diperlukan saat mencatat transfer. |

Mutasi payout memakai sesi dan origin yang sama. Permintaan, penolakan, serta pencatatan pembayaran disimpan di audit. Payout membutuhkan `RIDEPHOTO_PAYOUT_MIN_IDR` yang ditetapkan operator.

Pesanan `REVIEW` bisa diperiksa kembali lewat endpoint refresh. Server meminta status ke Midtrans dengan ID pesanan yang sama dan mencocokkan nominal IDR serta ID transaksi. Settlement QRIS yang diterima dapat membuka unduhan. Refresh untuk `REVIEW` tidak membuat tagihan baru. Unduhan GET bisa mengembalikan `429 DOWNLOAD_BUSY` ketika kuota transfer akun atau platform penuh.

## Jelajah album dan jam lewat

- `GET /v1/gallery/albums` menyajikan maksimal 12 album layak jual per halaman, menurut tanggal riding terbaru. Parameter opsional `slot` dan `cursor`. Sampul memakai endpoint preview ber-watermark.
- `GET /v1/gallery/albums/:id` mengembalikan lingkup galeri album publik. Tautan rider adalah `/album/:id`. Album yang ditarik atau tak punya foto layak jual menghasilkan 404.
- `GET /v1/gallery/filters` menerima zona, tanggal, sesi dan album untuk pilihan spot dan fotografer. `GET /v1/gallery` dan `POST /v1/gallery/search` menerima tambahan `albumId`, `spotId`, `photographerId`, dan `passageTime` (HH:mm). Filter jam mencakup menit pilihan ±15 menit, dibatasi hari sesi.

`visualSearchEnabled` pada daftar galeri bernilai true jika halaman berisi foto, provider visual terkonfigurasi, dan lingkup filter memiliki minimal satu embedding siap pakai untuk model dan revisi aktif.
