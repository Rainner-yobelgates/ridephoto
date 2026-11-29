# Evaluasi pencarian visual

Kumpulkan pasangan foto referensi dan foto sesi berlabel dari rider serta fotografer yang memberi izin. Pisahkan split menurut kendaraan agar foto motor yang sama tidak bocor dari data kalibrasi ke evaluasi. Catat model provider, versi, zona, tanggal, kondisi pencahayaan dan sudut. Sertakan motor sejenis dengan warna sama, gambar kabur, plat tertutup, dan query tanpa kecocokan di sesi.

Jalankan query pada lingkungan uji dan simpan urutan ID kandidat yang dikembalikan. Gunakan satu baris JSON per query dengan `vehicleId`, `split` (`train` atau `eval`), `expected` (ID foto valid dari anotasi), `returned` (ID hasil berurutan), dan `latencyMs`. Daftar `expected` kosong menandakan query tanpa kecocokan. Data evaluasi cukup memuat ID internal dan metrik. Simpan daftar dan foto berizin di lokasi privat.

```sh
node scripts/evaluate-visual-search.mjs predictions.jsonl
```

Bandingkan Recall@10, Recall@24, MRR, p95, dan proporsi query negatif yang mendapat kandidat. Ulangi untuk kelompok kasus sulit dan untuk setiap versi model. Tetapkan target internal setelah memperoleh baseline pilot. Pencarian plat/OCR memerlukan peninjauan privasi dan evaluasi tersendiri sebelum diaktifkan.

Pengurutan eksak memakai jarak cosine naik. Kalibrasikan `AI_MIN_COSINE_SIMILARITY` di split train per versi model dengan contoh tanpa pasangan. Bekukan ambang sebelum mengukur split eval. Nilai kosong mempertahankan kandidat terdekat. Di bawah ambang, hasil dapat kosong. Bandingkan ANN pada salinan database dengan filter dan dataset yang sama apabila p95 eksak melampaui anggaran latensi. Ukur juga overlap top-24 dengan hasil eksak dan recall terhadap label kendaraan.

Pada pengukuran lokal PostgreSQL 17 / pgvector 0.8.1, satu batch berisi 8.000 vektor sintetis berdimensi 512. Dari 20 pengulangan dengan cache hangat, p95 eksekusi SQL eksak sekitar 50 ms. Planner tetap memilih pencarian eksak setelah penambahan HNSW. Dalam eksperimen terpisah dengan planner diarahkan ke HNSW, p95 sekitar 25 ms dan satu query menghasilkan 24 dari 24 tetangga eksak. Angka ini hanya mengukur database pada distribusi tersebut. Evaluasi identitas kendaraan, sesi lintas fotografer dan latensi provider tetap memerlukan data pilot.

Untuk kalibrasi offline, ekspor kandidat sebelum ambang diterapkan dan tambahkan `scores` berisi skor cosine sejajar dengan `returned` dalam urutan menurun. Jalankan `node scripts/evaluate-visual-search.mjs predictions.jsonl --calibrate`. Pada split train, alat memilih ambang yang memaksimalkan rata-rata proporsi query positif yang menemukan sedikitnya satu pasangan benar dan proporsi query negatif yang ditolak. Saat nilainya seri, ambang lebih ketat dipilih. Metrik keluaran hanya dihitung pada split eval. Hasil tidak mengubah konfigurasi aplikasi.

## Mengumpulkan hasil dari API pilot

Buat manifest JSONL privat. Tiap baris memuat `vehicleId`, `split`, `image` (jalur relatif terhadap manifest), `scope` (minimal `zoneId` dan `date`), dan `expected` (ID foto berlabel). Gunakan `sessionId` jika pilot mencakup satu sesi dari beberapa fotografer. Buat kasus negatif pada sesi yang berisi foto terindeks dari kendaraan lain, dengan `expected: []`.

```sh
node scripts/collect-visual-search.mjs http://127.0.0.1:3001 queries.jsonl > predictions.jsonl
node scripts/evaluate-visual-search.mjs predictions.jsonl --calibrate
```

Gunakan API pilot dengan provider aktif dan indeks siap. Kosongkan `AI_MIN_COSINE_SIMILARITY` di lingkungan pilot saat mengumpulkan kandidat untuk kalibrasi, lalu terapkan ambang hasil evaluasi secara terpisah. Kolektor berhenti pada galeri tanpa indeks atau respons API yang gagal. Jika server meminta jeda dengan header `Retry-After`, skrip menunggu lalu mencoba sekali. Keluaran berisi ID, skor, dan latensi. Simpan data dan hasil pengukuran di luar repositori.
