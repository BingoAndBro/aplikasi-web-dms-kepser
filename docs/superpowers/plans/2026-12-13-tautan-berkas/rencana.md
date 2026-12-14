# Rencana: Bagikan Tautan per Berkas (Spec C)

Spec: `docs/superpowers/specs/2026-12-13-tautan-berkas-design.md`. Nomor § dan K di bawah merujuk ke spec itu.

Cara kerja: tes dulu → implementasi → tes terkait dan `pnpm typecheck` → tinjau diff → perbarui tabel ini. Pemilik repo meminta
semua bagian dikerjakan tanpa berhenti (14 Des 2026); commit tetap oleh pemilik repo. Migrasi `0029` hanya ditulis dan diuji di basis
data sementara. Tidak ada paket baru.

| # | Bagian | Bergantung pada | Status |
|---|---|---|---|
| C1 | Migrasi `0029`, isi tautan, hak kelola, rute Kasubag, akses `LOGIN`/`PUBLIK` | Spec A, B | selesai 14 Des 2026 |
| C2 | Dialog di rincian berkas, halaman Link DMS berhalaman, sumber di ADMIN | C1 | selesai 14 Des 2026 |
| C3 | Akses `DRIVE`: isi bertambah otomatis, email luar, pemusnahan | C1, C2 | selesai 14 Des 2026 |
| C4 | E2E, dokumentasi, Bantuan, panduan uji terima | C3 | selesai 14 Des 2026 |

C1–C4 dipasang sekaligus dengan Spec A dan B.

## 0. Kecocokan kode dengan spec

Tidak ada keputusan spec yang bertentangan dengan kode. Yang belum ditulis di spec:

| # | Temuan di kode | Penyelesaian | Bagian |
|---|---|---|---|
| E1 | Dokumen masuk berkas dari tiga tempat: klasifikasi, Penambahan Dokumen Kasubag, dan `POST …/berkas/$id/items`. Yang ketiga tidak memakai transaksi | Rute ketiga dibungkus transaksi. Ketiganya memanggil satu fungsi, `dokumenMasukBerkas()` | C3 |
| E2 | Dokumen yang masuk tepat saat tautan dibuat bisa terlewat | Pembuatan tautan mengunci baris berkas (`FOR UPDATE`). Penambahan isi berkas (FK) dan pemusnahan menunggu kunci yang sama | C1 |
| E3 | Berkas boleh dibuka dalam keadaan kosong | Boleh dibagikan; isinya menyusul. Halaman tautannya menyebut belum ada dokumen | C1 |
| E4 | `GET /api/laporan/tautan` tanpa `sumber` mengembalikan semua tautan buatan pengguna | Tautan `BERKAS` dikecualikan, supaya mantan Kasubag tidak melihat linknya | C1 |
| E5 | Riwayat berkas di layar berhenti di "File berkas dibersihkan" | Kejadian tautan sesudahnya tetap tampil, karena link DMS masih bisa dicabut | C2 |
| E6 | Setelah akun Drive diganti, akun lama tidak menerima isi baru (Spec A) | Dialog mengatakan dokumen baru tidak masuk lagi ke tautan itu, dan menyarankan cabut lalu buat baru | C3 |
| E7 | Halaman tautan menyebut nama pembuatnya | Tautan berkas milik jabatan (K5), jadi yang tampil "Kepala Sub Bagian Umum" | C1 |
| E8 | Setiap permintaan ke halaman tautan menambah hitungan "dibuka" | Pindah halaman dan pencarian tidak dihitung | C1 |

## 1. C1 — Basis data, hak, dan rute

- `drizzle/0029_tautan_berkas.sql` + jurnal + skema `laporan_tautan` dan `berkas_arsip_activity` (§3).
- `src/lib/laporan/hak-tautan.ts`: `bolehKelolaTautan(pengelola, tautan)` (§6), satu-satunya aturan. Dipakai cabut, rincian, email luar,
  dan coba lagi: barisnya dibaca dan dikunci dulu, lalu aturannya diperiksa. Yang tidak berhak mendapat jawaban "tidak ditemukan".
- `src/lib/laporan/isi-tautan.ts`: `isiTautan(tautan)` (snapshot, atau isi berkas saat ini) dan `dokumenTermasukTautan(tautan, id)`. Dipakai
  pratinjau, unduhan, link per lampiran, dan ZIP. `halamanIsiBerkas()` mengerjakan pencarian judul dan 50 per halaman di SQL.
- `src/lib/laporan/tautan-berkas.ts`: daftar dan pembuatan tautan berkas. Satu transaksi: kunci berkas → periksa dimusnahkan (410) → periksa
  yang aktif (409 + tautannya) → simpan → catat `TAUTAN_BERKAS_DIBUAT`.
- `GET/POST /api/kasubag/berkas/$id/tautan`. Di bagian ini `akses: DRIVE` belum diterima (400).
- `GET /api/tautan/$token?halaman=&cari=`: untuk sumber `BERKAS` ditambah `berkas` (cara pembayaran, tahun, status, Nomor SPM, halaman).
  ZIP-nya dijawab 409 selama berkas terbuka dan 410 setelah dimusnahkan.
- Pencabutan (Kasubag atau ADMIN) mencatat `TAUTAN_BERKAS_DICABUT`.

**Tes:** CHECK, FK, dan indeks unik; isi mengikuti berkas; dokumen berkas lain 404 di semua jalur; dua permintaan bersamaan (dua koneksi
sungguhan); matriks peran; Kasubag pengganti bisa mencabut, mantan Kasubag 404; 409, 410; pencarian dan halaman.

## 2. C2 — Layar

- `src/components/arsip/TautanBerkas.tsx`: tombol **Bagikan Tautan** dan **Riwayat Tautan** di panel "Aksi Kontrol Berkas" (§5). Memakai
  ulang pilihan jenis akses, kolom link, rincian Drive, dan dialog riwayat dari Spec A.
- `RiwayatTautanDialog` menerima alamat datanya, bukan hanya sumber. Konfirmasi cabut dipindah ke satu hook, `useCabutTautan`.
- `src/routes/tautan.$token.tsx`: tampilan berkas (§5) dengan pencarian dan halaman dari server. Tautan laporan tidak berubah.
- ADMIN → Tautan Dibagikan: sumber "Berkas"; jumlah dokumennya jumlah saat ini.

**Tes:** peringatan berkas terbuka dan tanpa login; jenis yang aktif menampilkan tautannya, bukan tombol Buat; berkas dimusnahkan; tampilan
tautan laporan tidak berubah; cek layar dengan tangkapan layar.

## 3. C3 — Google Drive

- `src/lib/google-drive/tautan-berkas.ts`: `samakanItemBerkas()` menambah `laporan_tautan_item` yang belum ada menurut isi berkas;
  `dokumenMasukBerkas(tx, …)` memanggilnya untuk tautan Drive aktif berkas itu dan mengantrekan `SINKRON_TAUTAN`;
  `akhiriTautanDriveBerkas(tx, …)` mencabutnya saat pemusnahan.
- `SINKRON_TAUTAN` memanggil `samakanItemBerkas()` di awal dan mengantrekan izin email luar untuk folder dokumen yang baru masuk.
  Pemeriksaan harian mengantrekan tautan berkas yang isinya tertinggal.
- Nama folder kumpulannya `Berkas <cara pembayaran> - TA <tahun>` tanpa tanggal; "Perlu dihapus manual" memakai nama yang sama.
- Riwayat: "Berakhir karena berkas dimusnahkan".

**Tes (FakeDrive):** §7 — bertambah → shortcut dan izin bertambah; batal bersama transaksinya; ditutup → tidak berubah; dimusnahkan →
folder terhapus, link DMS tetap hidup; pemicu terlewat terkejar; akun lama tidak menerima isi baru.

## 4. C4 — E2E dan dokumentasi

- Alur terisolasi baru `tautan-berkas`: bagikan berkas terbuka → tambah dokumen → halaman tautan memuatnya → tutup berkas → Unduh semua.
- `AGENTS.md` §3, §3A, §4, §5, §6; `rancangan-erd.md`; `peta-halaman-dan-komponen.md`; `routing-sop.md`; Bantuan; `TEST-CLASSIFICATION.md`;
  bagian tautan berkas di panduan uji terima.

## 5. Pemasangan

Urutan: cadangan basis data → migrasi `0028` dan `0029` (dengan izin pemilik repo) → jalankan aplikasi.
