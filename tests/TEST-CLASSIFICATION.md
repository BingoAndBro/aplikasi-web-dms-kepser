# Klasifikasi File Test (`pnpm test`)

`pnpm test` menjalankan Vitest dengan config `vitest.config.ts` (`include: ['tests/**/*.test.ts']`, `environment: 'node'`). Pola tersebut mencakup **168 file** unit (di luar `tests/integration/`, per 14 Des 2026). Tabel di bawah mencatat 155 di
antaranya, termasuk semua file dari fitur Google Drive. 13 file lama berikut belum diklasifikasi (dibuat sebelum fitur
Google Drive): `dokumen/dokumen-patch-route`, `dokumen/karakteristik-label-source`, `dokumen/kelengkapan-match`,
`dokumen/legacy-draft-submit-removal-source`, `dokumen/master-data-read-requires-session`, `laporan/download-ticket`,
`laporan/filter-toolbar`, `laporan/kegiatan-route`, `laporan/status-laporan`, `laporan/tautan-shared`,
`laporan/tautan-wiring-source`, `users/create-user-route-username-case`, `utils/clipboard` (semua `tests/unit/.../*.test.ts`).

Catatan umum:
- Semua file adalah **White-box**: setiap test mengimpor modul `src/` secara langsung, mem-mock (`vi.mock`) dependency internal (auth/DB/storage), dan/atau membaca source code komponen React lewat `readFileSync` untuk mengecek isinya. Tidak ada yang murni memanggil sistem dari luar tanpa pengetahuan struktur internal.
- Tidak ada **Integration/System/Acceptance test** sungguhan di sini menurut definisi ISTQB — test yang menyentuh alur end-to-end lewat browser (Playwright, `tests/e2e/*.spec.ts`) **tidak** dijalankan oleh `pnpm test` (dijalankan terpisah lewat `npx playwright test`), sehingga tidak dimasukkan ke tabel ini.
- Beberapa file bertanda **"static source guard"**: bukan menjalankan behavior, melainkan `readFileSync` source component lalu `.toContain(...)` string tertentu — dipakai untuk menjaga konsistensi teks/struktur UI antar role, bukan test fungsional klasik.
- Beberapa file bertanda **"dependency di-mock"**: menguji orkestrasi satu route/handler dengan seluruh dependency eksternalnya (DB, auth, storage) diganti mock — tetap level unit/component (bukan integration nyata) karena tidak ada I/O sungguhan ke sistem lain.

---

## Root (`tests/fsm.test.ts`)

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/fsm.test.ts | Unit test | White-box | Menguji fungsi `transition()` FSM alur dokumen: transisi status valid/invalid, validasi aktor, dan bentuk error, langsung dari `src/lib/fsm`. |

## admin

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/admin/google-drive-settings-source.test.ts | Unit test (static source guard) | White-box | Menjaga bagian "Google Drive" di Admin → Pengaturan (SPEC 10.3): `admin.settings.tsx` merender `GoogleDriveSettings` di luar dialog tema, delapan teks kunci, endpoint lewat `GOOGLE_DRIVE_API` (tanpa path ajaib), langkah 1 membuka tab baru `noopener`, mode HUBUNGKAN/GANTI/HUBUNGKAN_ULANG, putuskan dengan `konfirmasi: true` + jumlah tautan aktif, kartu tanpa konfigurasi hanya menyebut nama env, tidak memanggil logout/settings, dan tidak merender nama file/ID Drive/token. |
| tests/unit/admin/arsip-drive-card.test.ts | Component test (render statis) | Black-box | Menguji kartu "Arsip dokumen" ADMIN: angka, hasil pemeriksaan, Coba lagi hanya bila ada yang gagal, Buat ulang hanya saat rem pengaman aktif, dan tombol nonaktif bila akun perlu dihubungkan ulang. |

## arsiparis

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/arsiparis/berkas-activity-dev-reset.test.ts | Unit test | White-box | Menguji helper reset arsip development untuk log aktivitas berkas. |
| tests/unit/arsiparis/berkas-arsip-api.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji handler route API berkas arsip dengan auth/db di-mock. |
| tests/unit/arsiparis/tautan-berkas-ui.test.ts | Component test (render statis) | Black-box | Menguji layar tautan berkas: teks keadaan berkas, kapan Unduh Semua muncul, peringatan berkas terbuka, dan pemasangannya di rincian berkas. |
| tests/unit/arsiparis/berkas-arsip-attachment-names.test.ts | Unit test | White-box | Menguji resolver nama lampiran berkas arsip. |
| tests/unit/arsiparis/berkas-arsip-csv.test.ts | Unit test | White-box | Menguji helper pembuatan CSV untuk arsip folder-first. |
| tests/unit/arsiparis/berkas-arsip-file-access.test.ts | Unit test | White-box | Menguji helper akses file item berkas arsip. |
| tests/unit/arsiparis/berkas-arsip-file-access-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji route API akses file item berkas dengan dependency di-mock. |
| tests/unit/arsiparis/berkas-arsip-folder-pages.test.ts | Unit/Component test + static source guard (gabungan) | White-box | Menguji route API arsip folder-first (mocked) sekaligus memverifikasi format halaman via pembacaan source. |
| tests/unit/arsiparis/berkas-arsip-physical-destruction.test.ts | Unit test | White-box | Menguji helper penghancuran fisik file berkas folder-first, termasuk bookkeeping lampiran yang dibersihkan. |
| tests/unit/arsiparis/berkas-arsip-read-model.test.ts | Unit test | White-box | Menguji read model/transformasi data berkas arsip. |
| tests/unit/arsiparis/berkas-arsip-schema.test.ts | Unit test | White-box | Menguji schema/validasi dasar data berkas arsip. |
| tests/unit/arsiparis/berkas-arsip-service.test.ts | Unit test | White-box | Menguji fondasi service berkas arsip, termasuk `transitionBerkasArchiveStatus` transaksional: update bersyarat -> hook `onBerkasDimusnahkan` (hanya `approve_destruction`) -> activity dalam satu transaksi, rollback bila hook/activity gagal, tanpa hook bila update bersyarat gagal. |
| tests/unit/arsiparis/berkas-default-repository-transaction.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji repository berkas default: tutup berkas + riwayat BERKAS_DITUTUP dalam satu transaksi, dan get-or-create memakai ON CONFLICT DO NOTHING. |
| tests/unit/arsiparis/berkas-export-zip.test.ts | Unit/Component test + static source guard (gabungan) | White-box | Menguji ekspor ZIP berkas arsip (rencana, tiket, unduh): 401/403/404/409/410 di tiap langkah, pembagian > 500 dokumen, tiket sekali pakai, berkas yang dimusnahkan setelah tiket dibuat, serta tombol dan dialognya. |
| tests/unit/arsiparis/berkas-klasifikasi-eligibility.test.ts | Unit test | White-box | Menguji helper kelayakan klasifikasi berkas. |
| tests/unit/arsiparis/klasifikasi-create-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji route pembuatan klasifikasi dokumen dengan dependency di-mock. |
| tests/unit/arsiparis/klasifikasi-ui-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi struktur/teks UI halaman Master Klasifikasi Dokumen langsung dari source component. |
| tests/unit/arsiparis/klasifikasi-update-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji route update klasifikasi dokumen dengan dependency di-mock. |
| tests/unit/arsiparis/manual-arsip-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji helper retensi arsip manual dan route API dasar pengarsipan manual. |
| tests/unit/arsiparis/rp01-de-arsip-constants.test.ts | Unit test | White-box | Menguji konstanta dan tipe dasar modul RP-01 de-arsip. |
| tests/unit/arsiparis/workflow-archive-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji pemetaan klasifikasi alur kerja ke route pengarsipan berkas. |
| tests/unit/arsiparis/workflow-nama-arsip.test.ts | Unit test | White-box | Menguji fungsi penurunan nama arsip dari data alur kerja. |

## auth

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/auth/login-form-identifier.test.ts | Unit test (static source guard) | White-box | Memastikan form login tidak lagi memakai input `type="email"` dan menampilkan label "Username atau NIP". |
| tests/unit/auth/login-identifier-resolution.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji `loginWithLocalCredentials`: resolusi identifier via username atau NIP, akun nonaktif, dan kesamaan pesan error generik. |
| tests/unit/auth/login-rate-limit.test.ts | Unit test | White-box | Menguji helper pembatasan rate percobaan login. |
| tests/unit/auth/login-route-rate-limit.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji perilaku pembatasan rate pada route login dengan dependency di-mock. |
| tests/unit/auth/role-assignment.test.ts | Unit test | White-box | Menguji normalisasi penetapan role user oleh admin. |
| tests/unit/auth/role-resolution.test.ts | Unit test | White-box | Menguji resolusi role dari sesi auth lokal. |
| tests/unit/auth/roles-navigation.test.ts | Unit test | White-box | Menguji fondasi navigasi/akses untuk role Penanggung Jawab Kinerja. |
| tests/unit/auth/same-origin-route-protection.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji proteksi same-origin pada route mutasi auth/akun. |
| tests/unit/auth/session-cookies.test.ts | Unit test | White-box | Menguji helper pembuatan/parsing cookie sesi. |
| tests/unit/auth/session-token.test.ts | Unit test | White-box | Menguji utilitas token sesi. |

## components

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/components/attachment-viewer-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi wiring UX file-terhapus pada komponen AttachmentViewer via source guard. |
| tests/unit/components/confirm-dialog-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi struktur ConfirmDialog terpadu, provider `useConfirm`, dan dukungan reduced-motion via source guard. |
| tests/unit/components/ui-foundation.test.ts | Unit test | White-box | Menguji pemetaan fondasi UI bersama (Phase 15E). |

## hooks

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/hooks/use-discard-pending-uploads-on-leave.test.ts | Unit test (jsdom) | White-box | Menguji hook yang menghapus file pending sesi saat form di-unmount (navigasi di aplikasi) atau tab ditutup (pagehide). |

## dashboard

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/dashboard/role-dashboard-visual-parity-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi paritas visual dashboard antar role langsung dari source komponen. |
| tests/unit/dashboard/kartu-arsip-drive.test.ts | Component test (render statis) | Black-box | Menguji lima keadaan kartu "Arsip Kantor di Google Drive", versi Kasubag, cek buka, serta pemasangannya di lima beranda. |

## db

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/db/dokumen-jalur-migration-source.test.ts | Unit test | White-box | Menguji migrasi 0025: terdaftar di journal, idempoten, dan CHECK sama dengan skema Drizzle serta konstanta. |
| tests/unit/db/seed-users.test.ts | Unit test | White-box | Menguji fungsi seeding user development. |
| tests/unit/db/username-migration-source.test.ts | Unit test (static source guard) | White-box | Memastikan migrasi `0017_username_login_identity.sql` terdaftar di journal dan CHECK constraint username-nya identik dengan `isValidUsername()`. |
| tests/unit/db/google-drive-migration-source.test.ts | Unit test (static source guard) | White-box | Memastikan migrasi `0024_google_drive_tautan.sql` terdaftar di journal, idempoten, memakai nama constraint/index yang sama dengan skema Drizzle, dan setiap CHECK nilai (akses, status Drive, jenis dan galat antrean, audit; yang diperluas dibaca dari `0027`) identik dengan konstanta; Zod tautan menerima `DRIVE` (sejak section 08) dan tetap menolak nilai akses lain. |

## dokumen

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/dokumen/ajukan-dokumen-parity-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi kelengkapan tahapan & teks form Ajukan Dokumen via source guard. |
| tests/unit/dokumen/ajukan-pending-cleanup-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi Ajukan Dokumen, AttachmentEditor (Edit Non-Material, Revisi Pegawai, Revisi PPK) dan Penambahan Arsip KSBU memakai pola pending yang sama dan menghapus file pending yang dibuang. |
| tests/unit/dokumen/cross-role-detail-parity-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi paritas visual halaman detail dokumen lintas role via source guard. |
| tests/unit/dokumen/cross-role-list-parity-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi paritas visual daftar dokumen lintas role via source guard. |
| tests/unit/dokumen/dokumen-delete-audit-log.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji audit trail hard-delete dokumen pada route DELETE dengan dependency di-mock. |
| tests/unit/dokumen/dokumen-get-ketua-tim-access.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji akses baca role PJ Kegiatan ke dokumen non-material pada route GET. |
| tests/unit/dokumen/dokumen-transition-guards-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji guard transisi dokumen: update bersyarat atomik (409), catatan PPSPM pada KEMBALIKAN, validasi ulang RESUBMIT/RESUBMIT_PPK, Zod resubmit PPK, dan rollback file lampiran PPK. |
| tests/unit/dokumen/local-submit-drizzle-adapter.test.ts | Unit test | White-box | Menguji fondasi adapter Drizzle untuk submit dokumen lokal. |
| tests/unit/dokumen/local-submit-repository.test.ts | Unit test | White-box | Menguji fondasi repository submit dokumen lokal. |
| tests/unit/dokumen/local-submit-write-bridge.test.ts | Unit test | White-box | Menguji fondasi helper write-bridge submit dokumen lokal. |
| tests/unit/dokumen/aksi-labels.test.ts | Unit test | White-box | Menguji label dan peran pelaku untuk aksi dokumen PJ Kegiatan dan pembatalan di log aktivitas. |
| tests/unit/dokumen/batalkan-route.test.ts | Unit test | White-box | Menguji rute batalkan dokumen: 401/403/404/400/409, validasi alasan, update bersyarat, dan log. |
| tests/unit/dokumen/nama-file-ketua-tim.test.ts | Unit test | White-box | Menguji nama file dokumen PJ Kegiatan memakai nama dokumen, sama di unduhan, ZIP, dan berkas arsip, serta nama file dokumen pengajuan dan non-material yang tidak berubah. |
| tests/unit/dokumen/penambahan-ketua-tim-route.test.ts | Unit test | White-box | Menguji rute penambahan dokumen PJ Kegiatan: 401/403 tiap peran, beda origin, validasi isian dan batas lampiran, pemetaan galat layanan, serta menunya. |
| tests/unit/dokumen/kembalikan-ketua-tim-route.test.ts | Unit test | White-box | Menguji tiga rute pengembalian dan dua rute daftar dokumen PJ Kegiatan: 401/403 tiap peran, beda origin, validasi catatan, dan konflik 409. |
| tests/unit/dokumen/kirim-ulang-ketua-tim-route.test.ts | Unit test | White-box | Menguji kirim ulang dokumen PJ Kegiatan: 401/403 tiap peran dan bukan pembuat, beda origin, validasi isian, kegiatan yang terkunci, konflik 409, dan label pengembali. |
| tests/unit/dokumen/hak-baca.test.ts | Unit test | White-box | Menguji matriks status × target revisi × jalur untuk hak baca PPK, PPSPM, dan PJ Kegiatan kegiatan. |
| tests/unit/dokumen/non-material.test.ts | Unit test | White-box | Menguji `isDokumenNonMaterial()`: nilai kolom diutamakan, rantai permintaan kosong hanya untuk baris lama yang NULL. |
| tests/unit/dokumen/pembersihan-aging.test.ts | Unit test | White-box | Menguji perhitungan usia (aging) dokumen untuk proses pembersihan. |
| tests/unit/dokumen/pembersihan-plan.test.ts | Unit test | White-box | Menguji pembentukan rencana pembersihan dokumen. |
| tests/unit/dokumen/pembersihan-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji route eksekusi pembersihan dokumen dengan dependency di-mock. |
| tests/unit/dokumen/pembersihan-transaksi.test.ts | Unit test (transaksi palsu) | White-box | Menguji `applyCleanupInTransaction`: update + audit per dokumen, dan tanpa entri tidak menyentuh basis data. |
| tests/unit/dokumen/penambahan-dokumen-upload-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi wiring upload pada form Penambahan Dokumen via source guard. |
| tests/unit/dokumen/ppk-detail-and-log-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji paritas UUID pada route detail & log dokumen untuk role PPK. |
| tests/unit/dokumen/ppk-resubmit-parity-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi paritas visual alur resubmit PPK via source guard. |
| tests/unit/dokumen/resubmit-validation.test.ts | Unit test | White-box | Menguji aturan validasi ulang resubmit (nominal > 0, kelengkapan exact-match enam kolom) yang sama dengan submit. |
| tests/unit/dokumen/revisi-dokumen-parity-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi paritas visual form Revisi Dokumen via source guard. |
| tests/unit/dokumen/submit-disk-preflight-checker.test.ts | Unit test | White-box | Menguji pemeriksaan preflight kapasitas disk sebelum submit dokumen. |
| tests/unit/dokumen/submit-file-preflight.test.ts | Unit test | White-box | Menguji helper preflight validasi file sebelum submit dokumen. |
| tests/unit/dokumen/submit-file-move-transaction.test.ts | Integration test (filesystem nyata, DB in-memory) | White-box | Menguji pemindahan file pending ke lokasi tetap di dalam transaksi submit: gagal pindah atau gagal commit tidak meninggalkan baris dan file kembali ke pending. |
| tests/unit/dokumen/submit-route-parity.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji orkestrasi route submit dokumen lokal dengan seluruh dependency (auth, adapter DB, storage) di-mock. |

## export

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/export/bagian-zip.test.ts | Unit test | White-box | Menguji pembagian ZIP: 500/501 dokumen, tepat 2 GB, per triwulan, per fungsi, bernomor, dan satu dokumen raksasa. |
| tests/unit/export/berkas-zip-entries.test.ts | Unit test (dependency di-mock) | White-box | Menguji isi ZIP berkas arsip: dokumen di luar berkas tidak pernah dimuat. |
| tests/unit/export/unduh-zip.test.ts | Unit test (dependency di-mock) | White-box | Menguji alur rencana, tiket, dan unduh yang dipakai semua ekspor ZIP: nama dan nomor bagian, 2.000 dokumen tanpa hilang/dobel, tiket per pemilik, 413, dan isi permintaan dari klien. |
| tests/unit/export/document-zip.test.ts | Unit test | White-box | Menguji susunan folder dan `DAFTAR_ISI.txt` (nama lengkap, alasan dilewati, satu baris per nama, tanpa path), header nama unduhan, batas 500 dokumen / 2 GB / 250 MB per file, path traversal, dan streaming ZIP di direktori temp. |
| tests/unit/export/laporan-zip-entries.test.ts | Unit test (dependency di-mock) | White-box | Menguji entri ZIP dokumen alur dan dokumen tambahan: kunci lampiran sesuai index asli, fungsi/kegiatan/asal/nama, konteks dimuat sekali, dan alasan dokumen tanpa file. |

## Lainnya (root `tests/unit/`)

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/kelengkapan-duplicate-validation.test.ts | Unit test | White-box | Menguji validasi duplikasi item kelengkapan dokumen. |

## laporan

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/laporan/export-zip.test.ts | Unit/Component test + static source guard (gabungan) | White-box | Menguji route ekspor ZIP laporan (mocked): hak akses, rencana yang membagi > 500 dokumen, tiket yang tetap menolaknya, dan keberadaan tombol/dialog ekspor via source guard. |
| tests/unit/laporan/hierarchical-filter-select-mount.test.ts | Unit test (static source guard) | White-box | Memverifikasi Select bertingkat pada HierarchicalFilter tetap "mounted" via source guard (RP-04). |
| tests/unit/laporan/filter-dokumen-kinerja.test.ts | Unit test | White-box | Menguji saringan daftar dokumen Laporan Kinerja: pencarian, filter lanjutan, urutan, dan pilihan komponen. |
| tests/unit/laporan/hak-laporan-kinerja.test.ts | Unit/Component test (DB tiruan in-memory) | Black-box | Matriks tujuh peran dan tanpa login terhadap handler asli: laporan, detail, lampiran, dokumen Kepala Sub Bagian Umum, ZIP, dan tautan. |
| tests/unit/laporan/kinerja-navigasi.test.ts | Unit test + static source guard (gabungan) | White-box | Menguji menu Laporan Kinerja per peran, `kegiatan=saya` di setiap perpindahan tingkat, dan halaman `/pegawai/laporan/kinerja`. |
| tests/unit/laporan/lingkup-kinerja.test.ts | Unit test | White-box | Menguji judul, keterangan, dan daftar ID dokumen dari tingkat Laporan Kinerja yang sedang tampil. |
| tests/unit/laporan/kinerja-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji route API Laporan Kinerja dengan dependency di-mock. |
| tests/unit/laporan/kinerja-visual-parity-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi paritas visual halaman Laporan Kinerja via source guard. |
| tests/unit/laporan/manual-arsip-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji route read-only detail & lampiran dokumen manual KSBU untuk Laporan Kinerja/Monitoring Nominal (matriks peran, id tidak valid, dokumen dimusnahkan). |
| tests/unit/laporan/monitoring-rows.test.ts | Unit test | White-box | Menguji pembangunan baris data monitoring (komponen/kegiatan/fungsi) dan total nominal. |
| tests/unit/laporan/porsi-ketua-tim.test.ts | Unit test + static source guard (gabungan) | White-box | Menguji porsi nominal dokumen PJ Kegiatan dan keterangannya, serta label "Ditambahkan PJ Kegiatan" di empat halaman laporan. |
| tests/unit/laporan/tautan-route.test.ts | Unit/Component test (dependency di-mock) | Black-box | Menguji rute `POST/GET /api/laporan/tautan`, cabut, dan detail tautan: 403 beda origin, 401, 400 Zod, akses bawaan LOGIN, akses DRIVE ditolak 409 dengan `kode`, riwayat memuat ringkasan Drive hanya untuk baris DRIVE + memicu runner, 500 tanpa membocorkan galat/token. |
| tests/unit/laporan/tautan-service.test.ts | Unit test (repository di-mock) | White-box | Menguji layanan Tautan Laporan: penyaringan snapshot per sumber, batas 500, token, detail, file, ZIP (rencana, tiket, unduh, pengunjung anonim, tautan dicabut), tautan per lampiran, dan akses DRIVE (selalu 409 dengan alasannya, 413 sebelum Drive, `toTautanListItem` field Drive tanpa ID Drive/token, `drive_tertunda_akun`, pembuka DMS + `/lampiran` 404 identik). |
| tests/unit/laporan/tautan-drive-route.test.ts | Unit/Component test (dependency di-mock) | Black-box | Menguji `POST /api/laporan/tautan/$id/coba-lagi` (403 beda origin, 401, 404 id bukan uuid / bukan pembuat untuk semua peran, 409 bukan GAGAL, 200 + pemicu runner, 500 tanpa bocor) dan semua pembuka DMS (`/api/tautan/<token>`, preview/download dokumen & manual, export-zip, `/lampiran/...`) yang menjawab 404 identik untuk tautan DRIVE di setiap status, dengan/tanpa sesi. |
| tests/unit/laporan/tautan-drive-ui-source.test.ts | Unit test (static source guard) + render SSR `DriveRiwayatStatus` | White-box | Menjaga UI Google Drive di dialog Bagikan Tautan dan Riwayat Tautan (SPEC 10.1–10.2): tiga kartu akses `sm:grid-cols-3`, kartu Drive nonaktif (`aria-disabled`) dengan alasan dari `GOOGLE_DRIVE_API.STATUS`, peringatan `DRIVE_PERINGATAN_PUBLIK`, reset ke Terbatas, kode alasan 409, polling 3000/5000 ms yang dibersihkan, teks status MENGUNGGAH/SIAP/GAGAL/tertunda akun/MENGHAPUS/DIHAPUS, Coba lagi lewat `TAUTAN_API.cobaLagi`, konfirmasi cabut Drive, dan path DMS/hitungan dibuka tidak dirender untuk DRIVE. |
| tests/unit/laporan/tautan-drive-rincian-route.test.ts | Unit/Component test (dependency di-mock) | Black-box | Menguji rute rincian tautan Drive dan email luar: 401, 403 beda origin, 404 bukan pembuat, 400 Zod, kode galat email, dan runner yang hanya dipicu setelah berhasil. |
| tests/unit/laporan/tautan-admin-route.test.ts | Unit/Component test (dependency di-mock) | Black-box | Menguji `GET /api/admin/tautan` dan `POST .../$id/cabut`: 401, 403 untuk semua peran selain ADMIN, respons tanpa token/link/daftar dokumen, penanda tepat di 365/366 hari, 404, 409, dan 500 tanpa rincian. |
| tests/unit/laporan/periode.test.ts | Unit test | White-box | Menguji resolusi rentang periode (bulanan, triwulan, tahunan), label, pergeseran periode, dan normalisasi pencarian periode laporan. |

## pegawai

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/pegawai/pegawai-reports-visual-parity-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi paritas visual halaman laporan pegawai via source guard. |

## profile

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/profile/profile-avatar-source.test.ts | Unit test (static source guard) | White-box | Memverifikasi wiring UI avatar profil via source guard. |

## security

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/security/same-origin.test.ts | Unit test | White-box | Menguji guard same-origin untuk method HTTP unsafe (POST/PUT/DELETE). |

## storage

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/storage/admin-analyze-storage-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji route analisis storage admin dengan dependency di-mock. |
| tests/unit/storage/admin-cleanup-orphan-files-route.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji route pembersihan file orphan admin dengan dependency di-mock. |
| tests/unit/storage/document-file-access-export.test.ts | Unit test | White-box | Menguji resolver path logis lampiran dokumen untuk ekspor ZIP non-HTTP. |
| tests/unit/storage/document-upload-policy.test.ts | Unit test | White-box | Menguji kebijakan sentral validasi upload dokumen. |
| tests/unit/storage/file-access-token.test.ts | Unit test | White-box | Menguji helper pembuatan/verifikasi token akses file. |
| tests/unit/storage/internal-file-access.test.ts | Unit test | White-box | Menguji fondasi akses file internal. |
| tests/unit/storage/internal-file-access-url.test.ts | Unit test | White-box | Menguji pembangun URL akses file internal. |
| tests/unit/storage/local-attachment-replacement-cleanup.test.ts | Unit test | White-box | Menguji pembersihan lampiran lama saat penggantian file lokal. |
| tests/unit/storage/local-pending-move.test.ts | Unit test | White-box | Menguji fondasi helper pemindahan file dari pending ke formal. |
| tests/unit/storage/local-storage-diagnostics.test.ts | Unit test | White-box | Menguji diagnostik penyimpanan lokal. |
| tests/unit/storage/local-storage-paths.test.ts | Unit test | White-box | Menguji helper path storage lokal: validasi path logis, resolusi path fisik, nama file/segmen, dan kepemilikan/klasifikasi path. |
| tests/unit/storage/local-upload.test.ts | Unit test | White-box | Menguji fondasi helper upload file lokal. |
| tests/unit/storage/logical-file-deletion.test.ts | Unit test | White-box | Menguji penghapusan file logis secara aman. |
| tests/unit/storage/manual-arsip-upload.test.ts | Unit test | White-box | Menguji kesesuaian kebijakan upload untuk arsip manual. |
| tests/unit/storage/pending-upload-session.test.ts | Unit test | White-box | Menguji helper sesi upload pending. |
| tests/unit/storage/pending-upload-sweeper.test.ts | Integration test (filesystem nyata) | White-box | Menguji pembersihan otomatis file pending berumur > 24 jam: hanya file pending tak dirujuk yang dihapus, file resmi/avatar/arsip manual/rujukan lama aman, throttle sekali per jam. |
| tests/unit/storage/pending-upload-cleanup-client.test.ts | Unit test | White-box | Menguji helper klien pembersihan file pending (batch 50, keepalive, penanganan kegagalan). |
| tests/unit/storage/pending-upload-client.test.ts | Unit test | White-box | Menguji helper klien unggah file ke area pending (sukses, ditolak server, gagal jaringan). |
| tests/unit/storage/profile-avatar.test.ts | Unit test | White-box | Menguji helper storage untuk avatar profil. |
| tests/unit/storage/raw-download-url-hardening.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji pengerasan keamanan URL unduhan mentah dengan dependency di-mock. |
| tests/unit/storage/raw-preview-internal-url-runtime.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji verifikasi runtime URL preview internal mentah dengan dependency di-mock. |
| tests/unit/storage/raw-preview-internal-url-wiring.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji wiring URL preview internal mentah dengan dependency di-mock. |
| tests/unit/storage/storage-client.test.ts | Unit test | White-box | Menguji penanganan error file-terhapus pada storage client. |
| tests/unit/storage/submit-move-plan.test.ts | Unit test | White-box | Menguji pembangun rencana pemindahan file saat submit dokumen. |
| tests/unit/storage/upload-route-local.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji implementasi route upload lokal dengan dependency di-mock. |

## styles

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/styles/color-budget.test.ts | Unit test (static source guard) | White-box | Membatasi/menghitung jumlah warna arbitrary/hardcoded pada source untuk menjaga konsolidasi Tema Global (Fase 0). |

## users

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/susunan/nama-arsip.test.ts | Unit test | White-box | Menguji aturan nama arsip: karakter terlarang, pemotongan, ekstensi, nama khusus Windows, nomor (2), periode, dan nama dokumen tanpa tahun. |
| tests/unit/susunan/susunan-zip.test.ts | Unit test | White-box | Menguji susunan folder ZIP, pengelompokan menurut ID, panjang path, dan nama berkas ZIP. |
| tests/unit/users/create-user-unique-violation.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji pemetaan error unique-violation Postgres (username, NIP) dan check-violation format username ke pesan 409/400 berbahasa Indonesia. |
| tests/unit/users/username-validation.test.ts | Unit test | White-box | Menguji `isValidUsername()`: panjang, karakter diizinkan, dan aturan wajib-mengandung-huruf yang menjaga namespace username tetap terpisah dari NIP. |

## utils

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/utils/client-id.test.ts | Unit test | White-box | Menguji fungsi pembuatan client ID unik. |
| tests/unit/utils/file.test.ts | Unit test | White-box | Menguji utilitas file: sanitasi nama file, ekstraksi ekstensi, ekstraksi nama file dari path, dan deteksi file pending. |
| tests/unit/utils/format.test.ts | Unit test | White-box | Menguji utilitas format tanggal/waktu dan pengurutan berdasarkan `created_at`. |

## google-drive

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/unit/google-drive/config.test.ts | Unit test | White-box | Menguji `readDriveConfig`: tiga env wajib, trim, kunci base64/base64url tepat 32 byte, fitur mati rapi tanpa melempar, serta konstanta OAuth/Drive. |
| tests/unit/google-drive/token-crypto.test.ts | Unit test | White-box | Menguji enkripsi refresh token AES-256-GCM `v1:<iv>:<tag>:<data>`: roundtrip, IV acak, ciphertext/tag/kunci salah, format tidak dikenal, dan pesan galat tanpa rahasia. |
| tests/unit/google-drive/shared.test.ts | Unit test + static source guard (gabungan) | White-box | Menguji `buildDriveFolderName` (zona Asia/Jakarta, sanitasi, batas 150 karakter), teks alasan/peringatan/pesan galat Drive, dan memastikan `shared.ts` tidak mengimpor modul server. |
| tests/unit/google-drive/drive-errors.test.ts | Unit test | White-box | Menguji `classifyDriveError`: pemetaan status/reason/`invalid_grant`/galat jaringan/`TokenCryptoError`/email ditolak ke kategori galat Drive dan pesan tanpa isi respons mentah. |
| tests/unit/google-drive/drive-sync-script-source.test.ts | Unit test (static source guard) | White-box | Menjaga kontrak `pnpm drive:sync`: skrip `package.json` memakai `dotenv -e .env`, menjalankan `runDriveRunnerOnce()` dan mencetak ringkasan angka saja, env tidak lengkap → "Google Drive belum dikonfigurasi" tanpa `exitCode`, galat sistem → `exitCode = 1` (pesan penyebab saja), `pool.end()` di `finally`, tidak mencetak token/email; serta blok tiga variabel Google Drive tanpa nilai di `.env.example`. |
| tests/unit/google-drive/drive-client.test.ts | Unit/Component test (dependency di-mock) + static source guard | White-box | Menguji `createGoogleDriveClient` dengan Drive API dan OAuth2Client di-mock (argumen setiap metode, `retry: false` + timeout, kueri `appProperties has`, penolakan nilai kueri berbahaya, pindah induk, shortcut, izin per email tanpa pemberitahuan, daftar lengkap berhalaman yang gagal seluruhnya bila satu halaman gagal) dan memastikan paket Google hanya diimpor `drive-client.ts`/`oauth.ts`. |
| tests/unit/google-drive/fake-drive.test.ts | Unit test | White-box | Menguji helper `FakeDrive` (Drive in-memory untuk tes): id berurutan, isi stream, hapus berantai, `failNext` termasuk mode respons hilang, `failWhen`, izin warisan, Sampah, shortcut, dan `listAll`. Batas izin folder berisi banyak dan akun robot diuji lewat `robot.test.ts`. |
| tests/unit/google-drive/jobs.test.ts | Unit test | White-box | Menguji fungsi murni antrean Drive: konstanta prioritas/jeda, `computeRetrySchedule` (8 percobaan ulang lalu GAGAL), pemotongan `galat_pesan`, dan impor modul tanpa DATABASE_URL. |
| tests/unit/google-drive/oauth.test.ts | Unit test (dependency di-mock) | White-box | Menguji alur OAuth salin-tempel: URL login (offline, consent, scope K8, PKCE S256, redirect konstanta, state, `login_hint`), store state memori (TTL 10 menit, batas 20, sekali pakai, sesi berbeda), `parsePastedAddress` (loopback saja), dan `tukarCode` (tanpa refresh token, scope tanpa `drive.file`, email tidak terverifikasi, penukaran gagal) dengan pesan tanpa code/token/respons Google. |
| tests/unit/google-drive/availability.test.ts | Unit test (dependency di-mock) | White-box | Menguji `getDriveAvailability` (SEDANG_DIPERBARUI selama tautan Drive ditutup, BELUM_DIKONFIGURASI, BELUM_ADA_AKUN, PERLU_HUBUNG_ULANG, tersedia) dan `toStatusResponse` yang membuang `akunId`. |
| tests/unit/google-drive/akun-connect.test.ts | Unit test (FakeDrive + repo/OAuth palsu) | White-box | Menguji orkestrasi `hubungkanDariAlamat`: folder akar dibuat/dipakai ulang/dibuat ulang saat 404, token disimpan terenkripsi, HUBUNGKAN_ULANG menolak email berbeda sebelum menyentuh Drive, `error=access_denied`, state sesi lain, dan galat Drive tanpa menyimpan akun. |
| tests/unit/google-drive/status-route.test.ts | Unit/Component test (dependency di-mock) | Black-box | Menguji `GET /api/google-drive/status`: 200 `{ tersedia, alasan }` tanpa email/id akun + `no-store`, 401 tanpa sesi, dan 500 pesan umum tanpa mencetak objek galat. |
| tests/unit/google-drive/admin-routes.test.ts | Unit/Component test (dependency di-mock) | Black-box | Menguji enam rute ADMIN Google Drive (termasuk aksi arsip): 401/403 (PEGAWAI, KEPALA_SUB_BAGIAN_UMUM), 403 beda origin sebelum sesi dibaca, 409 env tidak lengkap, 400 body tidak valid, 404 `$id` bukan uuid, pemetaan OAuthFlowError/AkunDriveError/DriveApiError ke 400/409/502, 500 pesan umum, revoke token saat putus, `{ jumlah }` coba lagi penghapusan, dan pemicu runner (GET ringkasan, hubungkan sukses, coba lagi penghapusan; tidak untuk 401/403/beda origin/galat). |
| tests/unit/google-drive/runner.test.ts | Unit test (fake timers + antrean in-memory) | White-box | Menguji `runDriveRunnerOnce` (no-op tanpa env, dispatch, KUOTA_PENUH -> GAGAL, TOKEN_TIDAK_VALID -> dijeda + akun ditandai, nasib 'MENUNGGU' termasuk job kembar tidak menandai tautan GAGAL, galat non-Drive -> PERMANEN tanpa melempar, jenis tanpa handler -> DIBATALKAN, anggaran waktu) dan `triggerDriveRunner` (single-flight, timer ke jadwal terdekat maks 1 jam, putaran lanjut saat anggaran habis, tidak pernah melempar); hasil `DITUNDA` tidak di-complete/tidak gagal, GAGAL job HAPUS_* tidak menandai tautan, GAGAL `SINKRON_DOKUMEN` menandai dokumen arsipnya, dan deps bawaan punya handler dokumen dan folder. |
| tests/unit/google-drive/keadaan-arsip.test.ts | Unit test | White-box | Menguji `putuskanKeadaanArsip`: status final berisi, status lain kosong, dan empat alasan folder dihapus beserta urutannya. |
| tests/unit/google-drive/baca-lampiran.test.ts | Unit test (folder sementara) | White-box | Menguji `bacaLampiran`: tepat 5 MB terbaca; file hilang, folder, lebih dari 5 MB, dan path di luar penyimpanan menjadi null. |
| tests/unit/google-drive/jadwal-pemeriksaan.test.ts | Unit test | White-box | Menguji jadwal "pukul 15.00 WIB terdekat", termasuk yang dikerjakan pagi hari, lewat tengah malam dan akhir tahun. |
| tests/unit/google-drive/robot.test.ts | Unit test (FakeDrive, folder sementara) | White-box | Menguji akun robot: membaca file kunci tanpa melempar atau mencetak, scope penuh hanya untuk robot, folder akar dibagikan otomatis selagi isinya sedikit, dan penyebab yang dilaporkan bila belum dipasang, kuncinya ditolak, atau foldernya belum dibagikan. |
| tests/unit/google-drive/rem-pengaman.test.ts | Unit test | White-box | Menguji `remAktif`: batas lebih dari 20 item dan lebih dari 10%, serta jumlah yang sudah disetujui ADMIN. |
| tests/unit/google-drive/plugin-startup-source.test.ts | Unit test (static source guard) | White-box | Memastikan plugin Nitro penyala runner Drive ada dan terdaftar di `vite.config.ts`. |
| tests/unit/google-drive/arsip-pegawai-routes.test.ts | Unit/Component test (dependency di-mock) | White-box | Menguji tiga rute arsip pegawai: 401, ADMIN 403, beda origin 403, email dinormalkan, 400/409 per alasan, dan galat 500 tanpa email di log. |

## Integrasi (`pnpm test:integration`, PostgreSQL asli)

Dijalankan terpisah dengan `vitest.integration.config.ts` (tidak termasuk `pnpm test`). `tests/integration/global-setup.ts` membuat satu basis data sementara di PostgreSQL lokal (`dms_kepser_int_*`), menjalankan semua migrasi, mengisi data dasar, lalu menghapusnya; basis data pengembangan tidak disentuh. Berkas berjalan bergantian, dan sebagian besar data uji dibuat di transaksi yang di-ROLLBACK.

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/integration/dokumen-transaksi-permintaan-fk.test.ts | Integration test | White-box | Memastikan FK `dokumen_transaksi` ke master permintaan menolak id yang tidak ada (23503). |
| tests/integration/manual-arsip-effective-status.test.ts | Integration test | White-box | Menguji SQL status arsip efektif dokumen tambahan KSBU di SELECT, WHERE, dan UPDATE. |
| tests/integration/batalkan-dokumen.test.ts | Integration test | White-box | Menguji pembatalan dokumen di PostgreSQL: status final, satu log, penolakan di luar revisi pembuat, dan simpan revisi yang tetap berjalan. |
| tests/integration/penambahan-dokumen-ketua-tim.test.ts | Integration test (PostgreSQL asli + folder sementara) | White-box | Menguji penambahan dokumen PJ Kegiatan: baris dan log yang tertulis, bukan PJ Kegiatan, rantai master tidak cocok, file tidak sah, penugasan dicabut di tengah jalan, dan file yang kembali saat gagal. |
| tests/integration/kembalikan-ketua-tim.test.ts | Integration test (PostgreSQL asli) | White-box | Menguji pengembalian dokumen PJ Kegiatan oleh PPK/PPSPM/Kasubag, dua tab daftarnya, dokumen yang sudah diklasifikasikan, dan pengembalian yang bersamaan dengan klasifikasi; juga daftar PPK/PPSPM/Kasubag yang memisahkan jalur ini dan isian halaman detailnya. |
| tests/integration/kirim-ulang-ketua-tim.test.ts | Integration test (PostgreSQL asli + folder sementara) | White-box | Menguji perbaikan dan kirim ulang dokumen PJ Kegiatan: isian, log, dan file yang diganti, pengembali yang terbaca dari log, komponen yang sah, file dokumen lain, PATCH yang ditolak, dan commit yang gagal. |
| tests/integration/dokumen-jalur-schema.test.ts | Integration test | White-box | Menguji hasil migrasi 0025: nilai bawaan dan CHECK kolom `jalur`. |
| tests/integration/google-drive-schema.test.ts | Integration test | White-box | Menguji hasil migrasi 0024, 0027, dan 0028: kolom (nama, wajib isi, bawaan)/constraint/index sama dengan Drizzle, partial unique akun AKTIF dan email, check konsistensi tautan DRIVE, unique kunci lampiran, unique job MENUNGGU, aksi audit Drive, serta aturan folder, dokumen arsip, izin, dan email tautan. |
| tests/integration/arsip-drive-migrasi.test.ts | Integration test (basis data sendiri per tes) | White-box | Menguji migrasi 0028 (tabel dan kolom lama dibuang, penjaganya, aman diulang) dan migrasi 0027 dari basis data 0026 yang berisi data lama: `target_id` terisi, folder akar disalin, job akun diputus dibatalkan, aman dijalankan dua kali, dan tiga keadaan yang menghentikannya tanpa mengubah apa pun. |
| tests/integration/google-drive-jobs.test.ts | Integration test | White-box | Menguji antrean `app.drive_job` di PostgreSQL asli: enqueue + ON CONFLICT jadwal dan prioritas, urutan klaim, target yang sedang PROSES dilewati, klaim ulang job macet, jeda akun perlu hubung ulang, selesai/gagal/tunda bersyarat PROSES, `resetFailedDeletionJobs` (tanpa AKUN_DIPUTUS/akun diputus/job kembar/tidak relevan), klaim bersamaan dari dua koneksi, dan dua runner yang tidak pernah memegang target yang sama. |
| tests/integration/google-drive-akun.test.ts | Integration test | White-box | Menguji `akun-repository` di PostgreSQL asli: hubungkan pertama, ganti akun atomik + audit, GANTI ke akun NONAKTIF, HUBUNGKAN_ULANG (status tetap, job dijadwalkan now, email berbeda ditolak), email pernah DIPUTUS, dua ADMIN bersamaan (23505 -> AKUN_BERUBAH, dua koneksi), putus akun (job/tautan GAGAL, audit, revoke best effort), dan ringkasan ADMIN + daftar perlu dihapus manual. |
| tests/integration/google-drive-tautan.test.ts | Integration test | White-box | Menguji `loadDriveRingkasanByTautanIds` + `toTautanListItem` (progres, galat, tanpa ID Drive), runner dengan antrean asli (dijeda TOKEN_TIDAK_VALID, gagal permanen menandai tautan, job lama DIBATALKAN), dan `cobaLagiTautanDrive` (reset job GAGAL, BUKAN_GAGAL, bukan pembuat/dicabut/bukan DRIVE, job kembar MENUNGGU, enqueue baru). |
| tests/integration/arsip-drive-sinkron.test.ts | Integration test (FakeDrive) | White-box | Menguji `tandaiDokumenBerubah`, `tandaiFolderBergantiNama`, dan handler `SINKRON_DOKUMEN`/`SINKRON_FOLDER` dengan antrean asli: susunan folder, nama kembar, ganti isi, pindah triwulan dengan link tetap, respons hilang tanpa objek ganda, folder hilang, irisan 60 detik, setiap alasan penghapusan beserta auditnya, akun NONAKTIF/DIPUTUS, dan pemusnahan berkas. |
| tests/integration/arsip-drive-pemicu.test.ts | Integration test (rute asli, sesi tiruan) | Black-box | Menguji 20 aksi yang mengubah arsip Drive lewat rute API aslinya: antrean lahir di transaksi yang sama dengan prioritas yang benar, hilang bila transaksinya batal tepat sebelum commit, dan aksi tetap berhasil tanpa akun Drive. |
| tests/integration/arsip-drive-periksa.test.ts | Integration test (FakeDrive) | White-box | Menguji `PERIKSA_ARSIP` dan aksi ADMIN: pengisian dokumen lama, tiap perbedaan di Drive (nama, lokasi, Sampah, isi, hilang), daftar yang gagal sebagian tidak menghasilkan kesimpulan, rem pengaman dan persetujuannya, jadwal, akun NONAKTIF, serta ringkasan tanpa nama dokumen. |
| tests/integration/arsip-drive-izin.test.ts | Integration test (FakeDrive) | White-box | Menguji `SINKRON_IZIN`, email pegawai, dan keadaan kartu: memberi dan mencabut Pelihat, izin asing di folder atau file, email ditolak, respons hilang, akun NONAKTIF, email ganda atau milik akun kantor, dan audit. |
| tests/integration/arsip-drive-tautan.test.ts | Integration test (FakeDrive) | White-box | Menguji tautan Google Drive: folder kumpulan berisi shortcut, dokumen yang ditunggu atau dilewati, 501 dokumen, email luar lintas tautan, pencabutan oleh pembuat dan ADMIN, coba lagi, rincian, dan perbaikan oleh pemeriksaan harian. |
| tests/integration/arsip-drive-berkas.test.ts | Integration test (rute asli, FakeDrive) | Black-box | Menguji tautan Google Drive untuk satu berkas: nama folder, berkas kosong, 409, pengelola menurut jabatan; isinya bertambah lewat ketiga pintu masuk dokumen (juga batal bersama transaksinya dan akun yang sudah diganti), pemicu terlewat yang dikejar pemeriksaan harian, dan pemusnahan yang mengakhirinya. |
| tests/integration/tautan-berkas.test.ts | Integration test (rute asli, sesi tiruan) | Black-box | Menguji Link DMS untuk satu berkas: constraint migrasi 0029, isi yang mengikuti berkas, dokumen berkas lain 404 di semua jalur, pencarian dan halaman, ZIP 409/410, permintaan bersamaan, matriks peran, dan Kasubag pengganti. |

## E2E terisolasi (`npx tsx tests/e2e/jalankan-terisolasi.ts [pj-kegiatan | arsip-drive | tautan-berkas]`)

Untuk tiap alur, skrip itu membuat basis data, folder penyimpanan, dan server (port 3100) sementara, menjalankan spec-nya, lalu menghapus
semuanya. Google Drive diganti server tiruan (`google-tiruan.ts`). Tanpa skrip itu, spec-nya dilewati supaya tidak menulis ke basis data pengembangan.

| File | Jenis Test | White/Black-box | Deskripsi Singkat |
|---|---|---|---|
| tests/e2e/ketua-tim-flow.spec.ts | E2E (Playwright) | Black-box | PJ Kegiatan menambah → PPK mengembalikan → diperbaiki dan dikirim ulang → Kasubag mengklasifikasikan (lalu tidak bisa dikembalikan), dan pegawai membatalkan dokumen yang ditolak PPK. Memeriksa label, porsi nominal, nama file unduhan, dan status di basis data. |
| tests/e2e/arsip-drive-flow.spec.ts | E2E (Playwright, Google tiruan) | Black-box | Pegawai mengisi email → Buka Arsip Kantor di Beranda; membagikan tautan Google Drive kepada email luar; ADMIN melihatnya tanpa isi dokumen lalu mencabutnya. Memeriksa isi Drive dan daftar Pelihat di server tiruan. |
| tests/e2e/tautan-berkas-flow.spec.ts | E2E (Playwright, Google tiruan) | Black-box | Kasubag membagikan berkas terbuka (tanpa login dan Google Drive) → dokumen yang diklasifikasikan kemudian muncul di link yang sama dan di Drive beserta akses email luarnya → berkas ditutup → Unduh Semua muncul dan ZIP-nya memuat semua dokumen. |
