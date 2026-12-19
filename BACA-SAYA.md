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

## Kirim ke WordPress (plugin Shopee Linker 1.10.0+)
**Hubungkan situs (sekali):** di WordPress buka **Shopee Linker → Cari Komisi**, klik **Salin kode**. Di ekstensi buka tab
**WordPress**, tempel kode, klik **Tambah situs**, lalu pilih **Izinkan** saat Chrome meminta akses ke situs itu.
Ulangi untuk gwigwi.com, ryokotomo.com, dan todaykpop.com. Pilih satu sebagai **bawaan**.

Link affiliate dibuat otomatis (short link resmi) dengan **Tag ke 1** sesuai situs, misalnya `gwigwiweb`.

**Kirim ke beberapa situs sekaligus:** di bar tabel riset, dialog WP, dan panel halaman produk ada pilihan situs yang bisa
dicentang lebih dari satu (misalnya gwigwi + ryokotomo). Untuk tiap situs dibuat link sendiri dengan tag situs itu, jadi
laporan Shopee tetap bisa membedakan komisi per situs. Pilihan terakhir diingat, dan tombol **+WP** di kartu produk ikut memakai pilihan itu.

- **Tabel riset**: tombol **WP** di tiap baris → isi nama produk → **Simpan jadi produk** (Enter) atau **Masukkan antrean**.
  Centang banyak produk lalu **Kirim ke antrean WP**; namanya diisi nanti di WordPress (Shopee Linker → Cari Komisi).
- **Halaman produk shopee.co.id**: panel kanan bawah punya bagian **Kirim ke WordPress**. Judul, harga, gambar,
  spesifikasi, dan deskripsi listing ikut terkirim ke Detail Produk (dipakai generator artikel AI).
- **Hasil pencarian shopee.co.id**: setelah dicek komisinya, tombol **+WP** di kartu langsung memasukkan produk ke antrean situs bawaan.
- **Tab Saran Produk**: pilih situs → **Muat saran**. Muncul nama produk yang sering disebut di artikel tapi belum punya link.
  **Cari di Shopee** menampilkan listing yang cocok, diurutkan dari komisi terbaik. **Pakai ini** langsung menyimpannya
  sebagai produk, dan artikel lama otomatis ter-link. **Abaikan** = tidak disarankan lagi.
- Tanda **✓ gwigwi** = listing sudah jadi produk di situs itu, **⏳** = masih di antrean.
- Listing yang sudah pernah dikirim dikenali dari ID-nya: link lamanya diganti dan nama baru ditambahkan sebagai variasi.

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

## Pasaran Shopee → Mercari Hunt (v0.4.0)
Untuk membandingkan modal kaset dari Mercari dengan harga pasaran bekas di Shopee (dihitung di https://mercari.gwigwi.com).

**Sekali saja:** di Mercari Hunt buka **Dibeli → Pengaturan → Token extension Shopee → Buat token**, salin tokennya.
Di halaman pencarian shopee.co.id klik tombol **🎮 Kirim harga ke Mercari Hunt** (kiri bawah) → **Pengaturan** → tempel token → **Simpan**.

**Pakai:** di Mercari Hunt buka detail judul → **Cek pasaran Shopee**. Halaman pencarian Shopee terbuka dan panel Mercari Hunt
muncul otomatis dengan ID judul. Scroll supaya lebih banyak listing termuat, klik **↻ Baca ulang**, hilangkan centang listing
yang bukan kaset judul itu (listing yang terlihat seperti digital/aksesori/konsol atau baru/segel sudah otomatis tidak dicentang), lalu
**Kirim … harga ke Mercari Hunt**. Minimal 3 listing.

- Data diambil dari kartu hasil pencarian yang terlihat di layar Anda sendiri (tidak ada pengambilan data otomatis di latar belakang).
- Kondisi "bekas" ditebak dari nama listing (bekas/second/preloved/no box…); yang tidak menyebut kondisi tetap dikirim tanpa label.

### v0.4.1
- Listing yang namanya tidak memuat semua kata penting dari keyword (judul lain) otomatis tidak dicentang, supaya median tidak tercampur judul lain.

### v0.4.2
- Kotak **#nomor** di pojok kiri atas setiap kartu Shopee: klik untuk centang/hapus centang langsung di halaman (kartu yang tidak dihitung jadi pudar). Klik #nomor di daftar panel untuk menggulir ke kartunya.
- Pilihan manual tidak hilang saat ↻ Baca ulang.
- Pencocokan judul mengabaikan aksen (Pokémon = Pokemon).
- Kaset virtual/CFW/"beli 3 gratis 1" otomatis tidak dihitung.

### v0.4.3
- Pilihan **Kaset: Switch 1 / Switch 2** di panel (diingat). Listing Switch 2 (Nintendo Switch 2 Edition, NS2, "Switch 2") otomatis tidak dihitung saat memilih Switch 1, dan sebaliknya. Platform ikut dikirim ke Mercari Hunt.

### v0.4.4
- **Hanya bekas** (default aktif): hanya listing yang jelas bekas yang dihitung. Paling akurat dengan filter Shopee **Kondisi → Bekas** (tombol "Pakai filter Bekas Shopee" di panel mencentangnya otomatis). Tanpa filter itu, hanya listing yang menyebut bekas/second/preloved/no box di namanya yang dihitung.

### v0.5.0
- **Format: Kaset saja / Box lengkap** di panel (otomatis dari tombol Mercari Hunt lewat `mh_pack=box`). Mode Box hanya menghitung listing yang menyebut fullset/box lengkap/with box/CIB; mode Kaset melewati listing ber-box. Format ikut dikirim (`packaging`) sehingga Mercari Hunt menyimpan pasaran box terpisah.
