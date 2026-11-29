# Desain pengalaman RidePhoto

Rancangan UX mobile-first berdasarkan *Blueprint v1.1*, hlm. 5–7 dan 13–18. RidePhoto adalah merek yang tampil pada produk.

## Rider

1. **Cari lokasi.** Pertanyaan pertama adalah “Kamu riding di mana?”. Autocomplete menampilkan area dan zone terverifikasi, memakai alias populer, dan menyebut area induk jika nama lokasi mirip.
2. **Tentukan tanggal.** Tampilkan tanggal lokal, slot yang tersedia, dan cakupan aktif. Slot “Semua” menelusuri slot pada tanggal tersebut. Jika rider memperluas pencarian, cakupan baru terlihat di hasil.
3. **Cari foto.** Tawarkan “Unggah foto motor” dan “Lihat galeri”. Sebelum upload, jelaskan format/ukuran yang diterima dan retensi sesuai kebijakan. Pencarian plat dapat tampil ketika beta diaktifkan untuk pengguna yang memenuhi syarat.
4. **Tinjau hasil.** Pertahankan lokasi/tanggal saat membuka detail atau kembali ke daftar. Kartu memuat preview ber-watermark, fotografer, dan harga. Gunakan judul “Hasil paling mirip” untuk ranking visual, dengan filter fotografer, waktu, atau spot jika datanya ada. Kelompokkan burst bila diperlukan tanpa menyembunyikan foto yang tetap bisa dibeli.
5. **Beli dan unduh.** Keranjang merangkum item, harga, total, dan ketentuan lisensi. Minta login saat checkout. Setelah QRIS, tampilkan status menunggu konfirmasi dari server. Riwayat pesanan menampilkan status pembayaran dan delivery per item. Tampilkan tombol unduh saat file siap dan rider berhak.

| State | Tampilan dan tindakan |
| --- | --- |
| `IDLE` | Pilih lokasi dan tanggal. Tampilkan galeri nyata pada lokasi yang terverifikasi. |
| `UPLOADING` | Tampilkan progres, pembatalan, atau pesan format/ukuran file yang dapat diperbaiki. |
| `SEARCHING` | Beri status pencarian. Sajikan kandidat yang sudah tersedia dengan pagination jika kontrak API mendukungnya. |
| `RESULTS` | Tampilkan thumbnail ber-watermark, ranking, filter, dan pilihan beberapa foto untuk keranjang. |
| `NO_MATCH` | “Belum ada foto yang cukup mirip.” Tawarkan galeri manual, slot lain, atau tanggal sekitar. |
| `NO_INVENTORY` | “Belum ada foto untuk lokasi dan tanggal ini.” Tawarkan ubah tanggal atau lokasi. Jadwal diumumkan tampil sebagai jadwal. |
| Gagal diproses | Beri pesan yang dapat ditindaklanjuti dan tombol coba lagi. Pertahankan pilihan lokasi/tanggal. |
| Pembayaran pending | “Menunggu konfirmasi pembayaran.” Beri instruksi QRIS dan status yang bisa dibuka dari riwayat. |
| Paid, delivery pending | “Pembayaran diterima. Kami sedang menyiapkan fotomu.” Tampilkan jalur bantuan jika persiapan gagal. |
| Paid, delivery ready | “Unduh foto HD.” Sajikan lisensi serta cara meminta ulang tautan jika kedaluwarsa dan hak unduh masih berlaku. |

## Portal fotografer

| Layar | Isi dan tindakan utama |
| --- | --- |
| Verifikasi | Status akun, pernyataan hak jual, dan kebutuhan payout yang ditetapkan mitra. |
| Sumber foto | Hubungkan Google Drive, pilih folder, dan lihat status koneksi. Tampilkan “Hubungkan ulang Google Drive” bila akses dicabut. |
| Buat batch | Pilih area/zone, spot opsional, tanggal, slot, kategori, harga default, dan lisensi. Tampilkan sesi tujuan sebelum konfirmasi. |
| Progres | `QUEUED`, `SCANNING`, `PROCESSING`, lalu `READY` atau `FAILED`. Tampilkan jumlah file, alasan gagal, dan opsi pemulihan yang tersedia. Progres tetap dapat dilihat setelah login ulang. |
| Tinjau & terbitkan | Periksa preview, harga, lisensi, dan original yang tidak tersedia. Gunakan tindakan “Terbitkan batch” setelah prasyarat terpenuhi. |
| Penjualan | Lihat hanya penjualan akun sendiri, pendapatan, settlement, refund, dan payout yang relevan. |

## Admin dan moderator

- Lokasi: tinjau sumber dan usulan; ubah status, alias, slot, dan metadata dengan audit. Utamakan zone kanonis saat meninjau lokasi yang tumpang tindih.
- Moderasi: tampilkan laporan, foto/batch terkait, alasan tindakan, dan hasil takedown. Akses detail mengikuti peran.
- Operasional: tampilkan koneksi Drive terputus, antrean atau indexing gagal, order paid dengan delivery tertunda, dan penyelesaian payout.

## Design system RidePhoto

Antarmuka memakai latar Dark Graphite (`#101216`), panel Charcoal (`#252A30`), teks Off-White (`#F5F5F2`), dan Electric Orange (`#FF6B35`) untuk tindakan utama, filter aktif, dan kemiripan visual. Judul memakai Alatsi, antarmuka memakai Instrument Sans, dan harga serta tanggal filter memakai Source Code Pro.

- Beranda menaruh pencarian zona dan tanggal di atas foto riding. Tombol utama membuka galeri. Direktori zona dan tombol jadwal membuka ringkasan zona, pemilih tanggal, dan sesi yang tersedia.
- Keranjang dan detail pesanan memakai susunan daftar foto dan panel QRIS. Kode pembayaran muncul pada detail pesanan ketika gateway menyediakannya.
- Galeri ponsel menempatkan jumlah hasil dan tombol keranjang pada header, diikuti filter aktif dan kartu foto satu kolom. Galeri memakai dua kolom pada tablet dan tiga pada desktop. Setiap kartu memuat pratinjau ber-watermark, nama fotografer, harga, lisensi, dan tindakan keranjang.
- Galeri menampilkan skor kemiripan hanya pada hasil yang dikembalikan oleh pencarian visual. Tanggal dan zona berasal dari filter Rider. Nomor plat dan waktu pengambilan foto memerlukan data dan dukungan produk tersendiri.
- Saat ada pilihan foto, bar keranjang menampilkan jumlah, total saat ini, serta tautan ke keranjang untuk meninjau pesanan QRIS. Server memvalidasi total checkout.
- Fokus keyboard terlihat dan tombol interaktif memakai area sentuh minimal 44 piksel. Pratinjau tetap tersedia pada ukuran aslinya melalui tautan kartu dan animasi mengikuti preferensi pengurangan gerak.

## Motion

Hero memakai reveal judul bertahap, parallax berbasis scroll pada browser yang mendukungnya, dan pergeseran kecil mengikuti pointer desktop. Kartu lokasi masuk saat direktori terlihat. Galeri manual memakai masonry, sedangkan hasil AI menjaga urutan ranking dengan grid dan animasi masuk terbatas. Penampil foto fullscreen mendukung Escape dan panah keyboard.

Foto referensi tampil lewat URL lokal sementara. Efek scan mengikuti permintaan aktif. Status pembayaran dan indexing mengikuti respons server. Tata letak, status teks, dan navigasi tetap tersedia saat pengurangan gerak aktif.

Lihat [PRD.md](PRD.md) untuk cakupan dan kriteria lulus, serta [location-seed.md](location-seed.md) untuk visibilitas lokasi.
