# Rencana: Laporan Kinerja untuk PJ Kegiatan dan Kasubag (Spec B)

Spec: `docs/superpowers/specs/2026-12-13-laporan-kinerja-gabungan-design.md`. Nomor § di bawah merujuk ke spec itu.

Cara kerja: tes dulu → implementasi → tes terkait dan `pnpm typecheck` → tinjau diff → perbarui tabel ini. Pemilik repo meminta
semua bagian dikerjakan tanpa berhenti (14 Des 2026); commit tetap oleh pemilik repo. Tidak ada migrasi dan tidak ada paket baru.

| # | Bagian | Bergantung pada | Status |
|---|---|---|---|
| B1 | Helper hak akses, rute laporan, hak baca dokumen dan lampiran | Spec A | selesai, menunggu commit |
| B2 | Halaman, menu, saringan kegiatan, Filter Lanjutan | B1 | selesai, menunggu commit |
| B3 | Tautan dan ZIP di tiga tingkat | B2 | selesai, menunggu commit |
| B4 | Pengalihan, Laporan Kegiatan dihapus, E2E, dokumentasi | B3 | selesai, menunggu commit |

B1–B4 dipasang sekaligus dengan Spec A.

## 0. Kecocokan kode dengan spec

Tidak ada keputusan spec yang bertentangan dengan kode. Yang belum ditulis di spec:

| # | Temuan di kode | Penyelesaian | Bagian |
|---|---|---|---|
| D1 | Klien perlu tahu apakah pengguna PJ Kegiatan untuk menampilkan saringan | `meta.pj_kegiatan` di jawaban laporan. Saringan hanya di halaman Pegawai (tabel §4: "kecuali baris pertama") | B1, B2 |
| D2 | Dokumen Kasubag dengan ID yang tidak ada dulu dijawab 403 untuk PJ Kegiatan, supaya keberadaannya tidak bocor | Semua PJ Kegiatan sekarang boleh membacanya, jadi jawabannya 404 seperti peran lain. Pegawai biasa tetap 403 | B1 |
| D3 | Baris laporan dikelompokkan dengan nama, tanpa ID kegiatan, sedangkan filter komponen lama memakai ID kegiatan | Pilihan komponen diambil dari dokumen yang tampil. Jenis, kategori, dan detail tetap dari data master | B2 |
| D4 | Laporan Kinerja punya tampilan "Berdasarkan Pegawai" yang tidak disebut spec | Tombol ikut tampil di sana dengan aturan yang sama; judulnya menyebut pegawainya | B3 |
| D5 | `GET/POST /api/laporan/kegiatan/export-zip` dan `GET /api/laporan/kegiatan` juga dipakai Monitoring Dokumen Tim | Keduanya tetap ada, khusus Monitoring Dokumen Tim. Tanpa `scope=monitoring` dijawab 400 | B4 |

## 1. B1 — Hak akses

- `src/lib/laporan/hak-laporan-kinerja.ts` (server): `bisaBukaLaporanKinerja(session)` dan `ambilKegiatanDipimpin(userId)`. Peran
  diperiksa dulu; basis data hanya dibaca bila perannya belum cukup. ADMIN selalu `false`.
- `GET /api/laporan/kinerja`: `scope=laporan_kinerja` memakai helper itu; tanpa scope tidak berubah. `kegiatan=saya` (hanya di scope
  itu) menyaring dokumen alur, dokumen Kasubag, dan daftar tahun menurut penugasan; nilai lain 400. Baris ditambah
  `jenis_permintaan_id`, `kategori_permintaan_id`, `detail_permintaan_id`, `leaf_node_nama`; meta ditambah `pj_kegiatan`.
- `canSessionReadDocument` dan `canSessionReadDokumen`: dokumen `COMPLETED`/`TERSIMPAN` memakai helper yang sama; status lain tetap
  memakai penugasan di kegiatannya.
- `requireLaporanManualArsipSession`: PPK dan PPSPM tetap; selebihnya memakai helper yang sama.

**Tes:** matriks tujuh peran dan tanpa login untuk laporan, detail, lampiran, dokumen Kasubag; `NEED_REVISION` kegiatan lain ditolak;
hak hilang setelah penugasan dicabut (PostgreSQL asli); `kegiatan=saya` sama dengan Laporan Kegiatan lama dan tidak terpotong 2.000.

## 2. B2 — Halaman dan menu

- `src/routes/pegawai/laporan/kinerja.tsx`: `MonitoringRealisasiView` `scope="laporan_kinerja"`, `kegiatan=saya` di URL.
  `createMonitoringRealisasiHandlers` membawa nilai itu di setiap perpindahan tingkat.
- `src/components/kinerja/SaringanKegiatan.tsx`: "Semua kegiatan / Kegiatan yang saya pimpin" di bawah pilihan periode, hanya bila
  `meta.pj_kegiatan` dan halamannya memintanya.
- `src/components/kinerja/FilterLanjutanDokumen.tsx`: dipindah dari Laporan Kegiatan; `cocokFilterLanjutan()` murni di
  `src/lib/laporan/filter-dokumen-kinerja.ts`. Pencarian daftar dokumen ikut mencari nama paling rinci.
- Menu: `laporan_kinerja` di grup PJ Kegiatan. Aturan menu yang tampil dipindah ke fungsi murni `menuTerlihat()` di
  `src/config/navigation.ts`: pegawai biasa tidak melihat grupnya; pemegang peran Kasubag yang bukan PJ Kegiatan hanya melihat Laporan
  Kinerja dengan judul grup "Laporan". Tautan cepat Beranda mengikuti aturan yang sama.
- Rute lama belum dihapus di bagian ini.

## 3. B3 — Tautan dan ZIP di tiga tingkat

- `src/lib/laporan/lingkup-kinerja.ts` (murni): judul, keterangan, dan ID dokumen dari tingkat yang sedang tampil.
- `src/components/kinerja/AksiLaporanKinerja.tsx`: Bagikan Tautan, Riwayat Tautan, dan Unduh ZIP. Dipasang di toolbar semua tingkat.
  Bila data terpotong, peringatan §4 tampil di dialog tautan dan ZIP.
- `POST/GET /api/laporan/kinerja/export-zip`: pola `rencana` → `ticket` → `GET`. Penyaringnya sama dengan tautan
  (`selectKinerjaDokumenIds`), jadi isi ZIP dan tautan tidak bisa berbeda.
- `createTautanForSession` sumber `LAPORAN_KINERJA` memakai `bisaBukaLaporanKinerja`.

## 4. B4 — Laporan Kegiatan dihapus

- `src/routes/pegawai/laporan/kegiatan.tsx` menjadi pengalihan ke `/pegawai/laporan/kinerja?kegiatan=saya`.
- `GET /api/laporan/kegiatan` dan ZIP-nya hanya melayani Monitoring Dokumen Tim. Schema `POST /api/laporan/tautan` menolak sumber
  `LAPORAN_KEGIATAN`; Riwayat Laporan Kinerja memuat kedua sumber.
- E2E: PJ Kegiatan membuka laporan, menyaring, dan mengunduh ZIP; pegawai biasa ditolak; alamat lama dialihkan.
- `AGENTS.md` §2, §3, §5, §6; `docs/peta-halaman-dan-komponen.md`; `docs/routing-sop.md`; Bantuan; `tests/TEST-CLASSIFICATION.md`.
