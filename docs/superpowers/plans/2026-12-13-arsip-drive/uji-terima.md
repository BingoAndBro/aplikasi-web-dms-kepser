# Uji Terima: Arsip Kantor di Google Drive dan Tautan Berkas (Spec A dan C)

Bagian 1 menguji enam hal yang **belum terbukti**, karena selama pengembangan Google Drive-nya tiruan. Bagian 2 adalah urutan pemasangan
di server kantor. Kerjakan bagian 1 lebih dulu.

## 1. Uji dengan akun percobaan

**Yang disiapkan**

| Sebutan | Apa | Untuk |
|---|---|---|
| Akun K | Akun Google kosong, **bukan** akun kantor 1 TB | Pemilik arsip |
| Akun P | Akun Google lain | Pegawai |
| Akun L | Akun Google ketiga | Email di luar pegawai |
| Email X | Alamat email yang bukan akun Google | Uji penolakan |

Pakai basis data uji berisi **data contoh**, jangan data kantor: begitu akun K terhubung, semua dokumen yang sudah selesai langsung
terunggah ke sana. Siapkan paling sedikit 3 dokumen selesai dan 2 pengguna pegawai.

Buka akun P dan L di jendela penyamaran yang terpisah supaya tidak tertukar dengan akun K.

Pasang juga **akun robot** (`docs/panduan-instalasi-server-satker.md` bagian 11 langkah 4). Robot dan akun K tidak boleh dipakai bersama
pemasangan kantor: buat robot yang berbeda untuk kantor.

> **Sudah terbukti 14 Des 2026 dengan akun asli:** akun robot bisa memberi dan mencabut akses pada folder berisi 300 dokumen, perubahannya
> merata ke file terdalam dalam 17–24 detik, dan ia tidak bisa melihat folder yang tidak dibagikan kepadanya.

### 1.1 Menghubungkan dan arsip terisi (hal 6, `pnpm dev`)

1. Masuk sebagai ADMIN → **Pengaturan Aplikasi** → **Google Drive** → **Hubungkan**, lalu ikuti langkahnya dengan akun K.
2. Tunggu beberapa menit. Kartu "Arsip dokumen" menampilkan jumlah terunggah.
3. Buka Google Drive akun K.

**Benar bila:** ada folder `DMS Kepser/Arsip/...` berisi dokumennya, dan kartunya menyebut pemeriksaan terakhir tanpa peringatan akun robot.

4. Matikan server, ganti nama satu folder dokumen di Drive, lalu nyalakan server lagi sesudah pukul 15.00 pada hari berikutnya.

**Benar bila:** namanya kembali sendiri tanpa ada yang menekan tombol. Ini membuktikan plugin server berjalan.

### 1.2 Email yang bukan akun Google (hal 1)

1. Masuk sebagai pegawai pertama → **Profil** → **Arsip Kantor di Google Drive** → isi Email X → **Simpan**.
2. Tunggu sekitar satu menit, lalu buka Beranda.

**Benar bila:** kartunya berbunyi "Email … tidak bisa dipakai" dengan tombol **Ganti email**.
**Catat** baris log server `[google-drive/izin] email ditolak Google` atau `job gagal`: isian `kode` adalah kode asli dari Google (tanpa email).

### 1.3 Siapa bisa membuka apa (hal 2)

1. Ganti email pegawai itu menjadi akun P. Tunggu kartunya menjadi **Buka Arsip Kantor**, lalu tekan di jendela akun P.
   **Benar bila:** folder, file, dan unduhannya bisa dibuka, dan tidak ada tombol ubah atau hapus.
2. Masih sebagai pegawai itu → **Laporan Saya** → **Bagikan Tautan** → **Google Drive** → tambahkan email akun L → **Buat Tautan**.
3. Setelah siap, salin link folder dan satu link dokumen. Buka keduanya di jendela akun L.
   **Benar bila:** folder tautan terbuka, shortcut di dalamnya terbuka, dan filenya bisa diunduh.
4. Di jendela akun L, coba buka link `DMS Kepser` (salin dari akun K).
   **Benar bila:** Google meminta akses. Akun L hanya boleh membuka dokumen di tautannya.
5. Cabut tautannya di **Riwayat Tautan**, tunggu "terhapus dari Drive", lalu ulangi langkah 3.
   **Benar bila:** semuanya tidak bisa dibuka lagi, dan folder arsip di akun K tetap utuh.

### 1.4 Izin warisan (hal 5)

1. Sesudah langkah 1.3, tekan **Periksa sekarang** di Pengaturan ADMIN, lalu tunggu selesai. Lakukan dua kali.

**Benar bila:** pemeriksaan kedua melaporkan 0 yang diperbaiki, dan akun P tetap bisa membuka arsip.
**Bila angkanya selalu sama dengan jumlah folder:** ID izin warisan ternyata berbeda di folder anak. Akses tetap benar, hanya ada pekerjaan berlebih.

### 1.5 Pulih setelah diutak-atik (hal 4)

1. Catat link satu dokumen. Di Drive akun K: buang folder dokumen itu ke Sampah, ganti nama folder lain, dan pindahkan satu lagi.
2. ADMIN → **Periksa sekarang**, tunggu selesai.

**Benar bila:** ketiganya kembali ke nama dan tempat semula, dan link yang dicatat tetap membuka dokumen yang sama.

### 1.6 Putus lalu sambung (hal 3)

1. ADMIN → **Putuskan**, lalu **Hubungkan** lagi dengan akun K.
2. Tunggu pemeriksaan selesai.

**Benar bila:** tidak ada folder atau file ganda di Drive, dan link lama tetap berlaku.

### 1.7 Hasil `pnpm build` (hal 6)

1. `pnpm build`, lalu `pnpm start`.
2. Selesaikan satu dokumen sampai PPSPM menyetujuinya.

**Benar bila:** dokumennya muncul di arsip tanpa membuka halaman lain, dan log server tidak memuat galat `[google-drive]`.

### 1.8 Tautan satu berkas (Spec C)

1. Masuk sebagai Kepala Sub Bagian Umum → **Berkas Terbuka** → buka satu berkas → **Bagikan Tautan** → **Google Drive** → tambahkan email
   akun L → **Buat Tautan**. Setelah siap, buka link foldernya di jendela akun L.
   **Benar bila:** foldernya bernama `Berkas … - TA …` dan berisi dokumen berkas itu.
2. Klasifikasikan satu dokumen lain ke berkas yang sama. Tunggu sekitar satu menit, lalu muat ulang folder di jendela akun L.
   **Benar bila:** dokumen barunya muncul di folder yang sama dan bisa dibuka, tanpa link baru.
3. Di dialog yang sama buat juga tautan **Tanpa login**, buka di jendela penyamaran, lalu tutup berkasnya dan muat ulang halamannya.
   **Benar bila:** tombol **Unduh Semua (ZIP)** baru muncul setelah berkas ditutup.
4. Usulkan lalu bersihkan file berkas itu (hanya di data contoh: filenya terhapus permanen).
   **Benar bila:** folder tautannya hilang dari Drive, link tanpa login masih menampilkan daftar dokumen tanpa file, dan **Riwayat Tautan**
   menyebut "Berakhir karena berkas dimusnahkan".

### 1.9 Sesudahnya

Putuskan akun K di DMS, hapus folder `DMS Kepser` di akun K, lalu hapus izin DMS di halaman keamanan akun Google tersebut.

## 2. Memasang di server kantor

A2 sampai A8, Laporan Kinerja gabungan (Spec B), dan tautan berkas (Spec C) dipasang **sekaligus**. Jangan melompati langkah 1 dan 2.
Perintah lengkapnya ada di `docs/panduan-instalasi-server-satker.md` langkah 13.

1. **Di versi lama**, cabut semua tautan Google Drive, lalu tunggu statusnya **terhapus** dan daftar "Perlu dihapus manual di Drive" kosong.
   Versi baru tidak mengenal salinan lama, dan migrasi `0027` menolak berjalan selama masih ada yang aktif.
2. Cadangkan basis data **dan** folder penyimpanan. Coba buka hasil cadangannya. Migrasi `0028` membuang tabel lama secara permanen.
3. Hentikan aplikasi, pasang versi baru, jalankan migrasi (`0027`, `0028`, lalu `0029`), bangun ulang, dan nyalakan.
4. Periksa login, pengajuan, dan laporan seperti biasa sebelum menghubungkan Drive. Tanpa akun Drive, aplikasi bekerja seperti sebelumnya.
5. Pasang akun robot, lalu hubungkan akun kantor 1 TB **sekali saja**. Jangan membagikan folder lain di akun itu ke robot. Dokumen lama terisi bertahap; ribuan dokumen bisa memakan waktu berjam-jam.
6. Minta setiap pegawai mengisi email Google di Profil, lalu menekan **Buka Arsip Kantor** dari Beranda.

Bila perlu kembali ke versi lama: pulihkan basis data dari cadangan langkah 2. Versi lama tidak berjalan di atas basis data yang sudah
melewati `0028`.
