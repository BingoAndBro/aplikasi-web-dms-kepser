# Rencana: Arsip Kantor di Google Drive, Tautan Baru, dan Susunan ZIP (Spec A)

Spec: `docs/superpowers/specs/2026-12-13-arsip-drive-design.md`. Nomor § di bawah merujuk ke spec itu.

> Sejak A6 pemilik repo meminta semua bagian dikerjakan tanpa berhenti di tiap bagian (14 Des 2026). Commit tetap oleh pemilik repo.

Cara kerja: satu bagian → tes dulu → implementasi → tes terkait dan `pnpm typecheck` → tinjau diff → perbarui tabel ini →
berhenti dan lapor. **Pemilik repo yang commit**; bagian berikutnya dimulai setelah bagian sebelumnya di-commit.

| # | Bagian | Bergantung pada | Status |
|---|---|---|---|
| A1 | Modul nama, susunan ZIP baru, pembagian ZIP | — | selesai (`6574876`) |
| A2 | Migrasi `0027`, antrean umum, `DriveClient` + `FakeDrive`, kode salinan lama dilepas | A1, syarat S1–S3 | selesai (`e260a0b`); `0027` sudah dijalankan di basis data pengembangan |
| A3 | `SINKRON_DOKUMEN`, `SINKRON_FOLDER`, titik pemicu, baris akun dipakai ulang | A2, syarat S4 | selesai (`50616d9`) |
| A4 | `PERIKSA_ARSIP`, rem pengaman, plugin startup, kartu ADMIN | A3 | selesai (`a766192`), jadwal 15.00 (`8eaba29`) |
| A5 | `SINKRON_IZIN` pegawai, Profil, Beranda, form ADMIN | A3 | selesai (`2e77ac3`) |
| A6 | Tautan Drive baru, email luar, dialog dan Riwayat, label DMS | A3, A5 | selesai, menunggu commit |
| A7 | Halaman ADMIN Tautan Dibagikan | A6 | selesai, menunggu commit |
| A8 | Migrasi `0028`, sisa kode lama, E2E, dokumentasi, uji terima | semua | selesai, menunggu commit; `0028` **belum** dijalankan di basis data pengembangan |

A1 boleh dipasang sendiri. A2–A8 dipasang sekaligus dengan urutan di §13.

## 0. Syarat dan catatan sebelum mulai

### 0.1 Syarat yang harus dijawab pemilik repo

| # | Kapan | Yang dibutuhkan |
|---|---|---|
| S1 | Sebelum A2 | Semua tautan Google Drive lama sudah dicabut, statusnya sudah **terhapus**, dan daftar "Perlu dihapus manual di Drive" kosong. Akun jangan diputus sebelum itu selesai. **Terpenuhi 13 Des 2026** di basis data pengembangan (2 tautan) |
| S2 | Sebelum A2 | Izin menjalankan tes integrasi di basis data **sementara** (0.3). **Terpenuhi 13 Des 2026** |
| S3 | Akhir A2 | Izin menjalankan migrasi `0027` di basis data pengembangan, sesudah dicadangkan. Tanpa ini kode A2 ke atas tidak bisa dicoba di `pnpm dev`. **Terpenuhi 13 Des 2026** |
| S4 | Sebelum A3 | Akun Google di basis data pengembangan **diputus** (0.2). **Terpenuhi 13 Des 2026** |
| S5 | Sebelum uji §12 | Akun Google percobaan dan izin memakainya |

### 0.2 Mengapa akun di pengembangan harus diputus sebelum A3

Mulai A3, setiap dokumen yang selesai otomatis diunggah ke akun `AKTIF`. Mulai A4, seluruh dokumen lama ikut diunggah saat server
dinyalakan. Contoh: bila akun asli masih terhubung di komputer pengembangan, satu kali `pnpm dev` sudah cukup untuk mengirim
semua dokumen di basis data pengembangan ke Drive asli. Setelah diputus, pemicu tidak melakukan apa-apa.

### 0.3 Basis data untuk tes integrasi

`pnpm test:integration` sekarang memakai `DATABASE_URL` dari `.env`, yaitu basis data pengembangan. Migrasi `0027` tidak boleh diuji
di sana. Usulan di A2:
- `tests/helpers/basis-data-sementara.ts`: fungsi buat, migrasi, isi data dasar, dan hapus basis data; dipindahkan dari
  `tests/e2e/jalankan-terisolasi.ts` supaya E2E dan integrasi memakai kode yang sama.
- `tests/integration/global-setup.ts`, didaftarkan di `vitest.integration.config.ts`: satu basis data `dms_kepser_int_<waktu>` per
  jalan, lalu dihapus. Hanya untuk PostgreSQL lokal. Alamatnya dibaca dari `.env.migration` seperti pada E2E, tidak pernah dicetak.
- Akibat baiknya: tes integrasi yang lama juga berhenti menyentuh basis data pengembangan.

### 0.4 Kecocokan kode dengan spec

Tidak ada keputusan spec yang bertentangan dengan kode. Yang perlu penyesuaian letak atau belum ditulis di spec:

| # | Temuan di kode | Penyelesaian yang diusulkan | Bagian |
|---|---|---|---|
| C1 | `local-submit-write-bridge.ts` memakai repository abstrak, bukan `tx` Drizzle | Tambah satu metode `tandaiDokumenBerubah` di antarmuka transaksinya; isinya di `local-submit-drizzle-adapter.ts` | A3 |
| C2 | `hapusLampiranDokumenBatal` berhenti lebih awal bila lampiran kosong | Pemicu dipanggil sebelum pemeriksaan itu, supaya folder kosong ikut dihapus | A3 |
| C3 | Pemicu hanya menulis antrean; tanpa `triggerDriveRunner()` unggahan bisa menunggu sampai 1 jam | Tiap rute pemicu memanggil `triggerDriveRunner()` setelah commit, seperti pola yang ada | A3 |
| C4 | `audit_log.entity_type` tidak punya nilai untuk dokumen Kasubag | `DRIVE_ARSIP_DIHAPUS` memakai `DOKUMEN` dengan `metadata_snapshot.sumber = 'MANUAL_ARSIP'`; tidak menambah nilai di luar spec | A3 |
| C5 | Tiket unduh terikat ke pengguna, sedangkan tautan Tanpa login tidak punya pengguna | Tiket pengunjung terikat ke tautannya (`anonim:<id tautan>`). Jeda 10 detik dipindah ke pembuatan tiket, supaya pesannya tampil di dialog dan bukan halaman JSON | A1 |
| C6 | Server tidak tahu periode yang dipilih di layar | Nama ZIP dihitung dari tanggal dokumen isinya: satu triwulan → `Laporan Saya 2026 TW 1.zip`; satu tahun → `Laporan Saya 2026.zip`; campuran → `Laporan Saya.zip` | A1 |
| C7 | `auth.users.email` bisa berisi email yang dulu diketik ADMIN dan belum dikonfirmasi | "Email milik pegawai lain" diperiksa terhadap `drive_akses_pegawai` (yang sudah dikonfirmasi). Salah ketik lama tidak menghalangi pemilik aslinya | A5 |
| C8 | Job lama milik akun `DIPUTUS` bisa terbaca lagi bila akun itu dihubungkan ulang | `0027` membatalkan job lama yang masih `MENUNGGU`/`PROSES` milik akun `DIPUTUS`, sesudah penjaganya lolos | A2 |
| C9 | `activateLocalUser`, `updateManualArsipRecord`, PATCH master fungsi/kegiatan belum transaksional | Dijadikan transaksional supaya pemicunya ikut commit atau batal | A3, A5 |

`src/routeTree.gen.ts` **bersih** saat rencana ini ditulis (bukan berstatus berubah). Bagian yang menambah rute: A4, A5, A6, A7. Hanya di
bagian itu file tersebut masuk daftar commit, sebagai hasil buatan `pnpm dev`/`pnpm build`.

## 1. A1 — Nama, susunan ZIP, dan pembagian ZIP

Tidak butuh Drive, migrasi, rute baru, maupun paket baru.

**Modul murni**
- `src/lib/susunan/nama-arsip.ts`: batas panjang §3, `bersihkanNama`, `potongNama`, `periodeArsip(tanggal)`, `namaDokumenArsip`,
  `namaFolderDokumen`, `namaFileLampiran`, dan `buatPenamaUnik()` (tidak membedakan huruf besar/kecil, akhiran ikut batas).
  Triwulan memakai aturan yang sudah ada di `src/lib/laporan/periode.ts`.
  - Nama lampiran yang sudah berakhiran ekstensinya tidak digandakan: `Kuitansi.pdf` tetap `Kuitansi.pdf`.
  - Tanggal yang bentuknya benar tetapi tidak ada (`2026-02-31`) dianggap tidak terbaca.
- `src/lib/susunan/susunan-zip.ts`: menyusun path dari data dokumen, dengan atau tanpa folder periode. Dikelompokkan menurut **ID**
  fungsi dan kegiatan, bukan namanya: dua kegiatan berbeda yang namanya sama setelah dipotong 35 karakter menjadi dua folder.
- `src/lib/export/bagian-zip.ts`: pembagi 500 dokumen dan 2 GB: semua → per triwulan → per fungsi → bernomor. Satu dokumen tidak
  pernah dipecah.

**Server**
- `document-zip.ts`: entri mendapat data susunan (fungsi, kegiatan, tanggal, asal, nama lengkap). `DAFTAR_ISI.txt` ditulis ulang
  sesuai §10. Header nama unduhan mendukung spasi dan huruf non-ASCII. Penjaga 500 dokumen tetap ada sebagai jaring terakhir.
- `laporan-zip-entries.ts`: mengisi data susunan. `folderPath` dan `namaAman` bentuk lama **dipertahankan** karena
  `google-drive/rencana-file.ts` masih memakainya; A1 bisa dipasang sendiri tanpa merusak tautan Drive lama. Dihapus di A2.
- Kueri ditambah `fungsi_nama` dan `jalur`: `saya.export-zip.ts`, `kegiatan.export-zip.ts`, `loadManualArsipExportRows`,
  `loadTautanDokumenRows`, `loadTautanManualRows` (ditambah `fungsi_id`, `kegiatan_id`).
- Berkas Kasubag: `kasubag/berkas/$id/export-zip.ts` mengambil ID dokumen dari itemnya, lalu memakai pembuat entri yang sama dengan
  laporan. Pembuat nama khusus berkas dihapus.
- Empat endpoint memakai alur yang sama: `POST ?mode=rencana` → daftar bagian (label, jumlah dokumen, ukuran, ID dokumen); `POST
  ?mode=ticket` dengan ID satu bagian → tiket; `GET ?ticket=` → unduhan. ZIP tautan dan berkas sebelumnya hanya GET.
  - Hak akses, status, dan isi bagian diperiksa ulang saat tiket dibuat **dan** saat diunduh. ID di luar hak peminta diabaikan seperti
    sekarang; untuk tautan dan berkas, ID harus anggota tautan atau berkas itu.
  - Tiket dibuat saat tombol bagian diklik, karena hanya berlaku 2 menit.
  - Tiket untuk kumpulan yang melebihi satu bagian ditolak 413, sehingga batas tidak bisa dilewati dengan permintaan buatan.
- `src/lib/schemas/export.ts`: batas 2.000 ID per daftar tetap; skema untuk tautan dan berkas ditambah.

**Layar**
- `ExportZipDialog.tsx`: saat dibuka meminta rencana, lalu menampilkan daftar bagian dengan tombol unduh masing-masing. Bila hanya satu
  bagian, tampil seperti sekarang dengan satu tombol. Dipakai juga oleh halaman berkas Kasubag dan halaman tautan.
- Penolakan "lebih dari 500" di `saya.tsx`, `kegiatan.tsx`, dan `monitoring-dokumen-tim.tsx` dihapus.

**Tes**
- Baru: `tests/unit/susunan/nama-arsip.test.ts` (karakter terlarang, emoji, `CON`, potong di batas kata, ekstensi utuh, `(2)` beda
  huruf besar, tanggal rusak, `Translok 2026 Budi`), `susunan-zip.test.ts` (path terpanjang + folder unduhan < 260, nama kembar
  setelah dipotong), `tests/unit/export/bagian-zip.test.ts` (500/501 dokumen, tepat 2 GB, per fungsi, bernomor, satu dokumen raksasa).
- Diperbarui: `document-zip`, `laporan-zip-entries`, `laporan/export-zip`, `kegiatan-route`, `berkas-export-zip`, `tautan-service`,
  `tautan-route`, `download-ticket`. Yang menguji 413 diganti menguji pembagian; 401/403/404/409/410 dipertahankan.
- Tetap hijau tanpa diubah: `google-drive/rencana-file`, `sinkron-tautan` (bukti tautan Drive lama tidak terganggu).
- `AGENTS.md` §5: baris Ekspor ZIP menjadi "500 dokumen dan 2 GB per ZIP, selebihnya dibagi".

**Risiko:** rencana membaca ukuran file satu per satu dan memuat konteks tiap dokumen. Untuk 2.000 dokumen waktunya diukur; bila lebih
dari sekitar 5 detik, kuerinya digabung. Kueri baru tidak punya tes integrasi di A1, jadi harus dicoba di aplikasi.

## 2. A2 — Migrasi `0027`, antrean umum, klien Drive

- `drizzle/0027_arsip_drive.sql` + jurnal (idx 27): penjaga di awal, tujuh tabel baru, perubahan `drive_job`, `google_drive_akun`, dan
  CHECK audit sesuai §5.1; salin `root_folder_id` menjadi baris `AKAR`; C8. Idempoten.
- Skema Drizzle baru di `src/db/schema/app/`: `drive-folder`, `drive-arsip-dokumen`, `drive-arsip-file`, `drive-izin`,
  `drive-akses-pegawai`, `laporan-tautan-item`, `laporan-tautan-email`; perubahan `drive-job`, `google-drive-akun`, `audit-log`.
- `jobs.ts`: `target_id` menggantikan `tautan_id`; enqueue mengambil jadwal dan prioritas terawal; klaim melewati target yang job
  sejenisnya `PROSES`; `lanjutkanDriveJob` (kembali ke antrean tanpa menambah percobaan) untuk irisan 60 detik.
- `runner.ts`: peta handler per jenis; jenis tanpa handler → `DIBATALKAN`.
- `drive-client.ts` dan `fake-drive.ts`: metode §6 ditambah, `shareAnyoneReader` dihapus. `drive-errors.ts`: `EMAIL_DITOLAK`. Kode
  galatnya di Google belum terbukti (§12 no. 1), jadi ditulis di satu tempat dan diberi catatan.
- Dilepas: `sinkron-tautan.ts`, `hapus.ts`, `rencana-file.ts`, `daftar-isi.ts`, `file-source.ts` (pemeriksa ukurannya dipakai lagi di
  A3), `penghapusan.ts` beserta pemanggilnya, dan bentuk nama ZIP lama dari A1.
- Pilihan Google Drive di dialog nonaktif dengan alasan baru `SEDANG_DIPERBARUI`; `POST /api/laporan/tautan` menolak akses `DRIVE`
  (409). Riwayat tautan lama tetap terbaca.
- `basis-data-sementara.ts` dan `global-setup.ts` (0.3).
- Tes integrasi: migrasi dari `0026` berisi data lama, dijalankan dua kali, dua penjaga berhenti dengan pesan jelas, dua runner tidak
  mengambil target yang sama. Unit: antrean, runner, klien, galat.
- **Jeda yang disengaja:** antara A2 dan A3 belum ada kode yang menghapus salinan di Drive. Karena itu S1 wajib.

Hasil dan catatan pelaksanaan:
- **Klaim lebih ketat dari §6.** Job dilewati bila targetnya sedang `PROSES` oleh job **jenis apa pun**, bukan hanya yang sejenis.
  Ini menggantikan penundaan 30 detik lama antara `SINKRON_TAUTAN` dan `HAPUS_TAUTAN` untuk tautan yang sama.
- **Klaim bergiliran.** Dua proses (server dan `pnpm drive:sync`) yang mengklaim pada saat yang sama bisa mengambil dua job untuk satu
  target, karena `PROSES` milik yang satu belum tersimpan. `claimNextDriveJob` memakai kunci transaksi PostgreSQL untuk menutupnya.
- **Job hapus versi lama yang gagal tidak dicoba ulang** oleh tombol ADMIN, karena pemrosesnya sudah tidak ada. Job itu tetap tampil di
  "Perlu dihapus manual di Drive" sampai `0028`.
- `onBerkasDimusnahkan` tetap ada sebagai titik sambung opsional di layanan berkas; isinya dipasang lagi di A3.
- Pemicu `triggerDriveRunner()` di rute dokumen dan berkas dilepas bersama kode lamanya, dan dipasang lagi di A3 sesuai C3.
- `google_drive_akun.root_folder_id` tidak dibaca atau ditulis lagi; folder akar dicatat di `drive_folder` kunci `AKAR`.
- Berkas tes integrasi berjalan bergantian (`fileParallelism: false`), karena semuanya memakai satu basis data.

## 3. A3 — Sinkron dokumen dan folder

- `keadaan-arsip.ts`: `keadaanArsipSeharusnya(sumber, id)` dengan satu tabel keputusan status → `BERISI`/`KOSONG`/`TIDAK_ADA`.
- `folder-arsip.ts`: memastikan folder menurut `kunci`, termasuk `dicoba_pada` dan pencarian `appProperties.dmsId` agar tidak dobel.
- `sinkron-dokumen.ts`, `sinkron-folder.ts`: handler §6. Keadaan dibaca ulang sebelum tiap file.
- `tandai-perubahan.ts`: `tandaiDokumenBerubah` dan `tandaiFolderBergantiNama`. Dokumen baru hanya ke akun `AKTIF`; dokumen yang sudah
  punya baris arsip ke semua akun selain `DIPUTUS`.
- Pemicu dipasang di semua baris tabel "Titik pemicu" §6, ditambah C1, C2, C3, dan C9. Skill `db-fsm-guard` dibaca ulang dulu; urutan
  kunci dan update bersyarat yang ada tidak berubah.
- `simpanAkunTerhubung`: email yang pernah `DIPUTUS` memakai baris akun terakhirnya (§9.7).
- Tes FakeDrive: tiap keadaan §4, putus di tengah lalu diulang, dikembalikan saat diunggah, pindah triwulan dengan link tetap, akun
  `NONAKTIF` hanya menerima penghapusan, file hilang atau > 5 MB menjadi `TIDAK_TERSEDIA`.
- Tes integrasi: tiap pemicu menulis satu job dalam transaksinya dan hilang saat rollback; tanpa akun, transaksi tetap berhasil.

Hasil dan catatan pelaksanaan:
- **Selangkah demi selangkah.** Handler mengulang "baca keadaan → satu perubahan di Drive". Keadaan jadi selalu dibaca ulang sebelum tiap
  file, dan irisan 60 detik bisa berhenti di antara langkah mana pun.
- **Folder yang hilang permanen.** Folder satu dokumen dibuat ulang beserta isinya selama folder induknya masih ada. Folder bersama (fungsi,
  kegiatan, periode, `Arsip`) tidak: job-nya gagal dan menunggu pemeriksaan serta rem pengaman A4, karena itu tanda kerusakan besar.
- **Folder akar di Sampah** dikeluarkan lagi saat akun dihubungkan; hanya yang hilang permanen yang dibuat baru.
- **Nama fungsi dan kegiatan** ditandai di semua akun, tetapi yang diantrekan hanya akun `AKTIF`.
- **Belum ada di A3, dikerjakan A4:** mengisi dokumen lama, mengganti isi file yang MD5-nya berbeda, dan mengantrekan ulang job `GAGAL`.
- Tes pemicu ada di `tests/integration/arsip-drive-pemicu.test.ts`: 15 aksi lewat rute aslinya, masing-masing diuji berhasil, batal tepat
  sebelum commit, dan tanpa akun.

## 4. A4 — Pemeriksaan harian dan kartu ADMIN

- `jadwal-pemeriksaan.ts` (15.00 WIB, murni), `periksa-arsip.ts` (langkah §7), `rem-pengaman.ts` (murni: > 20 item **dan** > 10%).
- Pemeriksa hanya membaca Drive; hasilnya `selaras = false` atau `drive_id = NULL`, dikerjakan handler A3.
- Plugin Nitro `src/server/plugins/drive-runner.ts`, didaftarkan lewat `nitro({ plugins: [...] })` di `vite.config.ts`. Versi
  terpasang (3.0.1 nightly) punya kode pemuat plugin, tetapi **belum dibuktikan jalan** di `pnpm dev` maupun hasil `pnpm build`;
  dibuktikan di bagian ini. Bila gagal, pemicunya dipindah ke permintaan sesi pertama (§7).
- Rute ADMIN: ringkasan di `GET /api/admin/google-drive`, ditambah aksi periksa sekarang, coba lagi, dan buat ulang. Ketiganya
  digabung ke satu rute `POST /api/admin/google-drive/arsip` dengan `aksi` yang divalidasi Zod.
- `GoogleDriveSettings.tsx`: kartu arsip dan peringatan Ganti akun/Putuskan §9.7. Hanya angka.
- Tes: tiap baris tabel "Ditemukan" §7, satu halaman gagal → tanpa kesimpulan, rem aktif lalu dibuka, pengisian dokumen lama, ADMIN
  saja (401/403), respons tanpa nama dokumen.

Hasil dan catatan pelaksanaan:
- **Plugin Nitro terbukti jalan** (§12) di `pnpm dev` dan hasil `pnpm build`: pemeriksaan pertama mulai tanpa satu pun permintaan HTTP.
  Diuji dengan basis data sementara dan token rusak, jadi Google tidak dihubungi.
- **Satu loop per proses.** Plugin dan rute dibundel terpisah, sehingga `runner.ts` termuat dua kali. Statusnya disimpan di `globalThis`.
- **Server menyala sebelum PostgreSQL:** putaran yang gagal total diulang setelah 1 menit.
- **Item yang tidak ada di daftar diperiksa lagi satu per satu** sebelum dianggap hilang, karena daftar Drive bisa terlambat.
- **Perubahan selama akun terputus** dikejar lewat `updated_at` dokumen yang lebih baru dari catatan arsipnya.
- **Folder bersama yang hilang** kini dibuat ulang dari atas ke bawah, setelah lolos rem pengaman (di A3 job-nya masih gagal).
- **Persetujuan "Buat ulang"** disimpan sebagai jumlah yang disetujui. Bila yang hilang bertambah sesudahnya, rem aktif lagi.
- **Jadwal diubah dari "besok pukul 19.00" menjadi "pukul 15.00 terdekat"** (keputusan pemilik repo, 13 Des 2026). Kantor pulang pukul
  16.00; dengan aturan lama, server yang mati tiap malam membuat pemeriksaan berjalan dua hari sekali.
- **Dipindah ke A5:** langkah 4 §7 (izin yang tidak dikenal → `SINKRON_IZIN`) dan mengantrekan ulang job izin yang gagal, karena
  handlernya baru ada di sana. **Dipindah ke A6:** mengantrekan ulang job tautan yang gagal.

## 5. A5 — Email pegawai dan akses

- `email-akses.ts`: normalisasi dan penolakan email §8, `emailSeharusnya(folder)` untuk `AKAR`.
- `sinkron-izin.ts`: menyamakan Pelihat satu folder; mencabut yang tidak tercatat, termasuk "siapa saja yang punya link".
- `periksa-arsip.ts`: izin yang tidak tercatat di DMS → `SINKRON_IZIN` (langkah 4 §7), dan job izin yang gagal diantrekan ulang.
- Pencabutan diantrekan di transaksi pengguna: `updateLocalUserWithRoles`, `activateLocalUser`, `deactivateLocalUser`.
- Rute baru §8: `GET /api/google-drive/arsip`, `PUT .../email`, `POST .../bisa-dibuka`. ADMIN 403. Audit `EMAIL_DRIVE_DIUBAH`.
- `profile.tsx`: bagian email dengan konfirmasi dan cek buka. `src/components/dashboard/KartuArsipDrive.tsx` di lima beranda.
- `admin.master-data.user.tsx`, `schemas/user.ts`, rute pengguna: kolom email dihapus dari form; API ADMIN menolak `email` dengan 400,
  supaya tidak diabaikan diam-diam.
- Tes: lima keadaan kartu, ganti/kosongkan email, nonaktif lalu aktif lagi, menjadi ADMIN, email ditolak Google, email ganda (409),
  email akun kantor, 401/403.

Hasil dan catatan pelaksanaan:
- **`emailSeharusnya()` satu-satunya penentu siapa yang boleh.** Handler menyamakan seluruh daftar Pelihat, jadi job ganda atau
  terlambat aman. Semua izin selain pemilik dan yang seharusnya dicabut, **termasuk orang yang ditambahkan langsung lewat Google Drive**.
- **Target `SINKRON_IZIN` boleh baris `drive_arsip_file`** (di §4.2 hanya folder), supaya izin asing yang dipasang di satu file bisa dicabut.
- **Folder akar selalu disamakan setiap pemeriksaan**, di semua akun yang belum diputus. Ini sekaligus mengulang izin yang dulu gagal.
- **Email yang ditolak Google tidak dicoba lagi otomatis.** Menyimpan email yang sama di Profil berarti mencoba lagi.
- **Satu email bermasalah tidak menghalangi pegawai lain;** galatnya baru dilaporkan setelah semua selesai.
- **Akses sedang disiapkan tetapi akun perlu dihubungkan ulang** tampil sebagai "Arsip belum tersedia", bukan menunggu tanpa akhir.
- `auth.users.email` kini hanya ditulis lewat Profil. Audit memuat email lama dan baru; log server tidak memuat email.
- **Belum terbukti dengan Google asli** (§12): kode galat email non-Google, dan ID izin warisan yang sama di folder anak. Bila ID-nya
  ternyata berbeda, pemeriksaan mengantrekan job berlebih, tetapi izin warisan tetap dibandingkan ulang dengan folder induknya sebelum dicabut.

## 6. A6 — Tautan Google Drive baru

- `sinkron-tautan.ts` (baru) dan `hapus-tautan.ts`: folder kumpulan, subfolder, shortcut, menunggu dokumen yang belum siap (§9.2).
- `sinkron-izin.ts` diperluas: email luar di folder kumpulan dulu, lalu folder dokumen. Email seharusnya = gabungan semua tautan aktif.
- `tautan.ts`, `tautan-repository.ts`, `schemas`: body `email_luar` (maks. 10); batas 500 hanya untuk `LOGIN` dan `PUBLIK`.
- Rute §9.5: `GET /api/laporan/tautan/$id`, `POST .../email`, `POST .../email/$emailId/cabut`. Selain pembuat 404.
- `BagikanTautan.tsx` dipecah (dialog buat, rincian hasil, email luar) karena sudah besar. Label baru §9.1, kemajuan, Salin semua,
  dokumen dilewati, tanda "Link berubah sejak".
- Tes: cabut satu dari dua tautan tidak memutus email yang masih berhak (integrasi), 501 dokumen untuk `DRIVE`, dokumen dihapus setelah
  dibagikan, `DRIVE` tetap 404 di `/tautan/...` dan `/lampiran/...`, pencabutan tidak menghapus file arsip.

Hasil dan catatan pelaksanaan:
- **`emailSeharusnya()` diperluas** untuk folder tautan dan folder dokumen, jadi gabungan antar-tautan dihitung di satu tempat.
- **Pemeriksaan harian mendapat langkah kelima**: shortcut yang hilang, tautan yang tertinggal, folder tautan yang belum terhapus, dan izinnya.
- **Email luar langsung berlaku dicabut** saat tautan dicabut, walau penghapusan foldernya sedang gagal.
- **Formulir email pegawai dipakai bersama** oleh Profil dan dialog Bagikan Tautan (`FormulirEmailArsip.tsx`).
- `DAFTAR_ISI.txt` tidak lagi dibuat di Drive; link per dokumen ada di rincian tautan.
- **Belum terbukti dengan Google asli** (§12): email luar hanya bisa membuka dokumen di tautannya lewat shortcut, dan kode galat email non-Google.

## 7. A7 — ADMIN: Tautan Dibagikan

- `GET /api/admin/tautan`, `POST /api/admin/tautan/$id/cabut`, halaman `src/routes/admin.tautan.tsx`, `ROUTES`, dan menu SYSTEM.
- Pencabutan memakai layanan yang sama dengan pembuat, ditambah audit `TAUTAN_DICABUT_ADMIN`.
- Tes: bukan ADMIN 403, respons tanpa token, link, dan daftar dokumen, label tepat di 365/366 hari, akun nonaktif, sudah dicabut 409.

Hasil dan catatan pelaksanaan:
- `Akun nonaktif` berarti akun DMS **pembuat tautannya** dinonaktifkan (K14), bukan akun Google-nya.
- Pembuat dan ADMIN memakai satu fungsi pencabutan (`cabutTautan` di `tautan-repository.ts`); bedanya hanya syarat kepemilikan dan audit.
- Ada pencarian dan filter jenis selain filter penanda, karena daftarnya bisa panjang. Tidak dibagi per halaman.

## 8. A8 — Penutup

- `drizzle/0028_hapus_salinan_tautan_lama.sql` + jurnal dengan penjaga §5.2; skema lama dan sisa kodenya dihapus.
- E2E terisolasi §12. Drive tiruan di server E2E hanya bisa aktif di mode pengembangan, sehingga tidak ikut ke hasil `pnpm build`.
- `AGENTS.md` (§1, §3A, §5, §7, §11), `docs/skripsi/rancangan-erd.md`, `docs/peta-halaman-dan-komponen.md`,
  `tests/TEST-CLASSIFICATION.md`, `bantuan.tsx`.
- `docs/superpowers/plans/2026-12-13-arsip-drive/uji-terima.md`: enam hal §12 dan urutan pemasangan §13, langkah demi langkah.
- Uji dengan akun Google percobaan hanya setelah S5. Sebelum itu keenam hal tersebut dilaporkan sebagai **belum terbukti**.

Hasil dan catatan pelaksanaan:
- **Drive tiruan tidak menyentuh kode aplikasi sama sekali** (berbeda dari rencana "hanya aktif di mode pengembangan"): server E2E memuat
  `tests/e2e/alihkan-google.cjs` lewat `NODE_OPTIONS`, yang mengalihkan alamat Google ke server tiruan di komputer sendiri.
- `drive_job.tautan_id` dipakai untuk mengenali tautan versi lama di **Coba lagi**. Setelah kolomnya dibuang, tandanya adalah tautan tanpa
  baris `laporan_tautan_item`, sama seperti di pemeriksaan harian.
- Kode baru tetap berjalan bila `0028` belum dijalankan; `0028` hanya membuang yang tidak dipakai. Datanya hanya bisa kembali dari cadangan.
- E2E terisolasi kini dua alur (`pj-kegiatan`, `arsip-drive`), masing-masing di basis data dan server sendiri.
