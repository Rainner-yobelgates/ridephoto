# Desain pengalaman Ridephoto

Rancangan UX mobile-first berdasarkan *RideShot Blueprint v1.1*, hlm. 5–7 dan 13–18. Contoh copy dan arah visual di bawah adalah usulan untuk ditinjau saat prototipe.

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

## Arah visual usulan

- Gunakan kontras yang baik dan ruang yang cukup untuk foto. Tampilkan pencarian di awal layar. Gunakan warna aksen untuk tindakan utama dan label teks untuk status.
- Pada ponsel gunakan satu kolom untuk form dan grid hasil yang responsif. Pertahankan watermark terbaca tanpa menutupi subjek foto. Gunakan thumbnail kecil dan lazy loading untuk galeri panjang.
- Pastikan semua input memiliki label, fokus keyboard terlihat, dan perubahan progres/status dapat diumumkan pembaca layar. Pesan gagal menyebut tindakan berikutnya dan status tetap dapat dipahami tanpa warna.
- Gunakan copy langsung seperti “Lihat galeri” dan “Unduh foto HD”. Hindari klaim kepemilikan dari kemiripan visual, badge ramai tanpa data, atau informasi plat yang terekspos di kartu.

Lihat [PRD.md](PRD.md) untuk cakupan dan kriteria lulus, serta [location-seed.md](location-seed.md) untuk visibilitas lokasi.
