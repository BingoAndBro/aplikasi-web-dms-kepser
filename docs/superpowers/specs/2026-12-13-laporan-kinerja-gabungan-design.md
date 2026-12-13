# Spec B: Laporan Kinerja untuk PJ Kegiatan dan Kasubag

Tanggal: 2026-12-13. Status: menunggu tinjauan pemilik repo. Bergantung pada Spec A (`2026-12-13-arsip-drive-design.md`).

## 1. Tujuan

Laporan Kinerja sekarang hanya untuk PJ Kinerja. PJ Kegiatan memakai Laporan Kegiatan, yang hanya memuat kegiatan yang
dipimpinnya. Klien ingin semua PJ Kegiatan dan Kasubag bisa melihat Laporan Kinerja seluruh kegiatan. Setelah itu Laporan Kegiatan
menjadi isi yang sama dengan saringan lebih sempit, jadi keduanya digabung.

Di luar cakupan: Nominal Realisasi PPK/PPSPM, Monitoring Dokumen Tim, dan Laporan Saya (ketiganya tetap), serta tautan berkas
(spec C).

## 2. Keputusan

| # | Keputusan | Alasan |
|---|---|---|
| K1 | Laporan Kegiatan digabung ke Laporan Kinerja | Satu halaman, satu aturan data |
| K2 | Halaman baru ada di menu peran **Pegawai**, untuk PJ Kegiatan dan pemegang peran Kasubag | Permintaan pemilik repo. Setiap akun non-admin selalu punya peran Pegawai |
| K3 | Isinya semua kegiatan; PJ Kegiatan punya saringan "Kegiatan yang saya pimpin" | Permintaan klien |
| K4 | Bagikan Tautan dan Unduh ZIP di tiga tingkat: semua fungsi, satu fungsi, satu kegiatan | Satu tautan bisa memuat beberapa kegiatan |
| K5 | Yang bisa membuka laporan juga bisa membuka lampirannya | Lampiran yang sama sudah terlihat di arsip Drive |

## 3. Hak akses

Satu helper server, `bisaBukaLaporanKinerja(session)`, bernilai benar untuk: `PENANGGUNG_JAWAB_KINERJA`,
`KEPALA_SUB_BAGIAN_UMUM`, atau pengguna yang punya minimal satu baris di `master.ketua_tim_assignments`. ADMIN selalu ditolak.
Penugasan dibaca dari database pada setiap permintaan, sehingga haknya hilang begitu penugasan dicabut.

Dipakai di:

| Tempat | Perubahan |
|---|---|
| `GET /api/laporan/kinerja?scope=laporan_kinerja` | Dibuka untuk ketiganya. Scope Nominal Realisasi tidak berubah (PJ Kinerja, PPK, PPSPM) |
| `POST/GET /api/laporan/kinerja/export-zip` (baru) | ZIP Laporan Kinerja, pola tiket dan `mode=rencana` dari spec A |
| `createTautanForSession`, sumber `LAPORAN_KINERJA` | Sekarang hanya PJ Kinerja |
| `canSessionReadDocument` (`document-file-access.ts`) dan `canSessionReadDokumen` (`dokumen.$id.ts`) | PJ Kegiatan mana pun dan Kasubag boleh membaca dokumen `COMPLETED` dan `TERSIMPAN` |
| `requireLaporanManualArsipSession` (`manual-arsip.ts`) | PJ Kegiatan mana pun boleh membaca dokumen Kasubag |

Yang **tidak** berubah: dokumen yang masih diproses, dikembalikan, atau dibatalkan tetap mengikuti aturan lama; log dokumen
(`dokumen.$id.log.ts`) tidak diperluas; PATCH, DELETE, dan Pembersihan Dokumen tetap terbatas pada kegiatan yang dipimpin.

## 4. Halaman

- Rute `/pegawai/laporan/kinerja` memakai komponen yang sama dengan PJ Kinerja (`MonitoringRealisasiView`,
  `scope="laporan_kinerja"`). Rute PJ Kinerja tetap.
- Menu Pegawai: "Laporan Kegiatan" diganti "Laporan Kinerja". Tampil untuk PJ Kegiatan dan pemegang peran Kasubag. Untuk Kasubag yang
  bukan PJ Kegiatan, grup PJ Kegiatan hanya memuat menu ini dan judul grupnya menjadi "Laporan".
- `/pegawai/laporan/kegiatan` mengalihkan ke halaman baru dengan saringan "Kegiatan yang saya pimpin" aktif, supaya penanda halaman
  lama tetap membuka isi yang sama. Tautan cepat di Beranda dan teks Bantuan ikut disesuaikan.
- Pengguna tanpa hak yang membuka alamatnya langsung melihat halaman "Akses ditolak" yang sudah ada.

Tambahan di Laporan Kinerja (berlaku juga untuk PJ Kinerja, kecuali baris pertama):

| Tambahan | Tempat |
|---|---|
| **Semua kegiatan / Kegiatan yang saya pimpin** | Di bawah pilihan periode, hanya bila pengguna PJ Kegiatan. Bawaan: Semua kegiatan. Tersimpan di URL |
| Filter Lanjutan: komponen, jenis, kategori, detail, rentang tanggal | Daftar dokumen satu kegiatan, dipindah dari Laporan Kegiatan |
| **Bagikan Tautan**, **Riwayat Tautan**, dan **Unduh ZIP** | Tiga tingkat |

- Saringan kegiatan yang dipimpin dikerjakan di server (`kegiatan=saya`), supaya batas 2.000 baris tidak memotongnya.
- Isi tautan dan ZIP = semua dokumen yang **sedang tampil** di tingkat itu setelah pencarian dan filter. Judul bawaan menyebut tingkatnya,
  misalnya "Laporan Kinerja Fungsi Sosial - TW1 2026".
- Bila data terpotong di 2.000 baris, peringatan yang sudah ada juga tampil di dialog tautan dan ZIP: "Hanya dokumen yang tampil
  yang dimasukkan. Persempit periode agar lengkap."
- Batas mengikuti spec A: link DMS 500 dokumen, tautan Drive sebanyak yang tampil, ZIP dibagi otomatis.
- Baris API ditambah `jenis_permintaan_id`, `kategori_permintaan_id`, `detail_permintaan_id`, dan nama paling rinci
  (`namaLeafDokumen`) untuk filter dan pencarian.

Komponen `MonitoringRealisasiView.tsx` sudah 2.001 baris. Filter lanjutan, aksi berbagi/ZIP, dan daftar dokumen dibuat sebagai
komponen terpisah di `src/components/kinerja/`; bagian lain tidak dirombak.

## 5. Yang dihapus

- `src/routes/pegawai/laporan/kegiatan.tsx` (diganti pengalihan).
- Cabang `final` di `GET /api/laporan/kegiatan` dan ekspor ZIP-nya, setelah dipastikan hanya halaman lama yang memakainya. Cabang
  `monitoring` tetap.
- Pembuatan tautan baru dengan sumber `LAPORAN_KEGIATAN`. Nilainya tetap sah di database, tautan lamanya tetap hidup, dan Riwayat di
  Laporan Kinerja menampilkan sumber `LAPORAN_KINERJA` dan `LAPORAN_KEGIATAN`.

Tidak ada migrasi database.

## 6. Pengujian

- **Hak (unit/rute):** matriks PJ Kinerja, PJ Kegiatan, Kasubag, pegawai biasa, PPK, PPSPM, ADMIN, dan tanpa login, untuk laporan,
  ZIP, tautan, detail dokumen, lampiran, dan dokumen Kasubag. Termasuk: PJ Kegiatan tidak bisa membaca dokumen `NEED_REVISION` dari
  kegiatan lain, dan haknya hilang setelah penugasan dicabut.
- **Data:** saringan "saya pimpin" sama dengan isi Laporan Kegiatan lama; total nominal sama dengan Laporan Kinerja PJ Kinerja;
  dokumen dimusnahkan tetap tampil tanpa nominal.
- **Layar:** tombol di tiga tingkat mengirim dokumen yang tampil; menu tidak muncul untuk pegawai biasa; alamat lama dialihkan.
- **E2E terisolasi:** PJ Kegiatan membuka laporan, menyaring, dan mengunduh ZIP.

## 7. Pembagian pekerjaan

| # | Bagian | Hasil yang bisa dilihat |
|---|---|---|
| B1 | Helper hak akses, rute laporan, hak baca lampiran, dan tesnya | API terbuka untuk PJ Kegiatan dan Kasubag |
| B2 | Halaman, menu, saringan kegiatan, dan Filter Lanjutan | Laporan Kinerja di menu Pegawai |
| B3 | Tautan dan ZIP di tiga tingkat | Tombol berfungsi di semua tingkat |
| B4 | Pengalihan, penghapusan Laporan Kegiatan, E2E, `AGENTS.md`, Bantuan | Laporan Kegiatan tidak ada lagi |

`AGENTS.md` yang berubah: §2 (hak baca PJ Kegiatan dan Kasubag, daftar menu), §3 (sumber tautan), dan §6.
