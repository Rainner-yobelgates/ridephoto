# Evaluasi pencarian visual

Kumpulkan pasangan foto referensi dan foto sesi berlabel dari rider serta fotografer yang memberi izin. Pisahkan split menurut kendaraan agar foto motor yang sama tidak bocor dari data kalibrasi ke evaluasi. Catat model provider, versi, zona, tanggal, kondisi pencahayaan dan sudut. Sertakan motor sejenis dengan warna sama, gambar kabur, plat tertutup, dan query tanpa kecocokan di sesi.

Jalankan query pada lingkungan uji dan simpan urutan ID kandidat yang dikembalikan. Gunakan satu baris JSON per query dengan `vehicleId`, `split` (`train` atau `eval`), `expected` (ID foto valid dari anotasi), `returned` (ID hasil berurutan), dan `latencyMs`. Daftar `expected` kosong menandakan query tanpa kecocokan. Data evaluasi cukup memuat ID internal dan metrik. Simpan daftar dan foto berizin di lokasi privat.

```sh
node scripts/evaluate-visual-search.mjs predictions.jsonl
```

Bandingkan Recall@10, Recall@24, MRR, p95, dan proporsi query negatif yang mendapat kandidat. Ulangi untuk kelompok kasus sulit dan untuk setiap versi model. Tetapkan target internal setelah memperoleh baseline pilot. Pencarian plat/OCR memerlukan peninjauan privasi dan evaluasi tersendiri sebelum diaktifkan.
