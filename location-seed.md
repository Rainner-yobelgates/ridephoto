# Seed lokasi Sunmori

Sumber *RideShot Blueprint v1.1*, hlm. 8–12 dan 32. Daftar ini adalah inventaris kandidat untuk validasi. Tingkat bukti menunjukkan seberapa spesifik sumber awal menyebut aktivitas, lokasi, atau fotografer. Status publik ditentukan melalui tinjauan lokasi.

## Cluster pilot

| Region | Area | Zone atau spot yang ditinjau | Bukti awal |
| --- | --- | --- | --- |
| DKI Jakarta | Senayan | Senayan City, Hang Lekir, Moestopo | Tinggi. S1 dan S2 menyebut aktivitas fotografer secara spesifik. |
| Jawa Barat | Ciwidey | Ciwidey–Rancabali, Situ Patenggang | Tinggi. S3 menyebut fotografer lokal dan area pemotretan. |
| Jawa Barat | Puncak | Jalur Puncak, Puncak Pass, Gunung Mas | Menengah. S4 mendukung rute populer. Titik perlu konfirmasi. |

## Kandidat ekspansi

| Region | Area/kandidat | Zone atau koridor | Bukti awal |
| --- | --- | --- | --- |
| Jawa Barat | Pangalengan | Koridor wisata Pangalengan | Kandidat. S4, perlu survei spot. |
| Banten / Tangerang | BSD | BSD City, zone belum ditentukan | Kandidat. S4, spot belum spesifik. |
| DKI Jakarta | Ancol | Kawasan Ancol, zone belum ditentukan | Kandidat. S4, spot belum spesifik. |
| Jawa Barat | Jalur Jayanti | Tanjakan / Jalur Jayanti | Menengah. S5, titik perlu verifikasi. |
| Jawa Tengah | Kopeng | Magelang–Kopeng | Menengah. S6 melaporkan aktivitas fotografer Sunmori. |
| Jawa Barat | Lembang | Lembang–Ciater | Usulan. Perlu konfirmasi lapangan. |
| Jawa Barat | Sentul | Sentul dan sekitarnya | Usulan. Perlu bukti lokasi. |
| Jawa Barat | Naringgul | Ciwidey–Naringgul | Usulan. Perlu konfirmasi fotografer setempat. |

## Aturan seed dan aktivasi

1. Simpan hierarki region → area → zone → spot. Gunakan slug stabil unik dalam parent/level, alias yang bisa dicari, `source_note`, dan `verified_at` setelah disetujui. Jalankan upsert idempoten. Seed ulang harus menjaga identitas dan hasil verifikasi yang telah dicatat.
2. Gunakan `CANDIDATE` untuk titik yang belum tervalidasi. Area atau zone dapat terverifikasi dengan bukti yang sesuai levelnya meski spot mikro masih kandidat. Gunakan `DISABLED` untuk entri yang dinonaktifkan. Publik hanya melihat lokasi yang verified dan aktif.
3. Konfirmasi nama, GPS atau segmen jalan, hari/jam aktif, dan contoh folder yang boleh diperiksa dengan 3–5 fotografer lokal per cluster. Simpan koordinat dan geometri sebagai nullable sampai ada bukti. Pilih `POINT`, `CORRIDOR`, atau `POLYGON` sesuai cakupan terverifikasi.
4. Catat zona waktu, kategori yang diizinkan, dan slot default per zone. Contoh `MORNING` pada 06.00–12.00 WIB bisa diubah admin. Jadwal dan popularitas publik perlu sumber atau inventory aktual.
5. Admin atau moderator berwenang menyetujui dan mengaudit aktivasi. Fotografer dapat mengusulkan lokasi. Pilih satu cluster untuk pilot setelah validasi.

## Referensi dari blueprint

- S1. ANTARA tentang [fotografi otomotif di koridor Senayan](https://www.antaranews.com/berita/4164231/street-fotografi-otomotif-semakin-populer).
- S2. Kumparan tentang [fotografer Sunmori di Senayan](https://kumparan.com/kumparannews/cerita-fotografer-sunmori-cari-cuan-jutaan-dari-jepret-moge-di-cfd-24rvV3LSUoE).
- S3. RRI Bandung tentang [fotografer jalanan Ciwidey](https://rri.co.id/bandung/hobi/2524918/sandi-shootmori-mengais-rezeki-lewat-foto-jalanan-ciwidey).
- S4. Liputan6 tentang [destinasi Sunmori](https://www.liputan6.com/otomotif/read/5628935/ingin-punya-foto-kece-saat-sunday-morning-ride-coba-berkendara-ke-daerah-ini).
- S5. RRI Bandung tentang [fotografer Jalur Jayanti](https://rri.co.id/bandung/hobi/2527811/kakang-shoot221-jemput-rezeki-tanjakan-viral-jalur-jayanti).
- S6. Suara Jateng tentang [fotografer di jalur Magelang–Kopeng](https://jateng.suara.com/read/2025/03/12/093128/cekrek-kisah-fotografer-sunmori-berburu-cuan-di-jalur-magelang-kopeng).

Lihat [architecture.md](architecture.md) untuk relasi sesi dan aturan kunci unik.
