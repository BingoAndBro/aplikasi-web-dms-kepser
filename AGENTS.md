# AGENTS.md — Aturan Kerja Proyek DMS Kepser

DMS Kepser (*Document Management System* BPS Kabupaten Kepulauan Seribu): aplikasi web internal
untuk pengajuan dokumen kegiatan, pemeriksaan kelengkapan berjenjang (PPK → PPSPM), pemberkasan
arsip keuangan, dan penyediaan bukti dukung laporan kinerja.

Otoritas tertinggi adalah **kode di `src/` dan migrasi di `drizzle/`**. Bila file ini atau `docs/`
bertentangan dengan kode, ikuti kode, lalu perbarui dokumennya.

---

## 1. Stack

| Lapisan | Teknologi |
|---|---|
| Framework | TanStack Start + TanStack Router (file-based), React 19, TypeScript |
| UI | Tailwind CSS v4, shadcn/ui gaya `base-nova` di atas Base UI, lucide-react, framer-motion |
| Basis data | PostgreSQL 16 lokal (Docker) + Drizzle ORM + node-postgres |
| Auth | Sesi buatan sendiri: cookie HttpOnly `dms_session`, kata sandi argon2id |
| Penyimpanan file | Filesystem lokal (`DMS_LOCAL_STORAGE_ROOT`), akses lewat token bertanda tangan |
| Validasi | Zod |
| Tes | Vitest (unit, integrasi), Playwright (E2E) |
| Paket | **pnpm saja** — jangan `npm`/`yarn` |
| Integrasi | Google Drive API v3 (`@googleapis/drive`, `google-auth-library`) — opsional, koneksi keluar saja |

Aplikasi berjalan di jaringan lokal kantor (server lokal satuan kerja). Satu-satunya layanan luar adalah Google Drive,
tempat arsip kantor dan Tautan Laporan berakses `DRIVE` (opsional; tanpa env Google fitur ini nonaktif). Lihat §3A.

---

## 2. Peran

Konstanta: `src/lib/constants/roles.ts`.

| Kode | Label | Ringkasan hak |
|---|---|---|
| `PEGAWAI` | Pegawai | Mengajukan dan merevisi dokumen, Laporan Saya |
| `PPK` | Pejabat Pembuat Komitmen | Validasi dokumen material, Nominal Realisasi |
| `PPSPM` | PPSPM | Persetujuan akhir dokumen material, Nominal Realisasi |
| `KEPALA_SUB_BAGIAN_UMUM` | Kepala Sub Bagian Umum | Pemberkasan, berkas, klasifikasi, penambahan dokumen, pembersihan berkas |
| `PENANGGUNG_JAWAB_KINERJA` | Penanggung Jawab Kinerja | Laporan Kinerja (baca saja, termasuk lampiran dokumen final), tautan laporan, log aktivitas semua pengguna |
| `ADMIN` | Administrator | Pengguna, peran, penugasan PJ Kegiatan, data master, pengaturan, akun Google Drive, melihat dan mencabut semua tautan |

Aturan:
- Pengguna boleh punya beberapa peran non-admin dan berpindah peran aktif lewat header.
- `ADMIN` berdiri sendiri: tidak digabung dengan peran lain dan **tidak bisa membaca atau memproses dokumen**.
- Istilah di layar dan dokumen: **PJ Kegiatan** (dulu "Ketua Tim"). Nama internal tetap `ketua_tim`/`KETUA_TIM` di tabel, status, rute API, URL, dan nama file kode.
- **PJ Kegiatan bukan peran login**, melainkan penugasan per kegiatan (`master.ketua_tim_assignments`). Satu kegiatan hanya punya satu PJ Kegiatan. Pegawai yang ditugaskan mendapat menu Penambahan Dokumen, Monitoring Dokumen Tim, Laporan Kinerja, dan Pembersihan Dokumen.
- Hak baca dokumen orang lain: PPK/PPSPM hanya dokumen material pada status tugasnya; Kepala Sub Bagian Umum, PJ Kinerja, dan PJ Kegiatan dokumen `COMPLETED` dan `TERSIMPAN` dari semua kegiatan; PJ Kegiatan juga dokumen selain `DRAFT` dan `DIBATALKAN` di kegiatan yang dipimpinnya. `DIBATALKAN` hanya bisa dibaca pembuatnya. Dokumen jalur `KETUA_TIM` yang dikembalikan (`NEED_REVISION`) tetap bisa dibaca PPK dan PPSPM. Aturan status PPK/PPSPM/PJ Kegiatan ada di `src/lib/dokumen/hak-baca.ts`, dipakai `src/lib/storage/document-file-access.ts`, `internal-file-access.ts`, serta rute detail dan log.

---

## 3. Status

### Dokumen (`src/lib/constants/document-status.ts`)

`DRAFT`, `IN_PPK_VALIDATION`, `IN_PPSPM_APPROVAL`, `NEED_REVISION`, `COMPLETED`, `TERSIMPAN`, `DIBATALKAN`.

- **Material** (punya nominal realisasi): seluruh transisi lewat `transition()` di `src/lib/fsm.ts`. Aksi: `SUBMIT`, `APPROVE`, `REJECT`, `RESUBMIT`, `RESUBMIT_PPK`, `KEMBALIKAN`,
  `TAMBAH_KETUA_TIM`, `KEMBALIKAN_KETUA_TIM`, `RESUBMIT_KETUA_TIM`, `BATALKAN`.
- **Jalur** (`dokumen_transaksi.jalur`): `PENGAJUAN` (PPK → PPSPM) atau `KETUA_TIM` (ditambahkan PJ Kegiatan tanpa persetujuan,
  langsung `COMPLETED`). Aksi `*_KETUA_TIM` hanya sah untuk jalur `KETUA_TIM`: PPK, PPSPM, atau Kepala Sub Bagian Umum dapat
  mengembalikannya (`NEED_REVISION`, target `USER`), dan kirim ulang langsung `COMPLETED` lagi.
  Nominalnya masuk realisasi seperti dokumen lain; Nominal Realisasi dan Laporan Kinerja menyebut porsinya
  (`src/lib/laporan/porsi-ketua-tim.ts`). Nama filenya memakai nama dokumen karena jenis permintaannya kosong
  (`src/lib/dokumen/nama-leaf.ts`, satu aturan untuk unduhan, ZIP, dan Drive).
  Penambahannya lewat `POST /api/pegawai/penambahan-dokumen` (`src/lib/dokumen/penambahan-ketua-tim.ts`); penugasan diperiksa
  ulang di dalam transaksi, dan file kembali ke area tertunda bila penyimpanan gagal.
  Pengembaliannya lewat `POST /api/{ppk,ppspm,kasubag}/dokumen/$id/kembalikan-ketua-tim` (satu layanan,
  `src/lib/dokumen/kembalikan-ketua-tim.ts`; catatan ≥ 10 karakter). Dokumen yang sudah diklasifikasikan tidak bisa
  dikembalikan (409). Pengembalian dan klasifikasi (`archive`) mengunci baris dokumen yang sama, jadi hanya satu yang berhasil.
  PPK dan PPSPM melihatnya di menu "Dokumen dari PJ Kegiatan" (`GET /api/{ppk,ppspm}/dokumen-ketua-tim`); Dokumen Tervalidasi,
  Dokumen Tidak Valid, dan Dokumen Selesai hanya memuat jalur `PENGAJUAN`. Di antrean klasifikasi, tanggal selesainya diambil dari
  log `TAMBAH_KETUA_TIM`/`RESUBMIT_KETUA_TIM` terakhir.
  Perbaikannya dikirim lewat `POST /api/dokumen/$id/submit` dengan seluruh isian di body (`src/lib/dokumen/kirim-ulang-ketua-tim.ts`):
  disimpan dan langsung `COMPLETED` dalam satu transaksi. Fungsi dan kegiatan terkunci, penugasan tidak diperiksa ulang (D-12),
  dan `PATCH /api/dokumen/$id` menolak jalur ini.
- `BATALKAN` hanya oleh pembuat saat `NEED_REVISION` dengan `revision_target='USER'`, untuk kedua jalur, lewat `POST /api/dokumen/$id/batalkan` (alasan ≥ 10 karakter). `DIBATALKAN` bersifat final: metadata (termasuk nama lampiran) dan riwayat tetap ada, sedangkan semua file lampiran dihapus permanen di transaksi yang sama (`src/lib/dokumen/hapus-lampiran-batal.ts`, `lampiran_dibersihkan_alasan='DOKUMEN_DIBATALKAN'`). File yang gagal dihapus menggagalkan pembatalan.
- Penentu material/non-material satu-satunya: `isDokumenNonMaterial()` (`src/lib/dokumen/non-material.ts`).
- PPK menolak → `NEED_REVISION` dengan `revision_target='USER'`. PPSPM menolak → `NEED_REVISION` dengan `revision_target='PPK'`; PPK lalu mengajukan ulang (`RESUBMIT_PPK`) atau mengembalikan ke pegawai (`KEMBALIKAN`).
- **Non-material** (tanpa nominal): langsung `TERSIMPAN` oleh handler submit, tanpa PPK/PPSPM.
- `nominal_realisasi` khusus material dan terkunci setelah `COMPLETED`.
- Tidak ada status `ARCHIVED`. Setelah `COMPLETED`, dokumen diberkaskan.
- Validasi PPK dan persetujuan PPSPM adalah pemeriksaan kelengkapan elektronik yang **berjalan paralel dengan alur fisik**; tidak mengesahkan dokumen dan tidak menyetujui pembayaran. Jaga istilah ini di UI.

### Berkas arsip (`src/lib/constants/archive-status.ts`)

- `status_berkas`: `OPEN` → `CLOSED`. Tutup berkas wajib Nomor SPM dan masa simpan.
- `status_arsip` (setelah `CLOSED`): `AKTIF` → `USUL_MUSNAH` → `DIMUSNAHKAN`; usulan bisa dibatalkan ke `AKTIF`. `INAKTIF` ada di enum hanya demi kompatibilitas.
- Satu berkas per pasangan klasifikasi (cara pembayaran) dan tahun anggaran.
- `DIMUSNAHKAN` memblokir pratinjau, unduhan, ekspor ZIP, dan tautan untuk seluruh isi berkas. Metadata tetap ada.
- Sumber isi berkas: `WORKFLOW` (dokumen dari alur pengajuan) dan `MANUAL` (Penambahan Dokumen oleh Kepala Sub Bagian Umum, tabel `arsip.manual_arsip`).

### Laporan Kinerja

- Satu komponen (`MonitoringRealisasiView`, `scope="laporan_kinerja"`) di dua halaman: `/penanggung-jawab-kinerja/laporan-kinerja` (PJ Kinerja)
  dan `/pegawai/laporan/kinerja` (PJ Kegiatan dan Kepala Sub Bagian Umum). Yang boleh membukanya ditentukan **satu fungsi**,
  `bisaBukaLaporanKinerja()` di `src/lib/laporan/hak-laporan-kinerja.ts`, yang juga dipakai rute detail, lampiran, ZIP, dan tautannya.
- PJ Kegiatan punya saringan "Kegiatan yang saya pimpin" (`kegiatan=saya`, disaring di server). Saringan ini menggantikan halaman Laporan
  Kegiatan; alamat `/pegawai/laporan/kegiatan` dialihkan ke sana.
- Tombol Bagikan Tautan, Riwayat Tautan, dan Unduh ZIP ada di semua tingkat dan selalu memakai dokumen yang sedang tampil
  (`src/lib/laporan/lingkup-kinerja.ts`); server menyaring ulang ID-nya.
- `GET /api/laporan/kegiatan` dan ZIP-nya hanya melayani Monitoring Dokumen Tim (`scope=monitoring`; selain itu 400).

### Tautan Laporan (`src/lib/laporan/tautan-shared.ts`)

- "Bagikan Tautan" di Laporan Saya / Laporan Kinerja menyimpan snapshot daftar dokumen ke
  `app.laporan_tautan`. Akses dan labelnya: `LOGIN` = "DMS · Wajib login" (role apa pun), `PUBLIK` = "DMS · Tanpa login",
  `DRIVE` = "Google Drive" (folder berisi shortcut ke arsip; lihat §3A). Dua yang pertama hanya bisa dibuka dari jaringan kantor.
- **Tautan berkas** (sumber `BERKAS`, `laporan_tautan.berkas_id`): dibuat Kepala Sub Bagian Umum dari rincian berkas. Isinya **bukan snapshot**,
  melainkan isi berkas saat dibuka (`isi-tautan.ts`), jadi ikut bertambah selama berkas terbuka; tanpa batas jumlah, 50 dokumen per
  halaman dengan pencarian di server. Satu tautan aktif per berkas untuk tiap jenis akses (409 beserta tautannya bila sudah ada).
  "Unduh Semua" baru tersedia setelah berkas `CLOSED`. Setelah `DIMUSNAHKAN`, Link DMS masih menampilkan daftar tanpa file, sedangkan
  tautan `DRIVE`-nya berakhir di transaksi pemusnahan. Rute: `GET/POST /api/kasubag/berkas/$id/tautan` (`tautan-berkas.ts`); pembuatan
  dan pencabutannya dicatat di `arsip.berkas_arsip_activity` (`TAUTAN_BERKAS_DIBUAT`, `TAUTAN_BERKAS_DICABUT`).
- Siapa yang boleh mencabut, melihat rincian, mengatur email luar, dan mencoba lagi ditentukan **satu fungsi**, `bolehKelolaTautan()` di
  `hak-tautan.ts`: tautan laporan milik pembuatnya; tautan berkas **milik jabatan**, yaitu siapa pun yang saat ini Kepala Sub Bagian Umum.
- Sumber `LAPORAN_KEGIATAN` tidak bisa dibuat lagi. Tautan lamanya tetap berlaku dan tampil di Riwayat Tautan Laporan Kinerja.
- Tautan berlaku sampai dicabut pembuatnya (Riwayat Tautan) atau ADMIN. Isinya tetap dicek ulang terhadap status terkini saat dibuka.
- ADMIN → **Tautan Dibagikan** (`/admin/tautan`) memuat tautan aktif semua pengguna dengan penanda `Lewat 1 tahun` (> 365 hari) dan
  `Akun nonaktif` (pembuatnya). Penanda tidak mencabut apa pun. ADMIN tidak melihat daftar dokumen, link, atau token. Pencabutannya
  (`revokeTautanByAdmin`) memakai langkah yang sama dengan pembuat, ditambah audit `TAUTAN_DICABUT_ADMIN`.

---

## 3A. Google Drive (arsip kantor dan Tautan Laporan berakses `DRIVE`)

Modul `src/lib/google-drive/`. Spec: `docs/superpowers/specs/2026-12-13-arsip-drive-design.md`.

Setiap dokumen yang selesai, termasuk dokumen lama, otomatis disalin **satu kali** ke arsip di akun `AKTIF`, dan dihapus dari sana saat
dokumennya dikembalikan, dibatalkan, dibersihkan, dimusnahkan, atau dihapus. Isi Drive diperiksa setiap hari. Pegawai yang
mengonfirmasi email Google-nya di Profil bisa membuka seluruh arsip. Tautan `DRIVE` hanya folder berisi shortcut ke arsip itu.

> **Jangan menghubungkan akun Google asli di komputer pengembangan**: semua dokumen di basis datanya langsung terunggah ke sana
> dan pegawai yang emailnya terdaftar mendapat akses. Sebagian perilaku Google asli belum terbukti dan diuji lewat
> `docs/superpowers/plans/2026-12-13-arsip-drive/uji-terima.md`.

**Tabel** (skema `app`, migrasi `0024`, `0027`–`0029`):

| Tabel | Isi | Status |
|---|---|---|
| `google_drive_akun` | Akun Google yang dihubungkan ADMIN; refresh token terenkripsi AES-256-GCM (`DMS_DRIVE_TOKEN_KEY`), `NULL` setelah diputus | `AKTIF` (paling banyak satu) / `NONAKTIF` / `DIPUTUS`; `perlu_hubung_ulang_sejak` bila token ditolak |
| `drive_folder` | Folder buatan DMS per akun, dikenali lewat `kunci` (`kunci-folder.ts`: `AKAR`, `ARSIP`, `FUNGSI:…`, `KEGIATAN:…`, `PERIODE:…`, `DOKUMEN:…`, `MANUAL:…`, `KUMPULAN`, `TAUTAN:…`) | `selaras = false`: perlu disamakan; `drive_id` `NULL`: belum dibuat |
| `drive_arsip_dokumen`, `drive_arsip_file` | Satu dokumen (`DOKUMEN` atau `MANUAL_ARSIP`) dan file-filenya di arsip satu akun | dokumen: `MENUNGGU` → `LENGKAP` / `KOSONG` / `DIHAPUS` / `GAGAL`; file: `MENUNGGU` → `TERUNGGAH` / `TIDAK_TERSEDIA` |
| `drive_akses_pegawai` | Email Google yang dikonfirmasi pegawai sendiri; unik antarpegawai | `bisa_dibuka_pada`: pegawai sudah menjawab "Ya, bisa" |
| `drive_izin` | Pelihat yang diberikan DMS per folder | `AKTIF` / `DITOLAK` (bukan akun Google) |
| `laporan_tautan` (`drive_akun_id`, `drive_status`, `drive_folder_url`) | Tautan Drive | `MENUNGGU` → `MENGUNGGAH` ("Menyiapkan") → `SIAP` / `GAGAL`; setelah dicabut `MENGHAPUS` → `DIHAPUS` |
| `laporan_tautan_item` | Satu dokumen di satu tautan beserta shortcut-nya | `MENUNGGU` → `SIAP` / `DILEWATI` (beserta alasan) |
| `laporan_tautan_email` | Email di luar pegawai, maksimal 10 aktif per tautan | aktif selama `dicabut_pada` `NULL` |
| `drive_job` | Antrean: `SINKRON_DOKUMEN`, `SINKRON_FOLDER`, `SINKRON_IZIN`, `SINKRON_TAUTAN`, `HAPUS_TAUTAN`, `PERIKSA_ARSIP` (`HAPUS_FILE` hanya riwayat versi lama). `target_id` menunjuk dokumen arsip, folder, tautan, atau akun, tanpa FK | `MENUNGGU` → `PROSES` → `SELESAI` / `GAGAL` / `DIBATALKAN`; satu `MENUNGGU` per (akun, jenis, target); satu target tidak pernah `PROSES` di dua job |

**Arsip dokumen.** Susunan: `DMS Kepser/Arsip/<fungsi>/<kegiatan>/<periode>/<tanggal nama dokumen>/<lampiran>` (aturan nama di
`src/lib/susunan/nama-arsip.ts`). Yang seharusnya ada di Drive ditentukan **satu fungsi**, `putuskanKeadaanArsip()` di
`keadaan-arsip.ts`: dokumen `COMPLETED`/`TERSIMPAN` dan dokumen Kasubag berisi; status lain filenya dihapus tetapi foldernya tetap;
dibatalkan, dibersihkan, dimusnahkan, atau dihapus berarti foldernya dihapus permanen (audit `DRIVE_ARSIP_DIHAPUS`).
- Kode yang mengubah status, lampiran, atau nama dokumen memanggil `tandaiDokumenBerubah(tx, …)` di `tandai-perubahan.ts` **di dalam
  transaksinya, sesudah perubahannya ditulis**, lalu rutenya memanggil `triggerDriveRunner()` setelah commit. Ganti nama fungsi atau
  kegiatan memakai `tandaiFolderBergantiNama`. Tanpa akun Drive keduanya tidak melakukan apa-apa.
- Handler `SINKRON_DOKUMEN` dan `SINKRON_FOLDER` membaca keadaan terkini sendiri, jadi job ganda atau terlambat aman.
- **Pemeriksaan harian** (`PERIKSA_ARSIP`, `periksa-arsip.ts`) pukul 15.00 WIB: mengantrekan dokumen yang belum ada atau tertinggal,
  membandingkan seluruh isi Drive dengan catatan DMS, memperbaiki shortcut dan izin tautan, dan mengulang penghapusan folder tautan
  yang tertinggal. Pemeriksa hanya membaca Drive; perbaikannya dikerjakan handler lain.
  Jadwal yang terlewat dikerjakan saat server menyala; menghubungkan akun langsung memulai pemeriksaan.
- **Rem pengaman** (`rem-pengaman.ts`): bila yang hilang lebih dari 20 item **dan** lebih dari 10%, tidak ada yang dibuat ulang sampai
  ADMIN menekan **Buat ulang** (`perlu_tinjauan_sejak`).
- Akun `NONAKTIF` hanya menerima penghapusan dan pencabutan izin. Email yang pernah diputus memakai baris akun dan catatan foldernya yang lama.

**Akses ke arsip.** Siapa yang boleh membuka sebuah folder ditentukan **satu fungsi**, `emailSeharusnya()` di `email-akses.ts`:
folder akar untuk pegawai (akun aktif, bukan ADMIN, emailnya dikonfirmasi pemiliknya di Profil); folder tautan dan folder dokumennya
untuk email luar dari tautan Drive yang masih aktif. Handler `SINKRON_IZIN` (`sinkron-izin.ts`) menyamakan daftar Pelihat di Drive
dengannya dan **mencabut semua izin lain**, termasuk yang ditambahkan manual dan "siapa saja yang punya link".
- **Yang mengubah izin hanya akun robot** (service account, `robot.ts`, kuncinya di `DMS_DRIVE_ROBOT_KEY_FILE`). Akun kantor tetap memakai
  scope `drive.file`: dengan scope itu Google menolak memberi dan mencabut izin folder yang isinya banyak (403 `appNotAuthorizedToChild`,
  terbukti 14 Des 2026), walau isinya buatan DMS. Robot ber-scope penuh, tetapi hanya menjangkau folder yang dibagikan kepadanya. Jangan
  meminta scope `drive` untuk akun kantor, dan jangan membagikan folder lain ke robot.
- Folder `AKAR` dibagikan ke robot (Editor) tepat setelah dibuat, selagi masih kosong. Bila gagal atau foldernya sudah terisi, kartu ADMIN
  menampilkan langkah membagikannya manual (`ROBOT_PESAN` di `shared.ts`). Izin robot tidak pernah dicabut handler.
- Batas yang sama berlaku untuk menghapus folder; `deleteFile` mengosongkan isinya dari bawah lebih dulu. `FakeDrive` meniru batas izinnya.
- Pegawai: `GET /api/google-drive/arsip` (keadaan kartu, link hanya bila `SIAP`), `PUT …/arsip/email`, `POST …/arsip/bisa-dibuka`; ADMIN 403.
  Kepala Sub Bagian Umum boleh mengosongkan email karena memegang akun kantor. Audit `EMAIL_DRIVE_DIUBAH`.
- ADMIN tidak bisa mengisi atau mengubah email pengguna: API pengguna menolak `email` dengan 400.
- Nonaktif, aktif lagi, atau ganti peran memanggil `tandaiAksesPenggunaBerubah` di transaksinya (pencabutan prioritas 0).
- Pemeriksaan harian selalu menyamakan folder akar, dan mengantrekan folder atau file lain yang punya izin tidak dikenal.
- Log tidak pernah memuat email.

**Tautan `DRIVE`.** Folder `DMS Kepser/Kumpulan Tautan/<judul> (<tanggal>)/<fungsi>/<kegiatan>/` berisi shortcut ke folder dokumen di
arsip; tidak ada file yang diunggah dua kali.
- Pembuatnya harus sudah mengonfirmasi email (409 `EMAIL_BELUM_DIKONFIRMASI`; Kepala Sub Bagian Umum dilewati). Tautan, item, email luar, dan
  job-nya lahir dalam satu transaksi (`tautan-arsip.ts`).
- `SINKRON_TAUTAN` (`sinkron-tautan.ts`) menunggu dokumen yang belum ada di arsip. Dokumen yang tidak bisa dibagikan menjadi `DILEWATI`.
- Tautan berkas: foldernya `Berkas <cara pembayaran> - TA <tahun>` tanpa tanggal. Kode yang memasukkan dokumen ke berkas (klasifikasi,
  Penambahan Dokumen Kasubag, `POST …/berkas/$id/items`) memanggil `dokumenMasukBerkas(tx, …)` di `google-drive/tautan-berkas.ts` **di dalam
  transaksinya**, supaya shortcut dan akses email luar ikut bertambah. Yang terlewat dikejar `SINKRON_TAUTAN` dan pemeriksaan harian.
  Setelah akun Drive diganti, tautan lama tidak menerima dokumen baru; cabut lalu buat lagi.
- Email luar hanya bisa membuka dokumen di tautannya. Haknya adalah gabungan **semua** tautan aktif yang memuat dokumen itu, jadi
  mencabut satu tautan tidak memutus akses lewat tautan lain (`email-tautan.ts`). Audit `TAUTAN_EMAIL_DITAMBAHKAN` / `TAUTAN_EMAIL_DICABUT`.
- Mencabut (`cabutTautanDrive`, dipakai pengelola dan ADMIN) menghapus folder kumpulannya (`HAPUS_TAUTAN`) dan akses email luarnya. Arsip
  tidak disentuh. Job hapus yang `GAGAL` tampil di ADMIN → Pengaturan → "Perlu dihapus manual di Drive".
- `/tautan/<token>`, pratinjau/unduh, ekspor ZIP, dan `/lampiran/...` menjawab 404 identik untuk tautan `DRIVE`. Riwayat mengembalikan
  `path: null`. Rincian (`GET /api/laporan/tautan/$id`, link per dokumen, 100 per halaman), email luar, dan **Coba lagi** hanya untuk pembuatnya; selain itu 404.
- Respons API tidak pernah memuat token Google, client secret, atau ID Drive sebagai field; link folder hanya dikirim ke yang berhak
  membukanya. ADMIN melihat judul, email luar, dan jumlah, tidak pernah nama dokumen.

**Runner.** Single-flight di proses server, dipicu oleh: buat/cabut/coba lagi tautan `DRIVE` dan email luarnya, GET riwayat, setiap aksi yang
memanggil `tandaiDokumenBerubah` atau `tandaiAksesPenggunaBerubah`, email arsip pegawai, hubungkan akun, aksi arsip ADMIN, saat server menyala
(plugin Nitro `src/server/plugins/drive-runner.ts`, didaftarkan di `vite.config.ts`), plus timer ke jadwal job berikutnya (maks 1 jam).
Satu putaran ≤ 5 menit. Saat server mati atau sebagai penjadwal: `pnpm drive:sync` (Windows Task Scheduler). Jeda coba ulang `SEMENTARA`:
1 m, 5 m, 15 m, 1 j, 3 j, 6 j, 12 j, 24 j → `GAGAL`. `TOKEN_TIDAK_VALID` menjeda job sampai akun dihubungkan ulang.

**Akun (ADMIN → Pengaturan).** Kartu "Arsip dokumen" menampilkan jumlah dan hasil pemeriksaan terakhir saja, dengan aksi **Periksa
sekarang**, **Coba lagi**, dan **Buat ulang** (`POST /api/admin/google-drive/arsip`, `arsip-admin.ts`). Hubungkan / Ganti akun / Hubungkan ulang lewat alur salin-tempel: tab login Google →
setelah Izinkan, tab gagal memuat `http://127.0.0.1:53682/...` (normal) → alamat itu ditempel ke DMS. Scope hanya
`drive.file`. Putuskan mencabut token (best effort) dan menggagalkan job akun itu (`AKUN_DIPUTUS`). Aksi Drive tidak
memaksa logout seperti simpan tema/identitas.

---

## 4. Invariant Arsitektur

1. **FSM satu-satunya jalan perubahan status dokumen material.** Update status selalu bersyarat pada status lama dan dalam satu transaksi dengan insert log (lihat skill `db-fsm-guard`).
2. **Riwayat aktivitas append-only.** `dokumen.log_aktivitas`, `arsip.berkas_arsip_activity`, `audit.audit_log`: hanya `INSERT`. Pengecualian sempit: hapus permanen dokumen non-material `TERSIMPAN` ikut menghapus log-nya lewat cascade.
3. **Server yang menentukan hak akses.** Menyembunyikan menu hanya kenyamanan. Setiap rute API memeriksa same-origin (metode tidak aman), sesi, dan peran. `dms_active_role` bukan bukti otorisasi.
4. **Zod di setiap batas.** Body, parameter, dan payload divalidasi sebelum menyentuh DB (`src/lib/schemas/`).
5. **Tanpa string ajaib.** Path rute di `src/lib/constants/routes.ts`, peran di `roles.ts`, status di `document-status.ts` dan `archive-status.ts`.
6. **Rahasia hanya di env.** Jangan menulis atau mencetak isi `.env`, `DATABASE_URL`, hash kata sandi, token sesi, token file, token tautan, atau path fisik penyimpanan.
7. **File tidak pernah dilayani statis.** Semua pratinjau/unduhan lewat rute API yang memeriksa ulang hak akses dan status terkini; cegah path traversal.
8. **Perubahan skema lewat Drizzle.** Ubah `src/db/schema/**` → `pnpm db:local:generate` → baca SQL → `pnpm db:local:migrate`. Jangan `drizzle-kit push`, jangan mengedit migrasi lama.
   Catatan: migrasi `0001`–`0029` ditulis tangan dan didaftarkan manual di `drizzle/meta/_journal.json`; snapshot meta
   hanya sampai `0000`, sehingga `db:local:generate` belum bisa dipakai sampai snapshot diperbaiki. Migrasi baru ditulis
   tangan dengan pola idempoten yang sama (`IF NOT EXISTS`, blok `DO $$`).

---

## 5. Batas Beban (KNF-03)

| Batas | Nilai | Lokasi |
|---|---|---|
| Ukuran unggahan per file | 5 MB | `src/lib/upload/document-upload-policy.ts` |
| Ekspor ZIP | 500 dokumen dan 2 GB per ZIP; selebihnya dibagi per triwulan, per fungsi, lalu bernomor. Maks 2.000 dokumen sekali ekspor | `src/lib/export/bagian-zip.ts`, `src/lib/schemas/export.ts` |
| Tautan | Laporan: `LOGIN` dan `PUBLIK` 500 dokumen; `DRIVE` 2.000 per daftar. Berkas: tanpa batas, 50 per halaman | `src/lib/laporan/tautan-shared.ts`, `src/lib/schemas/tautan.ts` |
| Email luar per tautan `DRIVE` | 10 | `src/lib/google-drive/shared.ts` |
| Pembersihan per batch | 200 dokumen | `src/lib/dokumen/pembersihan.ts` |
| Lampiran per dokumen di Penambahan Dokumen (PJ Kegiatan dan Kepala Sub Bagian Umum) | 1–20 file; pengajuan biasa tanpa batas | `src/lib/upload/document-upload-policy.ts` |
| Catatan penolakan dan pengembalian, alasan pembatalan | ≥ 10 karakter | `src/lib/schemas/dokumen.ts` |
| Lampiran disalin ke Google Drive | ≤ 5 MB per file (mengikuti batas unggah) | `document-upload-policy.ts` |
| Putaran runner Drive | ≤ 5 menit per putaran | `src/lib/google-drive/runner.ts` |

Ekspor ZIP hanya membungkus file yang sudah boleh dibuka peminta satu per satu, dan `DAFTAR_ISI.txt` tidak memuat path penyimpanan.
Semua endpoint ekspor memakai `src/lib/export/unduh-zip.ts`: `POST ?mode=rencana` → `POST ?mode=ticket` untuk satu bagian → `GET ?ticket=`.
Hak akses dan status diperiksa ulang di setiap langkah.

---

## 6. Peta Kode

```text
src/routes/<peran>/...            halaman per peran (pegawai, ppk, ppspm, kasubag, penanggung-jawab-kinerja, admin.*)
src/routes/api/...                rute API (pola: same-origin -> sesi -> peran -> Zod -> DB)
src/routes/tautan.$token.tsx      halaman tautan laporan (LOGIN/PUBLIK; DRIVE selalu 404)
src/routes/api/laporan/tautan*.ts rute buat/riwayat/rincian/email luar/cabut/coba lagi tautan laporan
src/routes/admin.tautan.tsx, src/routes/api/admin/tautan*  ADMIN: Tautan Dibagikan
src/routes/api/google-drive/status.ts, src/routes/api/admin/google-drive/*  status Drive + aksi akun ADMIN
src/lib/google-drive/             config, token-crypto, oauth, akun, drive-client (satu-satunya pemanggil Google), jobs, runner,
                                  tandai-perubahan (pemicu), keadaan-arsip (aturan), sinkron-dokumen, sinkron-folder, folder-arsip,
                                  email-akses (siapa yang boleh, keadaan kartu), sinkron-izin (Pelihat di Drive), robot (akun pengatur izin),
                                  tautan-arsip (buat dan cabut tautan), tautan-berkas (isi berkas bertambah, pemusnahan), sinkron-tautan, hapus-tautan, email-tautan, rincian-tautan,
                                  periksa-arsip (pemeriksaan harian), rem-pengaman, jadwal-pemeriksaan, arsip-admin (kartu ADMIN)
src/routes/api/google-drive/arsip/  akses arsip milik pegawai; layar: dashboard/KartuArsipDrive.tsx, profile/EmailArsipSection.tsx
src/server/plugins/drive-runner.ts  menyalakan runner Drive saat server menyala
src/components/laporan/BagikanTautan.tsx, RiwayatTautanDialog.tsx, RincianTautanDrive.tsx, EmailLuarTautan.tsx, PilihanAkses.tsx  UI tautan laporan
src/components/arsip/TautanBerkas.tsx (rincian berkas), src/components/laporan/IsiTautanBerkas.tsx (halaman tautan)  UI tautan berkas
src/components/admin/GoogleDriveSettings.tsx, ArsipDriveCard.tsx, RobotDrive.tsx  UI pengaturan Drive
src/scripts/drive-sync.ts         `pnpm drive:sync` (satu putaran antrean Drive)
src/lib/fsm.ts                    transisi status dokumen
src/lib/auth/                     sesi, kata sandi, rate limit login, resolusi peran
src/lib/security/same-origin.ts   pemeriksaan Origin/Referer
src/lib/guards.ts                 guard rute klien (kenyamanan, bukan keamanan)
src/lib/storage/                  unggah, pindah, hapus, akses file bertoken
src/lib/archive/                  berkas arsip, klasifikasi, pemusnahan fisik
src/lib/laporan/                  laporan, periode, tautan laporan dan berkas (hak-tautan, isi-tautan, tautan-berkas), hak-laporan-kinerja
src/components/kinerja/           Laporan Kinerja dan Nominal Realisasi: MonitoringRealisasiView (tingkat), DaftarDokumenKegiatan (dokumen),
                                  FilterLanjutanDokumen, SaringanKegiatan, AksiLaporanKinerja (tautan dan ZIP)
src/lib/susunan/                  aturan nama dan susunan folder arsip (murni; dipakai ZIP)
src/lib/export/document-zip.ts    satu-satunya perakit ZIP (bagian-zip.ts pembagi, unduh-zip.ts alur unduh)
src/lib/dokumen/                  submit, penambahan PJ Kegiatan, revisi, pembersihan, konflik transisi
src/db/schema/                    skema Drizzle: auth, master, dokumen, arsip, audit, app
src/config/navigation.ts          menu per peran
src/components/layout/AppLayout.tsx  bootstrap auth klien
```

Dokumen pendukung: `docs/peta-halaman-dan-komponen.md`, `docs/routing-sop.md`,
`docs/skripsi/penjelasan-proyek-aplikasi.md`, `docs/skripsi/rancangan-erd.md`,
`docs/skripsi/rancangan-behavioral-state-diagram.md`, `docs/best-practices/`.

---

## 7. Saat Mengubah Sesuatu

- **Skema DB** → Drizzle + migrasi baru + Zod + helper/API + `docs/skripsi/rancangan-erd.md`.
- **Status atau aksi** → constants, types, `fsm.ts`, `tests/fsm.test.ts`, badge/filter, file ini.
- **Rute** → `routes.ts`, `navigation.ts`; `src/routeTree.gen.ts` dibuat ulang otomatis oleh `pnpm dev`/`pnpm build`, jangan diedit manual.
- **Hak akses** → periksa rute API terkait dan `document-file-access.ts`, lalu tambah tes negatif (`401`/`403`).
- **Pengguna (aktif/nonaktif, peran)** → panggil `tandaiAksesPenggunaBerubah` di transaksi yang sama dan `triggerDriveRunner()` setelah commit.
- **Dokumen masuk berkas** → panggil `dokumenMasukBerkas` di transaksi yang sama dan `triggerDriveRunner()` setelah commit (§3A).
- **File/penyimpanan** → tetap lewat `src/lib/storage/*`, cek `DIMUSNAHKAN`, jangan bocorkan path/token.
- **Status, lampiran, nama, tanggal, atau penghapusan dokumen** (termasuk dokumen Kasubag) → panggil `tandaiDokumenBerubah` di transaksi
  yang sama dan `triggerDriveRunner()` setelah commit (§3A), lalu tambah aksinya di `tests/integration/arsip-drive-pemicu.test.ts`.

---

## 8. Berkas dan Perintah yang Dilindungi

- Jangan mengubah `.env`, `.env.migration`, `src/routeTree.gen.ts`.
- Jangan mengubah `package.json`/`pnpm-lock.yaml` kecuali memang menambah atau menghapus paket atas permintaan.
- Jangan menjalankan backup/restore, pembersihan penyimpanan destruktif, atau reset DB tanpa diminta.
- Di PowerShell, kutip path yang memuat `$`, misalnya `'src/routes/api/dokumen/$id/submit.ts'`.

---

## 9. Tes

- Mulai dari tes terkecil yang relevan; sebutkan bila tes tidak dijalankan.
- FSM: `pnpm test tests/fsm.test.ts`. Unit: `pnpm test`. Integrasi: `pnpm test:integration` (butuh PostgreSQL lokal; membuat basis data
  sementara sendiri lalu menghapusnya, basis data pengembangan tidak disentuh). E2E: `npx playwright test`. Tipe: `pnpm typecheck`.
- E2E terisolasi: `npx tsx tests/e2e/jalankan-terisolasi.ts` (semua alur), atau dengan nama alur `pj-kegiatan` / `arsip-drive` / `tautan-berkas`. Skrip ini
  membuat basis data, folder penyimpanan, dan server (port 3100) sementara lalu menghapusnya lagi; basis data pengembangan tidak
  disentuh. Google Drive-nya tiruan (`google-tiruan.ts`), jadi tidak ada permintaan ke Google. Spec E2E lain sudah usang (login email).
- Detail pola tes: skill `webapp-testing` dan `tests/TEST-CLASSIFICATION.md`.

---

## 10. Commit dan Repository

- Jangan commit kecuali diminta pemilik repo, atau rencana `deep-implement` yang sedang dijalankan memerintahkan commit per section.
- Repo ini privat untuk pengembangan lanjutan (salinan repo skripsi `skripsi-222212554`, yang sudah dikumpulkan dan tidak boleh diubah). Kontribusi Claude dan atribusinya diperbolehkan.
- `CLAUDE.md`, `AGENTS.md`, `.claude/`, dan `docs/` di-commit. `graphify-out/`, `storage/`, `.env*` (kecuali `*.example`), dan `ngrok/*.yml` tidak.
- Hindari `git add -A`; tambahkan file yang memang berubah. Sebelum push periksa `git status --short` dan `git diff --stat`.

---

## 11. Batasan yang Diketahui (bahan pengembangan berikutnya)

- Komunikasi masih HTTP di jaringan lokal; HTTPS + cookie `Secure` adalah target pemasangan di server satuan kerja.
- Rate limit login hanya di memori proses.
- Tautan laporan tanpa masa berlaku, token tidak di-hash, pembuka tautan `PUBLIK` tidak tercatat identitasnya.
- Google Drive:
  - Link Drive masih bisa dibuka sampai job hapus atau pencabutan izin berhasil (mis. saat internet putus atau akun perlu dihubungkan ulang).
  - File yang sudah diunduh dari Drive tidak bisa ditarik kembali.
  - Siapa pun yang memegang file kunci robot bisa membaca dan mengubah isi folder `DMS Kepser` (bukan isi lain akun kantor).
  - Sebagian perilaku Google dan Nitro belum terbukti dengan akun asli (`docs/superpowers/plans/2026-12-13-arsip-drive/uji-terima.md`).
  - Pembuka link Drive tidak tercatat; hitungan "dibuka N×" tidak ada untuk tautan DRIVE.
  - OAuth client mode *Testing* di Google Cloud membuat refresh token kedaluwarsa 7 hari (akun perlu dihubungkan ulang);
    publikasikan aplikasi OAuth untuk pemakaian tetap.
  - State OAuth (PKCE) disimpan di memori proses (TTL 10 menit): restart server di tengah alur hubungkan → ulangi dari langkah 1.
  - GET Riwayat Tautan memicu runner setiap kali dipanggil, termasuk tiap polling 3/5 detik dari dialog yang terbuka
    (single-flight dan no-op tanpa env, tetapi tetap satu kueri antrean per polling).
  - Akun aktif bisa berganti di antara cek ketersediaan dan insert tautan DRIVE; tautan lalu memakai akun yang kini
    `NONAKTIF` (token tetap ada, runner tetap memprosesnya).
  - `tokens.scope` pada consent granular baru terverifikasi dari sumber/dokumentasi, belum dengan login nyata
    (checklist uji terima manual).
  - Mengganti `DMS_DRIVE_TOKEN_KEY` membuat semua akun perlu dihubungkan ulang.
- Saran pengembangan dari skripsi: integrasi BackOffice BPS dan SINERGI, pengaitan dokumen dengan indikator kinerja dan rencana tindak lanjut, peluncur (batch/shortcut) untuk menyalakan DB dan aplikasi.
