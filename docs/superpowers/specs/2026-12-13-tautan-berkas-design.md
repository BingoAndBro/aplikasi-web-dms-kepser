# Spec C: Bagikan Tautan per Berkas (Kepala Sub Bagian Umum)

Tanggal: 2026-12-13. Status: menunggu tinjauan pemilik repo. Bergantung pada Spec A (`2026-12-13-arsip-drive-design.md`).

## 1. Tujuan

Kasubag bisa membagikan satu berkas, misalnya Berkas LS TA 2026, kepada pemeriksa. Pemeriksa perlu melihat isinya sejak berkas masih
terbuka sampai ditutup, tanpa meminta link baru setiap ada dokumen tambahan.

Di luar cakupan: susunan ZIP berkas (sudah di spec A), tautan untuk beberapa berkas sekaligus, dan masa berlaku tautan.

## 2. Keputusan

| # | Keputusan | Alasan |
|---|---|---|
| K1 | Bisa untuk berkas `OPEN` maupun `CLOSED` | Pemeriksa perlu melihat dari tengah sampai akhir |
| K2 | Isi tautan **mengikuti isi berkas**, bukan snapshot | Permintaan pemilik repo. Isi berkas hanya bertambah dan berhenti saat ditutup |
| K3 | Tiga jenis akses: DMS wajib login, DMS tanpa login, Google Drive | Permintaan pemilik repo |
| K4 | Satu tautan aktif per berkas untuk tiap jenis akses | Tidak ada folder Drive kembar; pemeriksa baru cukup ditambahkan emailnya |
| K5 | Tautan berkas milik **jabatan** Kasubag, bukan pembuatnya | Pengganti Kasubag tetap bisa mengelola |
| K6 | Tanpa batas jumlah dokumen; halaman DMS dibagi per 50 | Berkas setahun bisa lebih dari 500 dokumen |

## 3. Basis data (migrasi `0029_tautan_berkas`)

`app.laporan_tautan`:
- `sumber` ditambah `BERKAS`.
- Kolom `berkas_id uuid` dengan FK ke `arsip.berkas_arsip`, `ON DELETE restrict`.
- CHECK: `(sumber = 'BERKAS') = (berkas_id IS NOT NULL)`.
- Unik `(berkas_id, akses)` selama `revoked_at IS NULL`.
- Untuk sumber `BERKAS`, `dokumen_ids` dan `manual_arsip_ids` selalu kosong; isinya dibaca dari `arsip.berkas_arsip_item`.

`arsip.berkas_arsip_activity`: `event_type` ditambah `TAUTAN_BERKAS_DIBUAT` dan `TAUTAN_BERKAS_DICABUT`, supaya tampil di riwayat
berkas. Catatannya memuat jenis akses, bukan link atau email.

## 4. Perilaku

| Keadaan berkas | Link DMS | Google Drive |
|---|---|---|
| Terbuka, dokumen ditambah | Langsung muncul di daftar | Shortcut dan izin email luar ditambahkan otomatis |
| Ditutup | Isi tetap; Nomor SPM tampil | Isi tetap |
| Dimusnahkan | Daftar tampil, file menjawab 410 | Folder tautan dan file arsip dihapus; tautannya berakhir |

**Google Drive.** Folder kumpulannya `Berkas <cara pembayaran> - TA <tahun>`, berisi `Fungsi/Kegiatan/→ shortcut` tanpa folder
triwulan. Menambah dokumen ke berkas (klasifikasi dokumen Selesai atau Penambahan Dokumen Kasubag) menambah `laporan_tautan_item` dan
mengantrekan `SINKRON_TAUTAN` di transaksi yang sama. `SINKRON_TAUTAN` dan pemeriksaan harian juga membandingkan item dengan isi berkas,
sehingga pemicu yang terlewat tetap terkejar.

**Pemusnahan.** Di transaksi pemusnahan, tautan `DRIVE` berkas itu dicabut (`revoked_by` = Kasubag yang memusnahkan) dan
`HAPUS_TAUTAN` diantrekan. Riwayat menampilkan "Berakhir karena berkas dimusnahkan". Tautan `LOGIN` dan `PUBLIK` tetap hidup supaya
daftar dokumennya masih terlihat.

**Dokumen di tautan DMS.** Pemeriksaan "dokumen termasuk tautan ini" (`tautan.dokumenIds.includes`) diganti satu helper,
`dokumenTermasukTautan(tautan, id)`, yang untuk sumber `BERKAS` membaca isi berkas saat itu. Helper dipakai di pratinjau, unduhan,
link per lampiran, dan ZIP.

## 5. Layar

**Rincian berkas** (`/kasubag/berkas/$id`, terbuka maupun tertutup): tombol **Bagikan Tautan** dan **Riwayat Tautan**.

- Dialognya sama dengan spec A, tanpa isian judul (judul otomatis `Berkas LS - TA 2026`).
- Jenis akses yang sudah punya tautan aktif menampilkan tautan itu dengan Salin, Kelola email (Drive), dan Cabut, bukan tombol Buat.
- Berkas terbuka memunculkan peringatan: "Berkas ini masih terbuka. Dokumen yang ditambahkan nanti otomatis ikut terlihat oleh semua
  orang yang memegang link ini."
- Tanpa login: peringatan tanpa login dari spec A ditambah peringatan di atas.
- Berkas dimusnahkan: tombol Bagikan Tautan nonaktif dengan alasannya.

**Halaman Link DMS** (`/tautan/<token>`): judul, cara pembayaran, tahun anggaran, "Masih terbuka, 42 dokumen" atau "Ditutup, Nomor SPM
...", pencarian judul, dan daftar 50 per halaman. Pencarian dan halaman dikerjakan server. **Unduh semua** hanya ada bila berkas sudah
ditutup, dengan pembagian ZIP dari spec A. Tautan laporan yang lama tampil seperti sekarang.

**ADMIN → Tautan Dibagikan:** tautan berkas ikut tampil dengan sumber "Berkas"; jumlah dokumennya jumlah saat ini.

## 6. Rute dan hak

| Rute | Fungsi |
|---|---|
| `GET /api/kasubag/berkas/$id/tautan` | Tautan aktif dan riwayat berkas itu |
| `POST /api/kasubag/berkas/$id/tautan` | Buat: `akses`, `email_luar`. 409 + tautan yang ada bila jenis itu sudah aktif; 410 bila dimusnahkan |
| Rute rincian, email, cabut, dan coba lagi dari spec A | Dipakai bersama |

- Semua rute `/api/kasubag/...` hanya untuk peran `KEPALA_SUB_BAGIAN_UMUM`.
- Hak mengelola dipusatkan di `bolehKelolaTautan(session, tautan)`: pembuatnya untuk tautan laporan; pemegang peran Kasubag untuk
  sumber `BERKAS`, **termasuk** yang dibuat Kasubag sebelumnya. Mantan Kasubag yang membuatnya tidak lagi bisa mengelola. Yang tidak
  berhak mendapat 404.
- `POST /api/laporan/tautan` menolak sumber `BERKAS` (400).
- Dua permintaan buat yang bersamaan: indeks unik memastikan satu yang berhasil; yang lain mendapat 409 beserta tautan yang sudah ada.

## 7. Pengujian

- **Integrasi:** migrasi, CHECK dan indeks unik; dokumen yang ditambah ke berkas terbuka langsung termasuk tautan; dokumen berkas lain
  ditolak; penambahan item dan job batal bersama transaksinya; pemusnahan mencabut tautan Drive saja.
- **Rute:** 401/403 selain Kasubag, Kasubag pengganti bisa mencabut, mantan Kasubag 404, 409 saat sudah ada, 410 saat dimusnahkan, dan
  tautan tanpa login tidak membocorkan dokumen di luar berkas.
- **FakeDrive:** dokumen bertambah → shortcut dan izin email bertambah; ditutup → tidak berubah; dimusnahkan → folder terhapus.
- **E2E terisolasi:** bagikan berkas terbuka → tambah dokumen → halaman tautan memuatnya → tutup berkas → Unduh semua muncul.

## 8. Pembagian pekerjaan

| # | Bagian | Hasil yang bisa dilihat |
|---|---|---|
| C1 | Migrasi `0029`, `dokumenTermasukTautan`, `bolehKelolaTautan`, rute Kasubag, akses `LOGIN`/`PUBLIK` | Link DMS berkas berfungsi lewat API |
| C2 | Dialog di rincian berkas dan halaman Link DMS berhalaman | Kasubag bisa membagikan Link DMS |
| C3 | Akses `DRIVE`: isi bertambah otomatis, email luar, dan pemusnahan | Link Drive berkas berfungsi |
| C4 | E2E, `AGENTS.md`, `rancangan-erd.md`, Bantuan, panduan uji terima | Siap dipasang |

`AGENTS.md` yang berubah: §3 (sumber `BERKAS` mengikuti isi berkas, milik jabatan) dan §5 (batas tautan).
