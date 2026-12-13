# Rencana: Penambahan Dokumen oleh Ketua Tim dan Batalkan Dokumen

Spec: `docs/superpowers/specs/2026-12-12-penambahan-dokumen-ketua-tim-design.md`.
Branch: `fitur/penambahan-dokumen-ketua-tim`.

Cara kerja: satu bagian → tes dulu → implementasi → tinjau diff → berhenti. **Pemilik repo yang commit**; bagian berikutnya
dimulai setelah bagian sebelumnya di-commit, supaya perubahan tidak bercampur.

| # | Bagian | Bergantung pada | Status |
|---|---|---|---|
| 1 | Fondasi: migrasi `0025`, status/aksi/jalur, FSM, helper non-material | — | selesai (`90324b6`) |
| 2 | Hak baca `DIBATALKAN` dan jalur `KETUA_TIM` | 1 | selesai (`a46f04a`) |
| 3 | Batalkan Dokumen: rute, dialog, filter | 1, 2 | selesai (`3cf22ba`) |
| 4 | Penambahan Dokumen Ketua Tim: skema, layanan, rute, form, menu | 1 | selesai (`09b6d60`) |
| 5 | Kembalikan: layanan, tiga rute, penguncian klasifikasi, salinan Drive | 1, 4 | selesai (`4ece147`) |
| 6 | Revisi dan kirim ulang jalur `KETUA_TIM` | 4, 5 | selesai (`97b8194`) |
| 7 | Halaman PPK, PPSPM, Kasubag | 5 | selesai (`e19ceca`) |
| 8 | Laporan, nama file, E2E, dokumentasi | semua | selesai, menunggu commit |

## 1. Fondasi

- `src/lib/constants/document-status.ts`: status `DIBATALKAN`; `DOKUMEN_JALUR` (`PENGAJUAN`, `KETUA_TIM`); aksi
  `TAMBAH_KETUA_TIM`, `KEMBALIKAN_KETUA_TIM`, `RESUBMIT_KETUA_TIM`, `BATALKAN`.
- `src/lib/fsm.ts`: `transition(status, aksi, peran, revisionTarget?, jalur = 'PENGAJUAN')`. Aksi `*_KETUA_TIM` hanya jalur
  `KETUA_TIM`; `SUBMIT` dan `RESUBMIT` hanya jalur `PENGAJUAN`; `BATALKAN` hanya target `USER`.
- `src/lib/dokumen/non-material.ts`: `isDokumenNonMaterial()`, dipakai di semua tebakan lama.
- Migrasi `drizzle/0025_dokumen_jalur_ketua_tim.sql` + jurnal + skema Drizzle.
- Badge "Dibatalkan" dan label aksi di `aksi-labels.ts`; `DIKEMBALIKAN` di `daftar-isi.ts`.
- Tes: `tests/fsm.test.ts`, `tests/unit/dokumen/non-material.test.ts`, `tests/integration/dokumen-jalur-schema.test.ts`.

## 2. Hak baca

- `document-file-access.ts`, `internal-file-access.ts`, `dokumen.$id.ts`, `dokumen.$id.log.ts`, detail PPK/PPSPM.
- `DIBATALKAN` hanya pembuat; `NEED_REVISION` jalur `KETUA_TIM` juga PPSPM.
- Tes: matriks status × peran.

## 3. Batalkan Dokumen

- `POST /api/dokumen/$id/batalkan`, dialog di halaman revisi, filter dan badge di Dokumen Diajukan.
- Tes: 401/403/404/400/409, log, dan penolakan saat dokumen di PPK/PPSPM.

## 4. Penambahan Dokumen Ketua Tim

- Skema Zod, layanan transaksional, `POST /api/pegawai/penambahan-dokumen`, halaman 3 langkah, menu PJ Kegiatan.
- Tes: bukan Ketua Tim 403, komponen di luar kegiatan 400, pengembalian file saat gagal, baris dan log yang tertulis.

## 5. Kembalikan

- Layanan `kembalikan-ketua-tim` dengan `FOR UPDATE`, tiga rute peran, rute daftar PPK/PPSPM.
- `archive.ts` mengunci dan memeriksa ulang status di dalam transaksi.
- Tes integrasi: pengembalian dan klasifikasi bersamaan; job `HAPUS_FILE` di transaksi yang sama.

## 6. Revisi dan kirim ulang

- `POST /api/dokumen/$id/submit` bercabang menurut jalur: untuk `KETUA_TIM`, isian dan perubahan status disimpan dalam satu
  permintaan dan satu transaksi. PATCH menolak jalur ini (400), supaya isian tidak bisa berubah tanpa kirim ulang.
- Form revisi khusus (`RevisiKetuaTim`); asal pengembalian dibaca dari log.

## 7. Halaman PPK, PPSPM, Kasubag

- Menu "Dokumen dari Ketua Tim" (dua tab), label dan tombol Kembalikan di Pengklasifikasian, daftar lama mengecualikan jalur ini.

## 8. Laporan dan penutup

- Label dan porsi nominal di laporan, nama file, E2E, `AGENTS.md`, ERD, peta halaman, klasifikasi tes.
