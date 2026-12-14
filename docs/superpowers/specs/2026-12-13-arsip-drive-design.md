# Spec A: Arsip Kantor di Google Drive, Tautan Baru, dan Susunan ZIP

Tanggal: 2026-12-13. Status: menunggu tinjauan pemilik repo.

Spec terkait, dikerjakan berurutan sesudah ini:
- B: `2026-12-13-laporan-kinerja-gabungan-design.md`
- C: `2026-12-13-tautan-berkas-design.md`

Spec ini **menggantikan** K1, K2, dan bagian 8–10 dari `2026-10-22-tautan-google-drive-design.md` (salinan per tautan dan
izin "siapa saja yang punya link"). Alur OAuth, enkripsi token, dan pengelolaan akun di spec lama tetap berlaku.

## 1. Latar dan tujuan

Saat ini setiap tautan Google Drive menyalin ulang filenya ke folder sendiri yang rata, dan siapa saja yang memegang link
bisa membukanya. Klien menginginkan satu tempat penyimpanan terpusat yang rapi, mudah dicari, dan bisa dibuka pegawai.

Tujuan:
1. Setiap dokumen yang `COMPLETED` atau `TERSIMPAN` otomatis punya **satu** salinan di Drive kantor, di susunan folder yang rapi.
2. Tautan Google Drive hanya memakai salinan itu: ada link per dokumen dan satu link folder, tanpa menggandakan file.
3. Yang bisa membuka hanya orang yang ditentukan: pegawai, dan email luar yang ditambahkan pembuat tautan.
4. ZIP memakai susunan folder yang sama.

Di luar cakupan: susunan penyimpanan lokal di server (tetap acak), OneDrive, sinkron dari Drive ke DMS, Laporan Kinerja
(spec B), dan tautan berkas (spec C).

## 2. Keputusan

| # | Keputusan | Alasan |
|---|---|---|
| K1 | Satu salinan per dokumen di `Arsip`; tautan berisi **shortcut** | Tidak ada file ganda; perbaikan dokumen cukup di satu tempat |
| K2 | Sinkron satu arah, DMS → Drive | File di server tetap sumber utama |
| K3 | Link dokumen = link **folder** dokumen | Link tetap walau isinya berganti saat dokumen diperbaiki |
| K4 | Susunan `Fungsi/Kegiatan/<tahun> Triwulan <n>/<tanggal> <nama>`; triwulan dari **tanggal dokumen** | Permintaan pemilik repo; tahun di depan |
| K5 | Semua pegawai aktif selain ADMIN menjadi Pelihat di folder `DMS Kepser`, dengan email Google masing-masing | Password akun kantor tidak dibagikan; akses bisa dicabut per orang |
| K6 | Email diisi sendiri di Profil dan langsung berlaku setelah dikonfirmasi; tanpa kode verifikasi | Permintaan pemilik repo; diganti dengan peringatan dan cek buka |
| K7 | Tidak ada izin "siapa saja yang punya link" di Drive | Dokumen negara |
| K8 | Email luar (Pelihat) paling banyak 10 per tautan | Izin diberikan satu per satu untuk tiap dokumen |
| K9 | Mencabut tautan tidak menghapus file di arsip | Arsip milik kantor, bukan milik tautan |
| K10 | Dokumen dibersihkan, dimusnahkan, dibatalkan, atau dihapus permanen → **folder dan file** di Drive dihapus permanen | Aturan pemusnahan; folder kosong tidak menumpuk |
| K11 | Pemeriksaan harian pukul 15.00 WIB memulihkan yang berubah tanpa lewat DMS | Pengaman salah hapus |
| K12 | Tautan `LOGIN`, `PUBLIK`, dan `DRIVE` dipertahankan; hanya labelnya yang diganti | Kode, data, dan tautan DMS lama tetap berlaku |
| K13 | Tautan Drive lama dicabut semua sebelum versi ini dipasang | Semuanya masih percobaan; tidak ada lagi link publik dan kode lama bisa dihapus |
| K14 | Tautan dari akun nonaktif dibiarkan hidup; ADMIN bisa melihat dan mencabutnya | Link di KIPAPP tidak mati; tetap ada yang bisa membereskan |

Alternatif yang ditolak: menyalin file per tautan (cara lama, file ganda) dan membagikan password akun kantor ke semua
pegawai (siapa pun bisa menghapus dan tidak bisa dicabut per orang).

## 3. Susunan folder dan nama

```text
DMS Kepser/                                   ← pegawai = Pelihat di sini
├─ Arsip/
│  └─ Fungsi Sosial/
│     └─ Susenas/
│        └─ 2026 Triwulan 1/
│           └─ 2026-02-10 Translok Budi/      ← link dokumen
│              ├─ Surat Tugas.pdf
│              └─ Kuitansi.pdf
└─ Kumpulan Tautan/
   └─ Laporan Kinerja TW 1 (2026-04-05)/      ← link tautan
      └─ Fungsi Sosial/
         └─ Susenas/
            └─ → 2026-02-10 Translok Budi     ← shortcut
```

Semua aturan nama ada di satu modul murni, `src/lib/susunan/nama-arsip.ts`, yang dipakai Drive dan ZIP.

| Bagian | Isi | Maks. karakter |
|---|---|---|
| Fungsi | nama fungsi milik dokumen | 25 |
| Kegiatan | nama kegiatan milik dokumen | 35 |
| Periode | `<tahun> Triwulan <1-4>` dari tanggal dokumen | 15 |
| Dokumen | `<YYYY-MM-DD> <nama>` | 50 |
| File | `<nama lampiran>.<ekstensi>` | 50, termasuk ekstensi |
| Nama berkas ZIP | lihat bagian 10 | 35 |

Totalnya sekitar 179 karakter. Ditambah folder unduhan Windows yang umum, path tetap di bawah batas 260.

Aturan nama:
- **Nama dokumen** = `judul`. Untuk jalur `PENGAJUAN`, kemunculan **terakhir** ` <tahun> ` di judul dibuang, karena tahun sudah
  ada di tanggal. Contoh: `Translok 2026 Budi` → `Translok Budi`. Dokumen Kasubag memakai `manual_arsip.nama`.
- **Nama file** = `lampiran.nama` (dokumen alur) atau `judul_lampiran` (dokumen Kasubag). Ekstensi dari file aslinya.
- Karakter `/ \ : * ? " < > |` dan karakter kontrol diganti `-`; spasi ganda dirapatkan; titik dan spasi di ujung dibuang;
  nama khusus Windows (`CON`, `NUL`, `COM1`, dst.) diberi akhiran `_`. Nama yang menjadi kosong memakai `Dokumen`/`Lampiran`.
- Pemotongan per karakter utuh (code point), sebisa mungkin di batas kata. Ekstensi tidak pernah terpotong.
- Nama sama di folder yang sama mendapat ` (2)`, ` (3)`. Perbandingan **tidak membedakan huruf besar/kecil**, karena Windows
  menganggapnya sama. Akhiran ikut dihitung dalam batas panjang.
- Nomor `(2)` di ZIP bisa berbeda dari Drive, karena ZIP hanya melihat dokumen yang diunduh.

Nama file unduhan satuan di DMS (`buildDokumenFilename`) **tidak berubah**: di sana nama file harus bisa berdiri sendiri.

Bila `tanggal` dokumen lama tidak terbaca sebagai `YYYY-MM-DD` (kolomnya teks), periodenya `Tanpa Tanggal` dan nama foldernya hanya
nama dokumen.

Dokumen tanpa fungsi atau kegiatan tidak ada: keduanya `NOT NULL` di `dokumen_transaksi` dan `manual_arsip`. Fungsi dan
kegiatan diambil dari baris **dokumennya**, jadi memindahkan kegiatan ke fungsi lain di data master tidak memindahkan arsip lama.

## 4. Perilaku arsip

| Kejadian di DMS | Di Drive | Link dokumen |
|---|---|---|
| Disetujui PPSPM; non-material disimpan; ditambahkan PJ Kegiatan; ditambahkan Kasubag | Folder dibuat, file diunggah | Baru |
| Dokumen PJ Kegiatan dikembalikan | File dihapus, folder tetap | Tetap |
| Dikirim ulang | File baru masuk ke folder yang sama | Tetap |
| Dokumen `TERSIMPAN` diedit pemiliknya; metadata dokumen Kasubag diubah | File dan nama disesuaikan; pindah folder bila fungsi, kegiatan, atau triwulan berubah | Tetap |
| Nama fungsi/kegiatan diganti ADMIN | Nama folder ikut berganti | Tetap |
| Dibersihkan, berkas dimusnahkan, dibatalkan, dihapus permanen | Folder dan file dihapus permanen; shortcut yang menunjuknya ikut dihapus | Mati |

Cara kerjanya **menyamakan keadaan**, bukan menjalankan perintah per kejadian. Satu fungsi,
`keadaanArsipSeharusnya(sumber, id)`, membaca database dan menjawab salah satu:
- `BERISI` (lokasi, nama, daftar file): `COMPLETED`/`TERSIMPAN` atau dokumen Kasubag di berkas, lampiran belum dibersihkan,
  berkasnya tidak `DIMUSNAHKAN`.
- `KOSONG`: masih ada tetapi belum final lagi (`NEED_REVISION`), **hanya** bila sudah pernah punya folder.
- `TIDAK_ADA` (alasan): dibersihkan, dimusnahkan, dibatalkan, atau barisnya sudah tidak ada.

Pemicu cukup menandai "dokumen ini berubah" di transaksi yang sama dengan perubahannya. Handler lalu menyamakan Drive dengan
keadaan **terkini**. Pemicu ganda, pemicu terlambat, atau job yang diulang aman karena hasil akhirnya sama.

Aturan tambahan:
- Perubahan status dokumen **tidak pernah** gagal karena Drive. Dokumen baru hanya diantrekan ke akun `AKTIF`. Perubahan pada dokumen
  yang sudah punya baris arsip diantrekan ke semua akun yang belum `DIPUTUS`, supaya pemusnahan juga menghapus salinan di akun lama.
  Tanpa akun yang bisa dipakai, pemicu tidak melakukan apa-apa; yang terlewat dikejar pemeriksaan (bagian 7).
- File yang hilang di server atau lebih dari 5 MB ditandai `TIDAK_TERSEDIA`, dihitung di ringkasan ADMIN, dan tidak
  menggagalkan file lain.
- Folder fungsi, kegiatan, dan periode yang menjadi kosong dibiarkan.

## 5. Basis data

Migrasi ditulis tangan, idempoten, dan didaftarkan di `drizzle/meta/_journal.json`. Skill `db-fsm-guard` wajib dibaca dulu.

### 5.1 Migrasi `0027_arsip_drive`

**Penjaga di awal.** Migrasi berhenti dengan pesan jelas bila masih ada tautan `DRIVE` dengan `revoked_at IS NULL`, atau job
`HAPUS_*` berstatus `MENUNGGU`/`PROSES` milik akun yang belum `DIPUTUS`. Pesannya meminta pemilik mencabut tautan Drive lewat
Riwayat Tautan di versi lama dan menunggu penghapusannya selesai. Penjaga ini juga berlaku di basis data pengembangan.

Tabel baru di skema `app`:

| Tabel | Kolom utama | Catatan |
|---|---|---|
| `drive_folder` | `id`, `akun_id`, `kunci`, `induk_id`, `nama`, `drive_id`, `url`, `selaras`, `dicoba_pada`, `dibuat_ulang_pada` | Semua folder buatan DMS. Unik `(akun_id, kunci)` |
| `drive_arsip_dokumen` | `id`, `akun_id`, `sumber` (`DOKUMEN`/`MANUAL_ARSIP`), `sumber_id`, `folder_id`, `status`, `alasan_hapus`, `diperbarui_pada` | Unik `(akun_id, sumber, sumber_id)`. `sumber_id` **tanpa FK**: baris harus bertahan setelah dokumen dihapus permanen |
| `drive_arsip_file` | `id`, `arsip_dokumen_id`, `sumber_kunci`, `nama_file`, `content_type`, `ukuran`, `md5`, `drive_file_id`, `status`, `selaras`, `dicoba_pada`, `diunggah_pada` | Unik `(arsip_dokumen_id, sumber_kunci)` |
| `drive_izin` | `id`, `folder_id`, `email`, `user_id` (null untuk email luar), `permission_id`, `status`, `diberikan_pada` | Unik `(folder_id, email)`. Izin yang nyata di Drive |
| `drive_akses_pegawai` | `user_id` (PK), `email`, `dikonfirmasi_pada`, `bisa_dibuka_pada` | Unik `lower(email)` |
| `laporan_tautan_item` | `id`, `tautan_id`, `arsip_dokumen_id`, `folder_id`, `shortcut_drive_id`, `target_drive_id`, `status`, `alasan`, `urutan` | Unik `(tautan_id, arsip_dokumen_id)`. Hanya untuk akses `DRIVE` |
| `laporan_tautan_email` | `id`, `tautan_id`, `email`, `ditambahkan_oleh`, `ditambahkan_pada`, `dicabut_oleh`, `dicabut_pada` | Unik `(tautan_id, email)` selama `dicabut_pada IS NULL` |

- `drive_folder.kunci`: `AKAR`, `ARSIP`, `KUMPULAN`, `FUNGSI:<f>`, `KEGIATAN:<f>:<k>`, `PERIODE:<f>:<k>:<tahun>-<tw>`,
  `DOKUMEN:<id>`, `MANUAL:<id>`, `TAUTAN:<t>`, `TAUTAN:<t>:<f>`, `TAUTAN:<t>:<f>:<k>`.
- Nama kembar dicegah handler saat memilih nama, bukan oleh indeks unik: dua fungsi yang bertukar nama akan melanggar indeks di
  tengah jalan. Google Drive sendiri mengizinkan nama kembar, jadi nama yang sempat kembar tidak menggagalkan apa pun.
- `selaras = false` berarti nama, lokasi, atau keadaan Sampah di Drive perlu disamakan.
- `drive_arsip_file.sumber_kunci`: path logis lampiran (dokumen alur) atau ID lampiran (dokumen Kasubag). Path logis berganti
  setiap kali file diganti, sehingga penggantian file di urutan yang sama tetap terdeteksi. Nilai ini tidak pernah keluar lewat
  API atau log.

| Kolom status | Nilai |
|---|---|
| `drive_arsip_dokumen.status` | `MENUNGGU` → `LENGKAP` / `KOSONG` / `DIHAPUS`; `GAGAL` |
| `drive_arsip_file.status` | `MENUNGGU` → `TERUNGGAH` / `TIDAK_TERSEDIA`; baris dihapus setelah filenya dihapus di Drive |
| `drive_izin.status` | `MENUNGGU` → `AKTIF` / `DITOLAK`; baris dihapus setelah izinnya dicabut di Drive |
| `laporan_tautan_item.status` | `MENUNGGU` → `SIAP` / `DILEWATI` (dengan `alasan`) |

Perubahan tabel yang ada:
- `drive_job`: tambah `target_id uuid NOT NULL` (diisi dari `tautan_id` untuk baris lama, tanpa FK), `tautan_id` boleh `NULL`.
  Unik `(akun_id, jenis, target_id)` selama `MENUNGGU`. Nilai `jenis` ditambah: `SINKRON_DOKUMEN`, `SINKRON_FOLDER`,
  `SINKRON_IZIN`, `PERIKSA_ARSIP`. Nilai lama tetap sah untuk riwayat. `galat_kategori` ditambah `EMAIL_DITOLAK`.
- `google_drive_akun`: tambah `pemeriksaan_terakhir_pada`, `pemeriksaan_ringkasan jsonb`, `perlu_tinjauan_sejak`. Nilai
  `root_folder_id` disalin menjadi baris `drive_folder` berkunci `AKAR`, yang kemudian menjadi satu-satunya acuan.
- `audit.audit_log`: `entity_type` ditambah `PENGGUNA`. `aksi` ditambah `EMAIL_DRIVE_DIUBAH`, `TAUTAN_EMAIL_DITAMBAHKAN`,
  `TAUTAN_EMAIL_DICABUT`, `TAUTAN_DICABUT_ADMIN`, `DRIVE_ARSIP_DIHAPUS`.

### 5.2 Migrasi `0028_hapus_salinan_tautan_lama`

Dijalankan di bagian terakhir (A8), setelah versi baru terbukti jalan. Menghapus tabel `laporan_tautan_drive_file`, kolom
`drive_job.tautan_id`, `google_drive_akun.root_folder_id`, dan kolom `laporan_tautan` yang tidak dipakai lagi:
`drive_folder_id`, `drive_daftar_isi_file_id`, `drive_folder_dicoba_pada`, `drive_dokumen_dilewati`. Pemilik mencadangkan
database lebih dulu. Penjaga: berhenti bila masih ada baris file `MENUNGGU`, `TERUNGGAH`, atau `MENGHAPUS` yang tautannya belum
dicabut.

## 6. Antrean dan handler

Runner yang ada (`runner.ts`, satu loop per proses) tetap dipakai.

| Job | Target | Tugas | Prioritas |
|---|---|---|---|
| `SINKRON_DOKUMEN` | `drive_arsip_dokumen` | Menyamakan folder dan file satu dokumen | 0 hapus; 5 dibutuhkan tautan baru; 10 dokumen baru; 40 dokumen lama |
| `SINKRON_FOLDER` | `drive_folder` | Nama, lokasi, dan keluar dari Sampah | 20 |
| `SINKRON_IZIN` | `drive_folder` | Menyamakan daftar Pelihat satu folder | 0 mencabut; 5 memberi |
| `SINKRON_TAUTAN` | `laporan_tautan` | Folder kumpulan, shortcut, link | 15 |
| `HAPUS_TAUTAN` | `laporan_tautan` | Menghapus folder kumpulan | 0 |
| `PERIKSA_ARSIP` | `google_drive_akun` | Pemeriksaan harian dan pengisian arsip | 30 |

Perubahan antrean:
- Enqueue untuk target yang sudah `MENUNGGU` mengambil jadwal **dan** prioritas yang lebih awal.
- Klaim melewati target yang job sejenisnya sedang `PROSES`. Ini menggantikan penundaan 30 detik yang lama dan aman bila
  `pnpm drive:sync` berjalan bersamaan dengan server.
- Job panjang bekerja per irisan paling lama 60 detik, menyimpan kemajuannya di tabel, lalu kembali ke antrean tanpa menambah
  hitungan percobaan. Penghapusan jadi tidak tertahan oleh tautan berisi ribuan dokumen.
- Tahan putus: sebelum membuat folder, file, atau shortcut, `dicoba_pada` diisi. Saat diulang, objek dicari dulu lewat
  `appProperties.dmsId` (ID baris DMS) supaya tidak tercipta dua kali.
- Semua permintaan tulis berurutan, tanpa paralel.

`SINKRON_DOKUMEN`:
1. Hitung keadaan seharusnya.
2. `BERISI`: pastikan folder fungsi → kegiatan → periode → dokumen; hapus file yang tidak lagi ada; unggah yang baru; sesuaikan
   nama. Keadaan dibaca ulang sebelum tiap file, sehingga dokumen yang dikembalikan di tengah unggahan tidak tertinggal di Drive.
3. `KOSONG`: hapus semua file, folder tetap.
4. `TIDAK_ADA`: hapus shortcut yang menunjuk folder itu (item tautan menjadi `DILEWATI` beserta alasannya), hapus folder secara
   permanen, catat audit `DRIVE_ARSIP_DIHAPUS`.

Akun `NONAKTIF` (setelah ganti akun) hanya menerima penghapusan dan pencabutan izin, tidak menerima unggahan baru.

`DriveClient` ditambah: `updateItem` (nama, induk, `trashed=false`), `createShortcut`, `createPermission` (`type: 'user'`,
`role: 'reader'`, `sendNotificationEmail: false`), `listPermissions`, `deletePermission`, dan `listAll` (halaman 1.000 item).
`shareAnyoneReader` dihapus. `FakeDrive` mengikuti.

### Titik pemicu

`tandaiDokumenBerubah(tx, { dokumenIds, manualArsipIds, prioritas, now })` menggantikan `penghapusan.ts` dan dipanggil di
transaksi milik:

| Peristiwa | Lokasi |
|---|---|
| Persetujuan PPSPM | `src/routes/api/ppspm/dokumen/$id/approve.ts` |
| Simpan non-material | `src/lib/dokumen/local-submit-write-bridge.ts` |
| Penambahan dan kirim ulang PJ Kegiatan | `penambahan-ketua-tim.ts`, `kirim-ulang-ketua-tim.ts` |
| Pengembalian | `kembalikan-ketua-tim.ts` |
| Edit dan hapus permanen non-material | `src/routes/api/dokumen.$id.ts` (PATCH, DELETE) |
| Pembatalan, Pembersihan Dokumen | `hapus-lampiran-batal.ts`, `pembersihan-service.ts` |
| Penambahan dan ubah metadata Kasubag | `src/lib/manual-arsip.ts` (`createManualArsipRecord`; `updateManualArsipRecord` dijadikan transaksional) |
| Pemusnahan berkas | `berkas-arsip-service.ts` (`onBerkasDimusnahkan`) |

`tandaiFolderBergantiNama` dipanggil di `PATCH` master fungsi dan master kegiatan, yang dijadikan transaksional.

## 7. Pemeriksaan harian dan pengisian arsip

`PERIKSA_ARSIP` dijadwalkan pukul **15.00 WIB**, satu jam sebelum pulang kantor (semula 19.00; diubah pemilik repo 13 Des 2026 karena server
bisa sudah mati). Setelah selesai **atau gagal**, job berikutnya dibuat untuk pukul 15.00 terdekat: hari itu juga, atau besok bila sudah
lewat. Bila server mati,
jadwalnya sudah lewat saat server menyala, sehingga langsung diproses. Plugin Nitro kecil memicu runner sekali saat server
menyala dan memastikan akun `AKTIF` selalu punya satu jadwal pemeriksaan. Bila plugin tidak berjalan di versi Nitro yang
terpasang, pemicunya dipindah ke permintaan sesi pertama.

Langkah:
1. **Database dengan catatan arsip**, dua arah. Dokumen yang seharusnya ada di arsip tetapi belum punya baris dibuatkan job prioritas
   40; inilah cara dokumen lama diisikan, tanpa proses terpisah. Baris arsip yang dokumennya seharusnya kosong atau sudah tidak ada
   (misalnya dimusnahkan saat akun diputus) dibuatkan job prioritas 0. Job yang `GAGAL` diantrekan ulang.
2. **Daftar isi Drive.** Semua item buatan DMS diambil (ID, nama, induk, Sampah, sidik MD5, tujuan shortcut, ID izin). Bila ada
   satu halaman gagal, pemeriksaan batal tanpa kesimpulan apa pun dan diulang sesuai jeda antrean.
3. **Perbandingan.** Pemeriksa hanya **membaca** Drive. Perbedaan ditulis sebagai `selaras = false` atau `drive_id = NULL`, lalu
   dikerjakan oleh handler biasa.
4. **Izin.** ID izin yang tidak tercatat, termasuk "siapa saja yang punya link", diantrekan ke `SINKRON_IZIN` untuk dicabut.
5. **Ringkasan** disimpan di akun.

| Ditemukan | Tindakan | Link |
|---|---|---|
| Di Sampah, berganti nama, atau berpindah | Dikembalikan | Tetap |
| Isi file berubah (MD5 berbeda) | Isi diganti dari file server | Tetap |
| File hilang permanen | Diunggah ulang | Folder tetap |
| Folder hilang permanen | Dibuat ulang dan diisi; `dibuat_ulang_pada` terisi; shortcut dibuat ulang | **Berubah** |

**Rem pengaman.** Bila yang hilang permanen lebih dari 20 item **dan** lebih dari 10% isi arsip, DMS tidak membuat ulang apa pun.
Akun ditandai perlu tinjauan dan ADMIN melihat jumlahnya beserta tombol **Buat ulang**. Tanpa rem ini, kesalahan konfigurasi
(misalnya Client ID Google diganti, sehingga semua file tidak terlihat) akan membuat DMS mengunggah ulang seluruh arsip dan
mengganti semua link.

Batasnya: DMS hanya melihat file buatannya sendiri (scope `drive.file`). File yang ditaruh manual oleh orang lain tidak terlihat
dan tidak dirapikan. File di server tetap sumbernya, jadi cadangan server tetap diperlukan.

## 8. Email pegawai dan akses

**Syarat Pelihat:** akun aktif, bukan ADMIN, dan email sudah dikonfirmasi di `drive_akses_pegawai`. Izin diberikan di folder
`AKAR`, sehingga `Arsip` dan `Kumpulan Tautan` ikut terbuka. Akibat yang sudah disetujui: pegawai bisa melihat judul tautan buatan
pegawai lain.

**Akun robot (perubahan 14 Des 2026, disetujui pemilik repo).** Semula akun kantor sendiri yang memberi izin. Uji dengan akun Google asli
menunjukkan bahwa dengan scope `drive.file` Google menolak perubahan izin folder yang bertingkat lima atau isinya banyak (5 dokumen boleh,
50 ditolak; 403 `appNotAuthorizedToChild`). Scope `drive` untuk akun kantor ditolak karena akun itu juga berisi file kantor lain. Sebagai
gantinya sebuah *service account* dijadikan Editor folder `AKAR` dan hanya bertugas memberi serta mencabut izin. Terbukti berhasil pada 300
dokumen; folder di luar `DMS Kepser` tidak terlihat olehnya. Susunan folder (bagian 3) tidak berubah.

**Profil.** Pegawai mengisi atau mengganti email. Menyimpan memunculkan konfirmasi: email ditampilkan, dijelaskan bahwa pemiliknya
bisa melihat seluruh arsip, dan akibat salah ketik. Sesudahnya tampil **Buka Arsip Kantor di Drive** dan "Bisa dibuka? [Ya, bisa]
[Tidak bisa, ganti email]" sampai dijawab ya.

- `auth.users.email` tetap menjadi email profil. Nilai isian ADMIN yang lama hanya menjadi isian awal; akses baru diberikan setelah
  konfirmasi.
- Ditolak: format salah, email milik pegawai lain, dan email akun Drive kantor. Huruf besar/kecil disamakan.
- Kolom email dihapus dari form tambah dan ubah pengguna; API ADMIN tidak lagi menerima `email`. Daftar pengguna tetap
  menampilkannya.
- ADMIN tidak melihat bagian ini di Profil. Kasubag boleh mengosongkannya.

| Kejadian | Akses |
|---|---|
| Email diganti | Yang lama dicabut, yang baru diberikan |
| Email dikosongkan, akun dinonaktifkan, atau dijadikan ADMIN | Dicabut |
| Akun diaktifkan lagi | Diberikan lagi |
| Google menolak email | `DITOLAK`; Profil dan Beranda meminta email lain |

Pencabutan diantrekan di transaksi yang sama dengan perubahan pengguna (prioritas 0), di semua akun Drive yang belum `DIPUTUS`.
Audit `EMAIL_DRIVE_DIUBAH` memuat email lama dan baru. File yang sudah diunduh pegawai tidak bisa ditarik kembali.

**Kartu Beranda "Arsip Kantor di Google Drive"** di lima beranda peran (Pegawai, PPK, PPSPM, Kasubag, PJ Kinerja):

| Keadaan | Isi |
|---|---|
| `BELUM_DIISI` | Ajakan mengisi email + **Isi email**. Untuk Kasubag: **Buka dengan akun kantor**, mengisi email bersifat opsional |
| `DIPROSES` | "Akses sedang disiapkan" |
| `SIAP` | **Buka Arsip Kantor** + email yang dipakai + cek buka bila belum dijawab |
| `DITOLAK` | "Email tidak bisa dipakai" + **Ganti email** |
| `BELUM_TERSEDIA` | "Arsip belum tersedia, hubungi ADMIN" |

Rute: `GET /api/google-drive/arsip` (keadaan, email, link), `PUT /api/google-drive/arsip/email`,
`POST /api/google-drive/arsip/bisa-dibuka`. ADMIN mendapat 403.

## 9. Tautan

### 9.1 Pilihan akses

| Kode | Label baru | Yang bisa membuka |
|---|---|---|
| `LOGIN` | DMS · Wajib login | Pengguna DMS, dari jaringan kantor |
| `PUBLIK` | DMS · Tanpa login | Siapa saja di jaringan kantor |
| `DRIVE` | Google Drive | Pegawai yang punya akses arsip dan email luar yang ditambahkan, dari mana saja |

Dialog mengelompokkan dua yang pertama di bawah "Link DMS (hanya dari jaringan kantor)" dan yang ketiga di bawah "Link Google
Drive (bisa dari mana saja)". Peringatan Tanpa login menyebut bahwa tautan itu benar-benar terbuka bila server sedang dibuka ke
internet, misalnya lewat ngrok. Cara kerja `LOGIN` dan `PUBLIK` tidak berubah.

### 9.2 Membuat tautan Google Drive

- Bila pembuat belum mengonfirmasi email, kolom email dan konfirmasinya muncul di dialog. Pemegang peran Kasubag dilewati.
- Daftar dokumen dikunci (snapshot), disaring terhadap hak pembuat dengan aturan yang sudah ada. Batas 500 dokumen **tidak** berlaku
  untuk `DRIVE`; batasnya mengikuti jumlah yang bisa tampil (2.000 ID per daftar di skema Zod).
- Satu transaksi: baris tautan, item, email luar, job dokumen yang belum ada di arsip (prioritas 5), dan `SINKRON_TAUTAN`.
- `SINKRON_TAUTAN` membuat folder `<judul> (<tanggal>)`, subfolder fungsi/kegiatan, lalu shortcut. Dokumen yang foldernya belum ada
  ditunggu: job dijadwalkan 5 menit lagi tanpa menambah percobaan, dan langsung dimajukan saat `SINKRON_DOKUMEN`-nya selesai. Dokumen
  yang gagal menetap atau filenya sudah tidak ada menjadi `DILEWATI` beserta alasannya.
- `drive_status` tetap `MENUNGGU` → `MENGUNGGAH` → `SIAP`/`GAGAL`, lalu `MENGHAPUS` → `DIHAPUS`. `MENGUNGGAH` ditampilkan sebagai
  "Menyiapkan".

Hasil di dialog dan Riwayat: link folder, daftar link per dokumen (Salin satuan dan Salin semua), kemajuan "120 dari 350 siap",
dokumen yang dilewati beserta alasannya, dan pengingat "Segera buka link ini untuk memastikan bisa diakses." Dokumen yang foldernya
dibuat ulang diberi tanda "Link berubah sejak <tanggal>".

### 9.3 Email luar

- Maksimal 10 per tautan. Ditolak: email pegawai yang sudah punya akses arsip ("tidak perlu ditambahkan") dan email akun kantor.
- Konfirmasi sebelum menambah: dokumen negara, pastikan email benar, penerima bisa mengunduh.
- Izin diberikan di folder kumpulan dulu. Bila Google menolak emailnya, email ditandai ditolak dan folder dokumen tidak dicoba.
  Bila diterima, `SINKRON_IZIN` diantrekan untuk tiap folder dokumen di tautan.
- Email yang seharusnya ada di folder dokumen = gabungan email aktif dari **semua** tautan Drive aktif yang memuat dokumen itu. Karena
  itu, mencabut satu tautan tidak memutus email yang masih berhak lewat tautan lain.
- Pembuat bisa menambah dan mencabut email dari Riwayat Tautan. Audit dicatat.
- Google memberi batas berbagi yang angkanya tidak diumumkan. Galatnya digolongkan `SEMENTARA`, jadi dicoba lagi otomatis.

### 9.4 Mencabut

Satu transaksi: `revoked_at`, `drive_status = MENGHAPUS`, job sinkron yang menunggu dibatalkan, `HAPUS_TAUTAN`, dan `SINKRON_IZIN`
untuk folder dokumen yang punya email luar dari tautan itu. File arsip tidak disentuh.

### 9.5 Rute

| Rute | Fungsi | Hak |
|---|---|---|
| `POST /api/laporan/tautan` | Buat; body ditambah `email_luar` | Seperti sekarang |
| `GET /api/laporan/tautan/$id` | Rincian: item per halaman 100, email, link | Pembuat; selain itu 404 |
| `POST /api/laporan/tautan/$id/email` | Tambah email luar | Pembuat |
| `POST /api/laporan/tautan/$id/email/$emailId/cabut` | Cabut email | Pembuat |
| `POST .../revoke`, `.../coba-lagi` | Sudah ada | Pembuat |

Tautan `DRIVE` tetap menjawab 404 di `/tautan/<token>` dan `/lampiran/...`.

### 9.6 Halaman ADMIN "Tautan Dibagikan"

`/admin/tautan`, menu SYSTEM. Memuat semua tautan aktif dari semua jenis: judul, pembuat, jenis, jumlah dokumen, email luar, tanggal
dibuat, umur, label, dan **Cabut**. Di atasnya ada jumlah tautan aktif per jenis dan filter label.

- Label `Lewat 1 tahun` (umur > 365 hari) dan `Akun nonaktif`. Label hanya penanda; tidak ada yang dicabut otomatis.
- ADMIN tidak melihat daftar dokumen, link folder, maupun token.
- Mencabut meminta konfirmasi dengan judul tautan dan dicatat sebagai `TAUTAN_DICABUT_ADMIN`.
- Rute: `GET /api/admin/tautan`, `POST /api/admin/tautan/$id/cabut`.

### 9.7 Pengaturan ADMIN → Google Drive

Ditambah kartu arsip: terunggah, menunggu, gagal, file tidak tersedia di server, waktu dan hasil pemeriksaan terakhir, **Coba lagi**,
**Periksa sekarang**, dan **Buat ulang** (hanya saat rem pengaman aktif). Hanya angka; nama dokumen tidak ditampilkan.
Bila akun robot belum dipasang, kuncinya bermasalah, atau foldernya belum dibagikan kepadanya, kartu ini memuat langkah memperbaikinya.

Peringatan **Ganti akun**: seluruh arsip diunggah ulang ke akun baru, link dokumen berubah, dan link lama tetap menunjuk akun lama.
Peringatan **Putuskan**: arsip berhenti diperbarui dan penghapusan tertunda sampai akun yang sama dihubungkan lagi. Menghubungkan
kembali email yang sudah `DIPUTUS` memakai baris akun terakhirnya beserta catatan foldernya, supaya arsip tidak diunggah ulang. Ini
mengubah `simpanAkunTerhubung`, yang sekarang membuat baris baru.

Daftar "Perlu dihapus manual di Drive" tetap ada. Untuk tautan ditampilkan judulnya; untuk dokumen hanya jumlahnya.

## 10. ZIP

Berlaku untuk semua ZIP: Laporan Saya, Laporan Kegiatan/Monitoring Dokumen Tim, tautan DMS, dan berkas Kasubag.

| ZIP | Susunan | Nama berkas |
|---|---|---|
| Laporan, Monitoring, tautan | `Fungsi/Kegiatan/<tahun> Triwulan <n>/<dokumen>/<file>` | `Laporan Saya 2026 TW 1.zip` |
| Berkas Kasubag | `Fungsi/Kegiatan/<dokumen>/<file>` | `Berkas LS - TA 2026.zip` |

- `DAFTAR_ISI.txt` di akar memuat nama lengkap yang tidak dipotong, asal dokumen (pengajuan, PJ Kegiatan, atau Kasubag), jumlah file,
  dan dokumen tanpa file beserta alasannya. Awalan `[Manual]`, potongan ID, dan nomor SPM tidak lagi ada di nama folder; nomor SPM
  ditulis di `DAFTAR_ISI.txt`. ZIP Monitoring tetap menyebut "termasuk dokumen yang masih diproses".
- Batas per ZIP: 500 dokumen **dan** 2 GB (jumlah ukuran file asli). Bila lebih, dibagi per triwulan; triwulan yang masih terlalu
  besar dibagi per fungsi; yang masih terlalu besar dibagi bernomor. Dialog menampilkan daftar bagiannya, misalnya "Triwulan 1 (320
  dokumen, 410 MB)", masing-masing dengan tombol unduh.
- `POST <endpoint>?mode=rencana` mengembalikan bagian-bagian itu. Tiap bagian diunduh lewat tiket sekali pakai yang sudah ada. ZIP
  berkas dan ZIP tautan memakai pembagi yang sama.
- ZIP berkas tetap hanya untuk berkas tertutup (409) dan menolak berkas dimusnahkan (410). Penolakan 413 karena lebih dari 500 dokumen
  diganti pembagian.

## 11. Galat

| Keadaan | Perilaku |
|---|---|
| Internet mati, batas permintaan, atau batas berbagi | `SEMENTARA`: jeda yang ada (1 menit sampai 24 jam, 8 kali), lalu `GAGAL`; pemeriksaan harian mengantrekan ulang |
| Token ditolak | Job dijeda sampai ADMIN menghubungkan ulang |
| Kuota penuh | `GAGAL`; tampil di Pengaturan ADMIN |
| Email ditolak Google | `EMAIL_DITOLAK`: ditandai di Profil atau tautan, tidak dicoba ulang otomatis |
| Drive tidak menemukan item | Dicatat hilang dan dibuat ulang oleh handler, tunduk pada rem pengaman |

Log hanya memuat jenis job dan kategori galat. Nama dokumen, email, link, dan path tidak dicetak.

## 12. Pengujian

- **Unit:** nama (karakter terlarang, emoji, nama Windows, nama sama beda huruf besar, batas path 260), pembagian ZIP, keadaan arsip
  per status, email seharusnya per folder, jadwal 15.00 WIB, rem pengaman.
- **Unit dengan FakeDrive:** tiap handler, putus di tengah lalu diulang, dokumen dikembalikan saat diunggah, folder di Sampah, folder
  hilang, pemeriksaan batal karena halaman gagal, izin asing dicabut.
- **Integrasi (PostgreSQL):** migrasi `0027` termasuk penjaganya dan dijalankan dua kali, pemicu di tiap transaksi termasuk rollback,
  klaim tanpa dua job untuk target yang sama, pencabutan izin dengan dua tautan.
- **Rute:** 401/403/404, ADMIN ditolak di rute arsip, pembuat lain mendapat 404, dan respons ADMIN tanpa nama dokumen atau link.
- **E2E terisolasi:** isi email → kartu Beranda; buat tautan Drive; ADMIN mencabut. Drive memakai tiruan.

**Uji dengan akun Google percobaan** (menunggu izin pemilik; bukan akun 1 TB), karena belum terbukti dari dokumentasi:
1. Email non-Google: kode galat yang dikembalikan saat `sendNotificationEmail: false`.
2. Pelihat dengan akun sendiri bisa membuka folder, file, dan shortcut; email luar hanya bisa membuka dokumen di tautannya.
3. Setelah Putuskan lalu hubungkan lagi, file lama masih terlihat oleh DMS.
4. Hapus ke Sampah, ganti nama, dan pindah → pulih lewat **Periksa sekarang** dengan link yang sama.
5. ID izin warisan muncul sama di folder anak.
6. Plugin Nitro berjalan di `pnpm dev` dan hasil `pnpm build`.

## 13. Pembagian pekerjaan

Satu bagian = satu kali berhenti, lapor, dan commit oleh pemilik repo.

| # | Bagian | Hasil yang bisa dilihat |
|---|---|---|
| A1 | Modul nama, susunan ZIP baru, dan pembagian ZIP | Semua ZIP rapi; tidak butuh Drive maupun migrasi |
| A2 | Migrasi `0027`, antrean umum, `DriveClient` + `FakeDrive`; kode salinan tautan lama dilepas, pilihan Google Drive sementara nonaktif ("sedang diperbarui") | Tes hijau; belum ada perubahan di layar selain itu |
| A3 | `SINKRON_DOKUMEN`, `SINKRON_FOLDER`, semua titik pemicu, dan pemakaian ulang baris akun yang diputus | Dokumen baru masuk arsip |
| A4 | Pemeriksaan harian, pengisian dokumen lama, rem pengaman, plugin startup, kartu ADMIN | Angka arsip dan Periksa sekarang |
| A5 | `SINKRON_IZIN` pegawai, Profil, Beranda, form ADMIN | Pegawai bisa membuka arsip |
| A6 | Tautan Drive baru, email luar, dialog dan Riwayat, label DMS | Pilihan Google Drive aktif lagi |
| A7 | Halaman ADMIN Tautan Dibagikan | Daftar, label, dan cabut |
| A8 | Migrasi `0028`, sisa kode lama, E2E, `AGENTS.md`, `rancangan-erd.md`, halaman Bantuan, panduan uji terima | Siap diuji dengan akun percobaan |

**Sebelum A2 dimulai**, pemilik mencabut semua tautan Google Drive percobaan di komputer pengembangan selagi versi lama masih berjalan.
Setelah kode lama dilepas, DMS tidak bisa lagi menghapus salinannya.

A1 boleh dipasang ke server kantor lebih dulu. A2 sampai A8 dipasang **sekaligus**, dengan urutan:
1. Di versi lama, cabut semua tautan Google Drive dan tunggu statusnya terhapus.
2. Cadangkan database dan folder penyimpanan.
3. Pasang versi baru dan jalankan migrasi.
4. Uji dengan akun percobaan dan data contoh.
5. Hubungkan akun kantor 1 TB sekali saja; dokumen lama terisi bertahap.

## 14. Aturan `AGENTS.md` yang berubah

- Penghapusan atau perubahan dokumen kini memanggil `tandaiDokumenBerubah`, bukan `tandaiFileDihapusUntukSumber`.
- Drive tidak lagi hanya untuk tautan: §1, §3A, §5, dan §11 ditulis ulang.
- Link folder Drive boleh dikirim ke orang yang berhak membukanya. Token, client secret, dan ID mentah tetap tidak pernah dikirim.
- ADMIN boleh mencabut tautan siapa pun dan melihat judul serta email luarnya, tetapi tetap tidak bisa membaca dokumen.
