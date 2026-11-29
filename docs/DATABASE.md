# Database RidePhoto

PostgreSQL 17 memakai image pgvector. Skema Prisma di `apps/api/prisma/schema.prisma` menghasilkan client TypeScript untuk NestJS. Migrasi awal `20261127000000_enable_vector` mengaktifkan extension `vector`. Riwayat migrasi tersimpan melalui Prisma Migrate. Readiness menjalankan operator jarak vektor lewat Prisma pada database itu.

## Hak akses dan migrasi

Compose menginisialisasi role aplikasi `ridephoto_app` dan memakai kredensial administratif terpisah untuk `prisma migrate deploy`. Proses API memakai URL database dengan role aplikasi. Data PostgreSQL tersimpan dalam named volume. Root `.env` digunakan untuk lingkungan lokal dan dikecualikan dari version control serta build context.

Migrasi `20261128000000_core_platform` menambahkan `User`, `AuthSession`, `PhotographerProfile`, `AuditLog`, `Location`, `LocationAlias`, `LocationProposal`, `OfficialEvent`, `PhotoSession`, dan `SessionParticipation`. Role aplikasi mendapat hak per tabel. Audit hanya mengizinkan baca dan tambah bagi role aplikasi.

Lokasi memakai relasi hierarkis. Slug unik per induk dan jenis, termasuk indeks parsial ketika induknya kosong. Sesi umum memakai kunci zona, tanggal, slot dan kategori. Sesi acara menambah ID event pada kunci. Kedua kasus memiliki indeks unik parsial tersendiri. Kunci partisipasi memasangkan ID sesi dan ID fotografer.

Seed dijalankan setelah migrasi melalui role aplikasi. Tujuh area awal berstatus kandidat, dengan koordinat kosong. Pengulangan seed menjaga status tinjauan admin.

Migrasi `20261128010000_photo_ingestion` menambahkan `DriveConnection`, `Batch`, dan `Photo`. Grant Drive disimpan terenkripsi. Setiap batch memiliki FK ke pasangan fotografer dan sesi. Keunikan folder per pasangan mencegah impor ganda. Foto mempertahankan satu baris per file sumber di dalam batch dan merekam revisi, status aktif, dan kunci preview. `runId` dan `processingAttempt` melindungi percobaan terbaru dari hasil worker lama. Status indexing dan publikasi dicatat terpisah.

Migrasi `20261128020000_visual_index` menambahkan `PhotoEmbedding` dengan vektor 512 dimensi. Embedding harus memakai revisi foto dan pengenal model yang aktif saat query. Worker memakai lease dan percobaan terpisah untuk memulihkan pemrosesan yang terputus. Pencarian mengurutkan jarak kosinus setelah memfilter inventori publik dalam zona dan tanggal terkait.

Migrasi `20261128030000_midtrans_checkout` menambahkan pesanan, item dengan snapshot harga, lisensi dan referensi Drive, serta ledger penjualan dan pembalikan. Kunci idempotensi unik per pembeli. ID transaksi gateway unik. Ledger hanya dapat ditambah oleh role aplikasi dan unik per item serta jenis catatan.

Migrasi `20261128040000_payout_operations` menambahkan `PayoutRequest`. Saldo dihitung dari ledger pesanan yang selesai atau dibalik dikurangi payout tertahan dan yang sudah dicatat. Pesanan yang sedang ditinjau ditahan. Perubahan ledger serta payout memakai lock transaksi per fotografer. Payout yang selesai menyimpan peninjau, waktu dan referensi transfer unik.

Aturan dan kunci yang perlu dibuktikan pada migrasi domain tercantum di [arsitektur produk](../architecture.md), [aturan bisnis](BUSINESS_RULES.md), dan [rencana implementasi](IMPLEMENTATION_PLAN.md).

Untuk publikasi, `Batch.embeddingPending` dan indeks parsial batch terbit memberi worker daftar kerja yang tahan restart. Pemindaian pemulihan menggunakan cursor ID. Indeks `Photo.previewKey` melayani pemeriksaan referensi sebelum penghapusan. Validasi saldo payout tetap memakai transaksi dan lock fotografer yang sama dengan perubahan ledger.

Jam pemotretan disimpan pada `Photo.capturedLocal` sebagai timestamp lokal kamera tanpa offset, diambil dari `imageMediaMetadata.time` saat indeks berjalan. EXIF hilang atau tidak valid menjadi NULL. Migrasi tidak menebak jam dari waktu unggah. Untuk mengisi album lama, indeks ulang lalu tinjau dan terbitkan kembali.
