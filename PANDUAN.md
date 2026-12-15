# Panduan HP Gilplas: absensi wajah dan jemput bahan baku

Absensi dilakukan di HP Android kepala gudang. Karyawan scan wajah di HP itu, hasilnya tersimpan di Google Sheet perusahaan, lalu laptop utama menarik absensi seminggu ke payroll.

```
Laptop SI  ──kirim data karyawan──▶  Google Sheet  ◀──absen & pekerjaan──  HP kepala gudang
Laptop SI  ◀──tarik absensi seminggu──  Google Sheet
```

Pemasangan dilakukan sekali, kira-kira 20 menit.

## 1. Google Sheet dan Apps Script (sekali)

1. Masuk ke akun Google perusahaan, buat Google Sheet baru, beri nama misalnya **Absensi Gilplas**.
2. Buat sheet (tab) bernama **Pengaturan**. Isi sel **A1** dengan `PIN` dan sel **B1** dengan PIN pilihan Anda, misalnya `5821`. Hindari PIN yang diawali angka 0.
   Isi juga sel **A2** dengan `PIN kru armada` dan sel **B2** dengan PIN lain khusus kru armada, misalnya `7394`. PIN kru hanya bisa membuka halaman jemput, tidak bisa membuka absensi, gudang, atau data karyawan. Jangan beri tahu PIN B1 ke kru armada.
3. Buka menu **Ekstensi → Apps Script**. Hapus isi yang ada, lalu tempel seluruh isi file `apps-script/Code.gs`. Tekan ikon simpan.
4. Tekan **Terapkan (Deploy) → Deployment baru**. Pada ikon roda gigi pilih **Aplikasi web**, lalu isi:
   - Jalankan sebagai: **Saya**
   - Yang memiliki akses: **Siapa saja**
5. Tekan **Terapkan**, lalu izinkan akses saat diminta. Bila muncul "Google belum memverifikasi aplikasi ini", pilih **Lanjutan → Buka (tidak aman)**. Ini skrip Anda sendiri.
6. Salin **URL aplikasi web** yang berakhiran `/exec`. URL ini dipakai di laptop dan di HP.

Tab Karyawan, Peran, Wajah, dan Absensi dibuat otomatis saat pertama dipakai.

"Siapa saja" berarti siapa pun yang tahu URL bisa memanggilnya, tetapi setiap panggilan wajib membawa PIN. Jangan sebarkan URL dan PIN di luar kepala gudang dan admin. Google Sheet-nya sendiri tetap privat dan tidak perlu dibagikan.

Bila nanti `Code.gs` diperbarui: **Terapkan → Kelola deployment → ikon pensil → Versi: Versi baru → Terapkan**. Dengan cara ini URL tidak berubah.

## 2. Halaman HP di GitHub Pages (sekali)

Kamera HP hanya bisa dipakai dari halaman https. Karena itu halaman absensi ditaruh di GitHub Pages (gratis). Halaman ini tidak memuat data karyawan apa pun.

1. Buka repo **gilplas-absensi** di GitHub, lalu **Settings → General → Danger Zone → Change visibility → Make public**. GitHub Pages gratis hanya untuk repo publik. Isi repo ini hanya kode halaman, tanpa data, URL, atau PIN.
2. Buka **Settings → Pages**. Pada *Build and deployment*, pilih *Source*: **Deploy from a branch**, *Branch*: **main**, folder **/ (root)**, lalu **Save**.
3. Tunggu 1–2 menit. Alamat halaman: `https://alvinnorway-stack.github.io/gilplas-absensi/`

## 3. Laptop SI Gilplas (sekali, dan setiap ada karyawan baru)

1. **Pengaturan → Integrasi**: isi **Link Apps Script absensi** (URL `/exec`) dan **PIN absensi** (sama dengan B1), lalu simpan.
2. **Data karyawan → Kirim ke HP absensi**. Daftar karyawan aktif dan pilihan pekerjaan (dari Parameter upah) terkirim ke Google Sheet.
3. Ulangi langkah 2 setiap ada karyawan baru, karyawan keluar, atau jabatan berubah.

## 4. HP kepala gudang (sekali)

1. Buka alamat GitHub Pages di **Chrome**. Pada menu titik tiga pilih **Tambahkan ke layar utama** supaya terbuka seperti aplikasi.
2. Tab **Pengaturan**: isi URL `/exec` dan PIN, lalu tekan **Simpan dan muat data**. Izinkan kamera saat diminta.
3. Tab **Wajah**: daftarkan wajah setiap karyawan satu per satu.
   - Pilih nama karyawan. Jelaskan bahwa yang disimpan hanya 128 angka ciri wajah, bukan foto, dan bisa dihapus kapan saja. Lalu centang persetujuannya.
   - Minta karyawan menatap kamera di tempat terang, lalu tekan **Ambil wajah**. Aplikasi mengambil 5 contoh.
   - Bila karyawan keluar atau meminta datanya dihapus, pilih namanya lalu tekan **Hapus data wajah karyawan ini**.

## 5. Pemakaian harian

- **Pagi (tab Absen, mode Otomatis)**: HP diletakkan di depan pintu. Karyawan menatap kamera sampai namanya muncul, lalu **menoleh pelan ke kiri atau ke kanan** (berkedip pelan juga diterima). Nama dan jam masuk muncul, lalu tersimpan. Bila setelah 8 detik belum lolos, muncul tombol **Catat (nama) (saya lihat orangnya langsung)** untuk kepala gudang. Absen seperti ini ditandai "dikonfirmasi kepala gudang" di kolom skor_wajah.
- **Pulang**: pilih mode **Pulang**, lalu karyawan scan lagi.
- **Tab Pekerjaan**: atur pekerjaan tiap orang hari ini, misalnya helper yang hari itu menjadi tenaga harian lepas. Bisa diubah sampai akhir hari. Orang yang lupa scan bisa ditambah di **Tambah orang yang lupa scan**. Tekan **Simpan ke Google Sheet**.
- **Sinyal hilang**: absen tetap tercatat di HP dan dikirim otomatis saat sinyal kembali.

## 6. Payroll mingguan di laptop

1. Buka **Tenaga kerja (payroll)**, lalu buka periode minggu itu.
2. Tekan **Tarik absensi dari HP**. Yang terisi otomatis:
   - **Payroll harian**: pekerjaan per hari (Sen–Sab) dan hari kerja. Hari di jabatan sendiri dibayar upah pribadi. Hari di pekerjaan lain dibayar tarif pekerjaan itu.
   - **Payroll sortir**: jumlah hari kerja (untuk uang makan dan ongkos).
   - Kg sortir, lembur, lainnya, dan potongan kasbon yang sudah diisi **tidak berubah**.
3. Periksa tiap kelompok, lengkapi kg sortir dan lembur, lalu lanjutkan seperti biasa.

Penarikan bisa diulang kapan saja selama payroll masih draf. Payroll yang sudah final dilewati. Bila muncul "Kode tidak ada di SI", kirim ulang data karyawan dari laptop, lalu tekan **Simpan dan muat data** di HP.

## 7. Data pribadi dan persetujuan

Ciri wajah termasuk **data biometrik**, yaitu data pribadi yang bersifat spesifik menurut UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi. Karena itu:

- Wajah hanya didaftarkan setelah karyawan **setuju secara tegas**. Centang persetujuan di HP wajib, dan waktunya tercatat di tab Wajah. Sebaiknya juga ada persetujuan tertulis yang ditandatangani karyawan.
- Yang disimpan hanya 128 angka ciri wajah, **bukan foto**. Pengenalan wajah berjalan di HP, tidak dikirim ke layanan lain.
- Data wajah dihapus bila karyawan keluar atau memintanya.
- Google Sheet jangan dibagikan ke orang lain. URL dan PIN hanya untuk kepala gudang dan admin.

## 8. Bila ada masalah

| Masalah | Yang dilakukan |
|---|---|
| "PIN salah" | Samakan PIN di HP, laptop, dan sel B1 sheet Pengaturan. HP kru armada memakai PIN sel B2. |
| "PIN kru armada hanya untuk halaman jemput" | PIN kru (B2) dipakai di HP absensi atau gudang. Pakai PIN B1 di sana. |
| "Jawaban Apps Script bukan data absensi" | Deployment belum diatur ke akses "Siapa saja", atau URL bukan yang berakhiran `/exec`. |
| Gerak kepala tidak terbaca | Menoleh sedikit lebih jauh dan pelan, wajah tetap di dalam lingkaran. Bila tetap gagal, pakai tombol Catat manual. |
| Wajah tidak dikenali | Cari tempat lebih terang. Di Pengaturan HP pilih ketelitian **Longgar**, atau daftarkan ulang wajahnya. |
| Wajah tertukar dengan orang lain | Di Pengaturan HP pilih ketelitian **Ketat**, lalu daftarkan ulang kedua orang itu. |
| Scan lambat di HP lama | Tutup aplikasi lain. Model wajah sudah tersimpan di HP setelah dibuka pertama kali. |

## 9. Jemput bahan baku (HP kru armada)

Kru armada memakai halaman **https://alvinnorway-stack.github.io/gilplas-absensi/jemput.html** untuk mengirim foto barang dan nota timbang lapak. Halaman ini menggantikan kiriman foto ke grup WA. Bila masih ingin dibagikan ke WA, ada tombol **Bagikan foto ke WhatsApp**. Foto tersimpan di Google Drive perusahaan, di folder **Foto Jemput Gilplas**.

**Sekali saja: perbarui Apps Script.** Fitur jemput butuh izin Google Drive.
1. Buka Google Sheet absensi, lalu **Ekstensi → Apps Script**. Ganti seluruh isi dengan `Code.gs` versi baru, lalu simpan.
2. Pilih fungsi `izinkanDrive` di bilah atas, lalu tekan **Jalankan**. Izinkan akses Google Drive saat diminta. Folder "Foto Jemput Gilplas" akan dibuat.
3. **Terapkan → Kelola deployment → ikon pensil → Versi: Versi baru → Terapkan.** URL tetap sama.

**HP kru armada (sekali).** Buka alamat jemput.html di Chrome, lalu pilih **Tambahkan ke layar utama**. Di **Pengaturan**, isi URL `/exec` dan **PIN kru armada** (sel B2), bukan PIN kepala gudang.

**Alur harian:**
1. **Laptop → Jemput bahan baku**: buat tugas (tanggal, lapak, armada, kru), lalu tekan **Kirim tugas ke HP armada**.
2. **HP kru di lapak**: pilih tugas, lalu tekan **Ambil foto barang** dan **Ambil foto nota timbang**. Seluruh kertas harus masuk foto. Isi catatan bila perlu, lalu tekan **Selesai dijemput**.
3. **Laptop**: tekan **Tarik foto dari HP**, buka jemputnya, lalu tekan **Baca nota timbang (OCR)**. Tiap baris "86-16" dibaca sebagai bruto 86 dikurangi alas 16, jadi bersih 70 kg. Cocokkan dengan foto. Pilih jenis barang untuk singkatan yang belum dikenal (mis. Btl = Botol). Singkatan itu diingat untuk berikutnya.
4. **Kepala gudang menimbang ulang**: isi kolom **Timbang gudang (kg)** dan harga per kg, lalu tekan **Simpan berat**. Selisihnya tampil sebagai susut perjalanan. Selisih di atas 3% ditandai kuning.
5. **Buat nota pembelian →**: berat yang dipakai adalah berat timbang ulang gudang. Atur status bayar, lalu simpan.
6. Di halaman nota, tekan **Kirim PDF ke penjual** atau **Kirim gambar ke penjual**. Di laptop Windows, file diunduh lalu WhatsApp nomor penjual terbuka (nomor dari data Supplier). Lampirkan file dari folder Unduhan.

**Biaya jemput per kg** tampil di bawah daftar jemput per bulan: total akun 403 (upah supir dan kernet, solar truk, servis, oli) dibagi berat bahan yang dibeli lewat jemput (berat gudang). Angka ini dipakai untuk HPP bahan baku saat tutup buku.

## 10. Giling dan jemur (HP kepala gudang)

Kepala gudang memakai halaman **https://alvinnorway-stack.github.io/gilplas-absensi/gudang.html** untuk melapor giling dan jemur. Laporan masuk ke Google Sheet (sheet **GudangLapor**), lalu laptop menariknya sebagai draf yang disetujui admin.

**Sekali saja: perbarui Apps Script.** Ganti seluruh isi `Code.gs` dengan versi baru, simpan, lalu **Terapkan → Kelola deployment → ikon pensil → Versi: Versi baru → Terapkan**. URL tetap sama.

**HP kepala gudang (sekali).** Buka alamat gudang.html di Chrome, pilih **Tambahkan ke layar utama**. Di **Pengaturan**, isi URL `/exec` dan PIN yang sama dengan HP absensi.

**Alur:**
1. **Laptop → Proses → Giling & jemur**: tekan **Kirim ke HP gudang** sekali di awal, supaya daftar nama barang jadi terkirim ke HP. Ulangi bila ada barang jadi baru.
2. **Selesai giling (basah)** di HP: isi tanggal, pilih **nama bahan** (barang jadi), isi **asumsi berat per karung** dan **jumlah karung**. Beratnya dihitung otomatis (asumsi × karung). Tekan **+ Tambah ke daftar** dan bahan itu masuk ke tabel. Ulangi untuk bahan lain yang juga selesai digiling hari itu, lalu tekan **Kirim laporan selesai giling**. Berat bahan masuk tidak perlu diisi.
3. **Selesai jemur (kering)** di HP: barang kering ditimbang bertahap karena timbangan tidak muat semua karung sekaligus. Caranya:
   - Pilih nama bahan.
   - Di setiap baris timbang, isi **berat (kg)** dan **jumlah karung** yang ditimbang (misalnya 4 karung). Tekan **+ Tambah baris timbang** untuk penimbangan berikutnya, sampai semua karung bahan itu tertimbang.
   - Centang **Basah bahan ini sudah habis dijemur** bila memang habis.
   - Tekan **Simpan & tambahkan**. Total berat dan total karung dijumlah otomatis dari semua baris yang terisi, lalu masuk ke tabel, dan isian kosong lagi untuk bahan berikutnya.
   - Setelah semua bahan masuk tabel, tekan **Kirim laporan selesai jemur**.

   Rincian tiap penimbangan tersimpan di Google Sheet. Rincian ini bisa dilihat lewat **Detail**, baik di HP maupun di laptop.
4. Laporan yang sudah dikirim tampil di bawah formulir (**Laporan hari ini**) dan di **Riwayat**. Laporan yang belum masuk SI masih bisa dihapus. Bila tidak ada sinyal, laporan disimpan di HP dan terkirim otomatis saat ada sinyal.
5. **Laptop**: tekan **Tarik laporan dari HP**, periksa draf, lalu tekan **Setujui semua**. Selesai giling baru bisa disetujui setelah payroll sortir minggu itu di-final-kan (stok antri giling harus cukup). Admin juga bisa mengisi laporan yang sama langsung di laptop.
6. **Neraca massa** di bagian bawah halaman menampilkan berat dibeli, hasil sortir, selesai giling, kering, dan terkirim untuk bulan terpilih dan kumulatif, beserta susut tiap proses. Karena giling dan jemur memakai asumsi berat, susutnya masih perkiraan. Angka sebenarnya terkoreksi saat hitung fisik dan saat truk ditimbang.

## 11. Muat truk dan surat jalan (HP kepala gudang + laptop admin)

Sekali: tempel ulang `apps-script/Code.gs` ke Apps Script, lalu Deploy → Kelola deployment → Edit → Versi baru. Isi alamat dan No. WA tiap buyer di Data induk → Buyer, dan alamat/telepon perusahaan di Pengaturan (dipakai untuk kop surat jalan).

1. **HP kepala gudang → tab "Pengiriman".** Isi buyer (alamat kirim terisi otomatis), no. polisi truk, nama sopir, lalu ambil foto KTP sopir, surat-surat kendaraan, dan kendaraan (plat nomor harus terlihat). Foto langsung terkirim; tunggu sampai semuanya bertanda "terkirim". Semua data ini otomatis terisi di surat jalan di laptop, dan fotonya bisa dilihat di SI. Foto KTP adalah data pribadi: simpan seperlunya saja. Pilih kondisi bahan jadi: **Kering** (stok dari selesai jemur) **Basah** (stok dari selesai giling, berat = asumsi kg per karung), atau **Sortir** (bahan selesai sortir yang langsung dijual; pilih nama hasil sortir dan isi **total berat dimuat (kg)**, tanpa jumlah karung). Pilih barang jadi, isi jumlah karung yang benar-benar naik ke truk, tekan "+ Tambah ke daftar". Ulangi untuk barang lain. Perkiraan berat dihitung dari timbangan selesai jemur. Bila ada karung yang tertinggal karena tidak muat, tulis di "Catatan barang tertinggal". Tekan "Kirim data pengiriman".
2. **Laptop → Penjualan & surat jalan → "Tarik data pengiriman dari HP".** Periksa, tekan "Setujui", lalu "Buat surat jalan".
3. **Buat surat jalan.** Pilih buyer (alamat dan harga/kg terisi otomatis), periksa barang, kondisi, karung, berat, dan harga/kg. Harga/kg per buyer dan barang jadi diatur di kartu "Harga jual per buyer" di halaman yang sama. Tekan "Simpan & lihat preview".
4. **Preview.** Bila benar, tekan "Setujui & kirim". Stok kering pindah ke "dalam perjalanan". Lalu "Unduh PDF" atau "Kirim ke WA". Di HP/laptop yang mendukung berbagi, PDF langsung terlampir ke WA. Bila tidak, PDF terunduh dan WA buyer terbuka, lampirkan PDF-nya.
5. **Buyer** menimbang ulang dan menulis tangan berat, karung, dan total harga di kolom "Recheck buyer", lalu mengirim fotonya lewat WA.
6. **Laptop → "Terima nota buyer".** Unggah foto itu. SI membaca tulisan tangan. Baris yang kuning berarti perlu diperiksa. Koreksi bila salah baca, lalu "Simpan penjualan". Berat dan harga dari buyer inilah yang menjadi nilai jual. Foto tersimpan.
7. **Rincian.** Catat setiap transfer buyer (masuk ke BRI, BCA, tunai, atau UNP), dan hubungkan pengeluaran ongkos truk / jasa muat agar laba per truk terlihat.

Selisih berat kirim vs buyer di bawah toleransi (Medan 2%, Tangerang 3%) masuk HPP biasa. Di atasnya dicatat sebagai beban selisih timbang.

## 12. Timbang sortir (HP kepala gudang → payroll sortir)

Sekali: tempel ulang `apps-script/Code.gs`, lalu Terapkan → Kelola deployment → ikon pensil → Versi baru → Terapkan. Di laptop tekan **Kirim ke HP gudang** (Giling & jemur) setelah data karyawan sortir lengkap, supaya nama pekerja sortir dan jenis hasil sortir terkirim ke HP.

1. **HP kepala gudang → "Timbang sortir".** Pilih tanggal dan nama pekerja sortir. Pilih jenis hasil sortir, isi berat (kg), lalu tekan **+ Tambah ke daftar**. Ulangi untuk jenis lain (jenis yang sama otomatis dijumlah). Tekan **Kirim timbangan sortir**. Satu laporan untuk satu pekerja per hari; boleh dikirim beberapa kali dalam sehari.
2. **Laptop → Tenaga kerja (payroll) → buka periode minggu itu → "Tarik timbangan sortir dari HP".** Kg per jenis untuk setiap pekerja sortir reguler dan impek terisi dari jumlah timbangan Senin–Sabtu. Bila hari kerja masih kosong, diisi jumlah hari ada timbangan. Lembur, lainnya, dan potongan tidak berubah.
3. Penarikan bisa diulang selama payroll masih draf; kg diganti dengan jumlah terbaru dari HP. Setelah payroll final, laporan di HP bertanda **sudah masuk payroll** dan tidak bisa dihapus lagi.

## 13. Hapus draf di laptop

Semua daftar yang berstatus **Draf** punya tombol **Hapus**: periode payroll, hitung fisik, surat jalan, dan laporan HP yang menunggu persetujuan (giling, jemur, pengiriman). Draf belum menyentuh jurnal atau stok, jadi aman dihapus. Surat jalan draf yang dibuat dari data pengiriman HP mengembalikan data pengiriman itu ke status disetujui. Laporan HP yang dihapus tidak ditarik ulang.
