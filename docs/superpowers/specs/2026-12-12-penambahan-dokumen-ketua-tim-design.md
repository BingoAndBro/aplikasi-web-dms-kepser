# Spec: Penambahan Dokumen oleh Ketua Tim dan Batalkan Dokumen

Tanggal: 2026-12-12. Status: menunggu tinjauan pemilik repo.

## 1. Latar dan Tujuan

Masukan F-1 dari demonstrasi 23 September 2026: "Penambahan dokumen tanpa alur persetujuan juga dapat dilakukan
Ketua Tim". Pemilik repo menegaskan maksudnya adalah **dokumen material** (bernominal).

Tujuan:

1. Ketua Tim dapat menambahkan dokumen material tanpa PPK/PPSPM. Dokumen langsung `COMPLETED` dan nominalnya langsung
   masuk realisasi, tanpa menunggu klasifikasi Kepala Sub Bagian Umum (Kasubag).
2. PPK, PPSPM, dan Kasubag dapat **mengembalikan** dokumen tersebut bila keliru. Tidak ada aksi menyetujui.
3. Pegawai dapat **membatalkan** dokumen material miliknya saat dokumen itu ada di tangannya untuk direvisi.

Di luar cakupan (spec terpisah): struktur folder Google Drive/ZIP dan tautan per berkas untuk Kasubag. Struktur
penyimpanan lokal tidak diubah.

## 2. Keputusan

| # | Keputusan | Alasan |
|---|---|---|
| K1 | Realisasi dihitung sejak dokumen ditambahkan | Sama dengan dokumen `COMPLETED` dari PPSPM; klasifikasi bisa baru dilakukan sebulan kemudian |
| K2 | Data disimpan di `dokumen.dokumen_transaksi` dengan penanda `jalur`, bukan di `arsip.manual_arsip` | Antrean klasifikasi, laporan, revisi, riwayat, dan tautan yang ada dapat dipakai ulang |
| K3 | Form berhenti di Komponen, seperti Penambahan Dokumen Kasubag: tanpa jenis, kategori, detail, dan checklist kelengkapan | Permintaan pemilik repo |
| K4 | Tidak ada tombol setuju dan tidak ada label "belum diperiksa" | Dokumen sudah selesai; label itu tidak akan pernah hilang |
| K5 | Dokumen hanya bisa dikembalikan sebelum diklasifikasikan | Sesudahnya dokumen adalah isi berkas |
| K6 | Dokumen yang dikembalikan tidak dihapus; kembali ke Ketua Tim beserta alasannya | Pengirim perlu tahu letak kesalahannya |
| K7 | Kirim ulang langsung `COMPLETED` | Tetap tanpa alur persetujuan |
| K8 | Pembatalan berlaku untuk **semua** dokumen material yang sampai kembali ke pembuatnya | Mengakomodasi salah pengajuan |
| K9 | Pembatalan menyimpan dokumen, lampiran, dan riwayat (status `DIBATALKAN`), bukan menghapus | Jejak dokumen bernominal tetap ada |

Pengaman terhadap pengisian asal-asalan: hanya kegiatan yang dipimpin, minimal 1 lampiran, nominal lebih dari 0,
keterangan wajib, label asal di setiap daftar, porsi nominalnya terlihat di total, dan tiga peran yang bisa mengembalikan.

## 3. Alur Status

| Dari | Aksi FSM | Jalur | Peran | Menjadi |
|---|---|---|---|---|
| `DRAFT` (tidak tersimpan) | `TAMBAH_KETUA_TIM` | `KETUA_TIM` | `PEGAWAI` yang ditugaskan sebagai Ketua Tim kegiatan itu | `COMPLETED` |
| `COMPLETED`, belum di berkas | `KEMBALIKAN_KETUA_TIM` | `KETUA_TIM` | `PPK`, `PPSPM`, `KEPALA_SUB_BAGIAN_UMUM` | `NEED_REVISION`, `revision_target='USER'` |
| `NEED_REVISION`, target `USER` | `RESUBMIT_KETUA_TIM` | `KETUA_TIM` | `PEGAWAI` pembuat | `COMPLETED` |
| `NEED_REVISION`, target `USER` | `BATALKAN` | semua | `PEGAWAI` pembuat | `DIBATALKAN` (final) |

- Semua transisi lewat `transition()` di `src/lib/fsm.ts`, yang menerima `jalur`. Tiga aksi `*_KETUA_TIM` ditolak untuk
  jalur `PENGAJUAN`, dan `RESUBMIT` ditolak untuk jalur `KETUA_TIM`. Dengan begitu, dokumen hasil persetujuan PPSPM tidak
  pernah bisa dikembalikan lewat aksi baru ini.
- `current_step` dan `step_urutan` bernilai `NULL` untuk keempat aksi.
- Transisi alur pengajuan yang ada tidak berubah.
- Dokumen non-material tidak berubah: tetap dapat dihapus permanen oleh pembuatnya.

## 4. Basis Data (migrasi `0025`, ditulis tangan, idempoten)

`dokumen.dokumen_transaksi`:

- Kolom baru `jalur text NOT NULL DEFAULT 'PENGAJUAN'`, CHECK `jalur IN ('PENGAJUAN', 'KETUA_TIM')`. Semua baris lama
  menjadi `PENGAJUAN`.
- CHECK: `jalur = 'KETUA_TIM'` mensyaratkan `is_non_material IS FALSE` dan `komponen_id IS NOT NULL`.
- Indeks `(jalur, status)`.

`app.laporan_tautan_drive_file`: nilai `keterangan_hapus` ditambah `DIKEMBALIKAN` (CHECK diganti).

Nama `jalur` dipakai karena `sumber` sudah bermakna `WORKFLOW`/`MANUAL` di laporan dan berkas. `DIBATALKAN` ditambahkan
ke `DOC_STATUS_VALUES`; kolom `status` tidak punya CHECK di basis data.

Isi baris jalur `KETUA_TIM`: `judul` dan `nama_dokumen` = nama dokumen, `keterangan_detail` = keterangan,
`tahun` = tahun dari `tanggal`, `is_ketua_tim = true`, `is_non_material = false`, jenis/kategori/detail `NULL`.

### Perbaikan wajib: tebakan non-material

Beberapa tempat menganggap dokumen tanpa jenis/kategori/detail sebagai non-material walaupun `is_non_material = false`.
Dokumen jalur `KETUA_TIM` akan salah dikenali dan tidak bisa direvisi. Aturannya dijadikan satu helper: non-material bila
`is_non_material === true`, atau bila nilainya `null`/`undefined` **dan** ketiga kolom kosong. Tempat yang diganti:

- `src/routes/api/dokumen.$id.ts` (PATCH)
- `src/routes/api/ppk/resubmit/$id.ts` (tiga tempat)
- `src/routes/pegawai/dokumen/$id/edit.tsx` dan `revisi.tsx`

## 5. Penambahan Dokumen (Ketua Tim)

**Menu** "Penambahan Dokumen" di grup PJ Kegiatan, `/pegawai/penambahan-dokumen`, masuk `KETUA_TIM_ONLY_NAV_IDS`.

**Langkah form:** Informasi Dokumen → Lampiran → Review.

| Isian | Aturan |
|---|---|
| Fungsi, Kegiatan | Hanya kegiatan yang dipimpin dan fungsinya |
| Komponen | Wajib, komponen aktif pada kegiatan itu |
| Nama dokumen | Wajib, maksimal 255 karakter |
| Tanggal dokumen | Wajib, `YYYY-MM-DD` |
| Nominal realisasi | Wajib, bilangan bulat lebih dari 0 |
| Keterangan | Wajib, minimal 10 karakter; petunjuk isian: alasan dokumen tidak melalui alur pengajuan |
| Lampiran | 1–5 file, kebijakan unggah yang berlaku (maksimal 5 MB per file) |

Cara pembayaran dan tahun anggaran **tidak ditanyakan**; itu diisi Kasubag saat klasifikasi.

**`POST /api/pegawai/penambahan-dokumen`**: same-origin → sesi → peran `PEGAWAI` → Zod → rantai fungsi/kegiatan/komponen →
penugasan Ketua Tim (403 bila bukan) → periksa file tertunda milik sendiri. Satu transaksi: periksa ulang penugasan, insert
dokumen, insert log `TAMBAH_KETUA_TIM`, pindahkan file. Kegagalan mengembalikan file ke area tertunda, seperti submit biasa.

Konfirmasi sebelum simpan menyebutkan bahwa nominal langsung masuk realisasi.

## 6. Pengembalian

**PPK dan PPSPM:** menu "Dokumen dari Ketua Tim" dengan dua tab:

- **Selesai**: dokumen jalur `KETUA_TIM` berstatus `COMPLETED`. Detail, pratinjau/unduh, dan tombol **Kembalikan**. Dokumen
  yang sudah diklasifikasikan tetap tampil dengan keterangan "Sudah diklasifikasikan" tanpa tombol.
- **Dikembalikan**: dokumen yang sedang direvisi Ketua Tim, beserta alasan, pengembali, dan waktunya.

**Kasubag:** di Pengklasifikasian Dokumen, dokumen ini berlabel "Ditambahkan Ketua Tim". Halaman detailnya menyediakan
**Klasifikasikan** dan **Kembalikan Dokumen**. Dokumen lain hanya punya Klasifikasikan.

**Rute** (satu layanan bersama, rute per peran supaya peran yang tercatat jelas):

- `POST /api/ppk/dokumen/$id/kembalikan-ketua-tim`
- `POST /api/ppspm/dokumen/$id/kembalikan-ketua-tim`
- `POST /api/kasubag/dokumen/$id/kembalikan-ketua-tim`
- `GET /api/ppk/dokumen-ketua-tim`, `GET /api/ppspm/dokumen-ketua-tim` (`?tab=selesai|dikembalikan`)

Body: `catatan` minimal 10 karakter. Satu transaksi:

1. Kunci baris dokumen (`SELECT … FOR UPDATE`).
2. Tolak 409 bila dokumen sudah ada di `arsip.berkas_arsip_item`.
3. Update bersyarat `status='COMPLETED' AND jalur='KETUA_TIM'`, isi `revision_notes`.
4. Insert log `PPK_KEMBALIKAN_KETUA_TIM`, `PPSPM_KEMBALIKAN_KETUA_TIM`, atau `KSBU_KEMBALIKAN_KETUA_TIM`.
5. `tandaiFileDihapusUntukSumber` dengan keterangan `DIKEMBALIKAN`; runner Drive dipicu setelah commit.

**Klasifikasi bersamaan:** `POST /api/kasubag/dokumen/$id/archive` sekarang memeriksa status di luar transaksi. Rute ini
diubah agar mengunci baris dokumen yang sama dan memeriksa ulang `COMPLETED` di dalam transaksi. Hanya satu aksi yang
berhasil; yang lain mendapat 409 dengan pesan konflik yang sudah ada.

**Tautan laporan:** tautan `LOGIN`/`PUBLIK` mengecek status terkini, jadi dokumen hilang selama direvisi dan tampil lagi
setelah `COMPLETED`. Untuk tautan `DRIVE`, salinan dihapus dan **tidak** diunggah ulang otomatis; pembuat membuat tautan baru.

## 7. Revisi dan Kirim Ulang (Ketua Tim)

- Dokumen muncul di menu **Revisi Dokumen** dengan label asal, alasan, nama dan peran pengembali, serta waktunya. Pengembali
  diambil dari log terakhir, bukan ditebak dari `revision_target`.
- Yang bisa diubah: nama, tanggal, komponen (pada kegiatan yang sama), nominal, keterangan, dan lampiran. Fungsi dan kegiatan
  terkunci; bila kegiatannya salah, batalkan lalu tambahkan dokumen baru. Alur pengajuan biasa tetap hanya bisa mengubah
  isian yang berlaku sekarang.
- `POST /api/dokumen/$id/submit` bercabang menurut `jalur`. Jalur `KETUA_TIM` memakai aturan isian bagian 5 (tanpa checklist)
  dan menulis log `RESUBMIT_KETUA_TIM`.
- Penugasan Ketua Tim tidak diperiksa ulang saat kirim ulang, konsisten dengan kebijakan D-12.

## 8. Batalkan Dokumen (semua pembuat dokumen material)

- Tombol **Batalkan Dokumen** di halaman revisi pegawai, hanya untuk `NEED_REVISION` dengan target `USER`. Saat dokumen di PPK
  atau PPSPM, termasuk saat PPSPM menolak dan dokumen kembali ke PPK, tombol tidak ada dan server menolak.
- Dialog meminta alasan minimal 10 karakter dan mengingatkan bahwa pembatalan bersifat final serta dokumen fisik yang sudah
  diserahkan perlu diambil kembali.
- **`POST /api/dokumen/$id/batalkan`**: same-origin → sesi → `PEGAWAI` → pembuat (403) → FSM. Update bersyarat pada status dan
  target lama, serta insert log `BATALKAN` dengan alasan, dalam satu transaksi.
- Setelah `DIBATALKAN`: dokumen keluar dari Revisi, daftar PPK/PPSPM, Monitoring Dokumen Tim, laporan, tautan, ekspor, dan total.
  Pembuat tetap melihatnya di Dokumen Diajukan (filter "Dibatalkan"), termasuk lampiran dan riwayat, tanpa aksi lanjutan.

## 9. Hak Baca

| Status | Pembuat | PPK / PPSPM | Kasubag | PJ Kinerja | Ketua Tim kegiatan |
|---|---|---|---|---|---|
| `COMPLETED` jalur `KETUA_TIM` | ya | ya | ya | ya | ya |
| `NEED_REVISION` jalur `KETUA_TIM` | ya | ya (tab Dikembalikan) | tidak | tidak | ya |
| `DIBATALKAN` (semua jalur) | ya | tidak | tidak | tidak | tidak |

Diterapkan di `document-file-access.ts`, `internal-file-access.ts`, `dokumen.$id.ts`, dan `dokumen.$id.log.ts`, serta rute detail
PPK/PPSPM. `ADMIN` tetap tidak bisa membaca dokumen.

## 10. Laporan dan Tampilan

- Nominal Realisasi, Laporan Kegiatan, Laporan Kinerja, dan Laporan Saya menampilkan label "Ditambahkan Ketua Tim". Nominal
  Realisasi dan Laporan Kegiatan menampilkan porsinya, misalnya "termasuk Rp8.000.000 ditambahkan Ketua Tim". Total tidak
  berubah cara hitungnya.
- Daftar yang berarti "pernah diproses" mengecualikan jalur `KETUA_TIM`: Dokumen Tervalidasi dan Tidak Valid (PPK), serta
  Dokumen Selesai (PPSPM). Angka dashboard PPK/PPSPM mengikuti daftar ini.
- Penunjuk langkah di halaman detail untuk jalur ini hanya Ditambahkan → Selesai, tanpa langkah PPK/PPSPM.
- Antrean Kasubag memakai waktu log `TAMBAH_KETUA_TIM`/`RESUBMIT_KETUA_TIM` terakhir sebagai tanggal selesai, karena tidak ada
  log `PPSPM_APPROVE`.
- Nama file unduhan, ZIP, dan Drive memakai nama dokumen, karena jenis permintaan kosong.
- Label aksi dan peran baru ditambahkan di `aksi-labels.ts`. Badge "Dibatalkan" bernada netral.

## 11. Penanganan Galat

| Kondisi | Jawaban |
|---|---|
| Tanpa sesi / peran salah / bukan pembuat / bukan Ketua Tim kegiatan itu | 401 / 403 |
| Isian tidak valid, komponen bukan milik kegiatan, lampiran kosong atau lebih dari 5 | 400 |
| Mengembalikan dokumen jalur `PENGAJUAN` | 400 |
| Sudah diklasifikasikan, atau status berubah oleh aksi lain | 409, dan tidak ada log yang tertulis |
| Drive gagal menghapus | Pengembalian tetap berhasil; job mengikuti jadwal coba ulang yang ada |

## 12. Pengujian

- **Unit FSM:** keempat aksi baru, penolakan per peran, jalur, dan target, serta regresi transisi lama.
- **Unit rute:** 401/403/400/409 tiap rute; Ketua Tim kegiatan lain ditolak; pembatalan ditolak saat dokumen di PPK/PPSPM.
- **Unit helper non-material:** `false` dengan ketiga kolom kosong bukan non-material.
- **Integrasi (PostgreSQL):** tambah → masuk total dan antrean klasifikasi; kembalikan → keluar dari total; kirim ulang → masuk
  lagi; pengembalian dan klasifikasi bersamaan hanya satu yang berhasil; job `HAPUS_FILE` lahir di transaksi pengembalian.
- **Hak baca:** tabel bagian 9, termasuk lampiran bertoken.
- **E2E:** Ketua Tim menambah → PPK mengembalikan → Ketua Tim memperbaiki dan mengirim ulang → Kasubag mengklasifikasikan;
  dan pegawai membatalkan dokumen yang ditolak PPK.

## 13. Dokumen yang Diperbarui

`AGENTS.md` (status, aksi, menu Ketua Tim, hak baca, pemicu hapus Drive, hapus F-1 dari saran),
`docs/skripsi/rancangan-erd.md`, dan `docs/peta-halaman-dan-komponen.md`.
