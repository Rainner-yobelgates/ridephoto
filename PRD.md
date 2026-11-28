# PRD Ridephoto

Status rancangan MVP. Sumber *RideShot Blueprint v1.1*, 27 November 2026, hlm. 3–7 dan 24–31.

## Tujuan produk

Rider Sunmori memilih tempat dan tanggal, lalu mencari foto motornya sekali untuk melihat kandidat dari beberapa fotografer. Fotografer menghubungkan folder Drive, memublikasikan batch ke sesi bersama, dan menjual foto HD melalui platform. Rider dapat membeli dan mengunduh foto dengan satu akun.

Masalah yang diuji saat pilot adalah apakah rider lebih mudah menemukan foto tanpa mengetahui nama fotografer, dan apakah fotografer bersedia memublikasikan batch berulang kali dengan biaya operasional yang layak.

## Aktor dan akses

| Aktor | Hak dan kebutuhan |
| --- | --- |
| Rider tamu | Cari lokasi dan sesi, lihat preview, dan coba pencarian visual dengan pembatasan penyalahgunaan. |
| Rider terdaftar | Checkout, lihat riwayat pesanan sendiri, dan unduh item berhak. |
| Fotografer terverifikasi | Nyatakan hak jual, hubungkan Drive, kelola batch dan harga, lihat penjualan dan pendapatan sendiri. Bisa mengusulkan spot. |
| Moderator | Tinjau laporan dan sengketa dengan akses terbatas. Aktivasi spot hanya jika kewenangannya diberikan. |
| Admin | Kelola master lokasi, kategori, verifikasi fotografer, fee, payout, dan audit tindakan. |

## Cakupan MVP

| ID | Kebutuhan |
| --- | --- |
| LOC-01 | Platform mengelola region, area, zone, spot, alias, dan status verifikasi. Fotografer memakai master yang tersedia. Zone dan tanggal lokal, slot, serta kategori membentuk sesi umum bersama. Official event opsional dikelola admin atau organizer berwenang. |
| SUP-01 | Fotografer terverifikasi menyatakan hak jual, menghubungkan Drive, memilih folder, lalu mengisi zone, tanggal, slot, kategori, harga default, dan lisensi. Spot opsional. |
| SUP-02 | Indeks berjalan di server dan menampilkan progres, jumlah file, dan alasan kegagalan. Fotografer meninjau preview sebelum memublikasikan batch. Pencabutan izin atau original hilang memblokir penjualan yang terdampak. |
| DIS-01 | Rider memilih area/zone dan tanggal, lalu dapat menyaring slot, mengunggah foto referensi, atau menelusuri galeri manual. Hasil menggabungkan foto published, READY, dan sellable dari sesi yang sesuai. |
| DIS-02 | Kartu menampilkan preview ber-watermark, harga, dan fotografer. Pencarian visual mengurutkan kandidat menurut kemiripan. Jika hasil lemah, rider bisa mengubah cakupan atau menelusuri galeri. |
| PAY-01 | Rider terdaftar membuat keranjang dan membayar lewat QRIS melalui penyedia yang sesuai. Backend menghitung ulang harga dan menyimpan snapshot harga, lisensi, serta fotografer. |
| PAY-02 | Pembayaran terverifikasi memberi hak unduh sesuai item. Pembeli melihat status delivery dan riwayat, termasuk jika original perlu dipulihkan atau kasus masuk penanganan refund. |
| OPS-01 | Admin dapat meninjau laporan, menjalankan takedown, menahan payout yang disengketakan, dan merekonsiliasi pembayaran, refund, fee, serta payout lewat ledger. |
| PRI-01 | Rider melihat tujuan pemrosesan dan retensi foto referensi sebelum upload. Sistem mendukung penghapusan sesuai kebijakan, pembatasan pencarian, dan audit yang menjaga data sensitif. |

Setelah baseline visual, OCR plat dapat diuji sebagai beta dengan hasil benchmark dan kontrol privasi yang memadai. Roadmap juga menempatkan multi-zone, My Garage, dan notifikasi opt-in setelah pilot. MVP berfokus pada web mobile-first di satu cluster. Face recognition, pelacakan kendaraan real-time, live camera upload, aplikasi native, dan wallet konsumen berada di luar cakupan.

## Tahapan dan ukuran keberhasilan

| Tahap | Syarat lanjut |
| --- | --- |
| 0. Validasi lapangan | Wawancarai calon fotografer, pilih satu cluster, dan dapatkan sampel foto berizin serta komitmen uji coba. |
| 1. Master lokasi | Seed dan alias dapat dijalankan ulang. Batch lintas fotografer masuk ke sesi yang sama sesuai kunci. |
| 2. Ingestion | Folder skala ribuan file dapat diproses dengan progres, resume, retry, dan preview. |
| 3. Search beta | Baseline crop dan pgvector mencapai target internal recall dan latency pada dataset berizin. |
| 4. Commerce | QRIS sandbox, ledger, dan unduhan berizin dapat direkonsiliasi, termasuk webhook ulang dan delivery gagal. |
| 5. Pilot | Ukur funnel dan biaya sebelum ekspansi. Target rencana adalah satu area, 10–20 fotografer, dan kapasitas 100.000 foto. |
| 6. Ekspansi | Evaluasi OCR dan wilayah lain setelah akurasi, privasi, retensi, serta biaya memenuhi kriteria. |

Pantau fotografer aktif dan batch terbit, waktu ingest hingga publish, search-to-preview, no-result rate, konversi preview-to-cart dan cart-to-paid, GMV, paid-to-ready, original-missing rate, pembelian/unggahan ulang, serta pendapatan bersih per order dan biaya AI per 1.000 foto. Ambang keberhasilan ditetapkan setelah data pilot atau benchmark awal tersedia.

## Acceptance criteria

| Skenario | Dinyatakan lulus ketika |
| --- | --- |
| Seed ulang | Identitas lokasi, slug, dan alias tetap unik. Spot kandidat tidak tampil sebagai titik publik. |
| Sesi bersama | Tiga fotografer yang memakai kunci sesi sama masuk satu sesi, termasuk pada permintaan bersamaan. Kepemilikan batch tetap terpisah. |
| Pencarian | Hasil terbatas pada cakupan yang dipilih dan status published + READY + sellable. Galeri manual tetap tersedia saat tidak ada kandidat. |
| OCR beta | Bila diaktifkan, OCR kabur atau gagal tidak menghapus kandidat visual yang relevan dan tidak menghasilkan klaim identitas. |
| Resume indexing | Logout tidak menghentikan worker. Progres dan kegagalan bisa dibuka lagi oleh pemilik batch. |
| Drive revoke | Portal menunjukkan koneksi terputus. Foto terdampak tak dapat dijual jika original tidak tersedia. Order paid masuk penanganan delivery bila diperlukan. |
| Webhook ulang | Event berulang menghasilkan satu transisi pembayaran, satu pencatatan hak di ledger, dan semantik satu delivery per entitlement. |
| Unduhan | Hanya pembeli berhak memperoleh tautan berumur pendek. Akses kedaluwarsa atau dicabut sesuai kebijakan. |
| Payout dan sengketa | Settlement, refund, adjustment, dan payout dapat ditelusuri lewat ledger append-only. Takedown menyembunyikan foto dari katalog. |
| Privasi | Foto referensi terhapus sesuai retensi. Laporan, takedown, dan audit dapat dijalankan sesuai hak akses. |

## Keputusan terbuka

- Pilih cluster pilot di antara Senayan, Ciwidey–Rancabali, dan Puncak setelah validasi lapangan. Uji apakah zone atau spot menjadi unit pencarian default di rute yang beririsan.
- Putuskan merek publik, persyaratan hak jual dan lisensi, eksklusivitas, retensi, serta kebijakan pengunduhan order lama setelah akses Drive dicabut atau foto diturunkan.
- Uji model AI dengan foto nyata berizin. Tetapkan target Recall@10, Recall@50, p95 latency, false match, dan biaya sebelum menyatakan performa. Putuskan waktu peluncuran OCR berdasarkan hasil.
- Pilih penyedia pembayaran dan aturan fee, settlement, refund, serta minimum payout. Pendaftaran gratis dan komisi sekitar 15% masih hipotesis. Harga Rp15.000 dan volume dalam blueprint merupakan simulasi.
- Evaluasi apakah Drive cukup andal untuk delivery dan kapan perlu cache atau escrow berizin. Tinjau hak cipta, privasi, dan tata kelola pembayaran dengan pihak yang kompeten sebelum peluncuran komersial.

Untuk detail alur lihat [design.md](design.md). Untuk kontrak teknis lihat [architecture.md](architecture.md).
