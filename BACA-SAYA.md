# Cari Komisi — Shopee Affiliate (pemakaian pribadi)

## Pasang
1. Ekstrak zip ke folder tetap (jangan dihapus setelah dipasang), misalnya `Documents/cari-komisi`.
2. Buka `chrome://extensions`, nyalakan **Developer mode** (kanan atas).
3. Klik **Load unpacked**, lalu pilih folder `cari-komisi` (folder yang berisi `manifest.json`).
4. Pastikan Anda sudah login di https://affiliate.shopee.co.id di Chrome yang sama.

## Pakai
- **Riset keyword**: klik ikon ekstensi → ketik kata kunci → pilih urutan (Terlaris / Komisi tertinggi / dst.) → Cari.
  Saring dengan min komisi %, min komisi Rp, min terjual, rating, harga. Klik judul kolom untuk mengurutkan
  (Komisi Rp dan Potensi paling berguna). Centang produk lalu **Salin link affiliate**, **Simpan**, atau **Ekspor CSV**.
- **Di shopee.co.id**: setiap kartu produk diberi tombol **💰 Cek komisi**. Panel kanan bawah punya **Cek semua**
  (maksimal 60 produk, berjeda), saringan "Min %" untuk meredupkan produk berkomisi rendah, dan daftar komisi Rp tertinggi.
  Di halaman produk, panel menampilkan detail komisi dan tombol salin link.
- Hasil cek disimpan 6 jam supaya tidak bolak-balik meminta data ke Shopee.

## Catatan
- Data diambil dari menu **Penawaran Produk** di dashboard affiliate memakai login Anda, bukan Open API.
  Shopee membatasi 50 produk per halaman dan 500 produk per kata kunci.
- "Cek komisi" mencari judul produk di Penawaran Produk lalu mencocokkan ID-nya. Produk yang tidak muncul
  ditandai "Tidak ada di penawaran".
- "Potensi" = komisi Rp × angka terjual dari Shopee (dibulatkan oleh Shopee). Angka ini untuk membandingkan produk, bukan perkiraan pendapatan.
- Kalau Shopee mengubah API-nya, ekstensi bisa berhenti bekerja dan perlu diperbarui.
- Permintaan data dikirim lewat tab affiliate.shopee.co.id, karena Shopee menolak permintaan langsung dari ekstensi.
  Kalau tab itu belum terbuka, ekstensi akan membukanya sebagai tab tersemat (pinned) di latar belakang. Biarkan tab itu tetap terbuka.

## Memperbarui ke versi baru
Ganti isi folder `cari-komisi` dengan versi baru, lalu di `chrome://extensions` klik tombol ↻ (reload) di kartu Cari Komisi.
Refresh juga tab affiliate.shopee.co.id dan tab Shopee yang sedang terbuka.

## Rilis otomatis
Setiap push ke `main` menjalankan GitHub Actions. Kalau versi di `manifest.json` belum punya release, zip ekstensi
diterbitkan di tab **Releases** sebagai `cari-komisi-v<versi>.zip`. Untuk rilis baru, naikkan dulu `version` di manifest.json.
