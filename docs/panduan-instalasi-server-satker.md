# Panduan Instalasi DMS Kepser di Server Satuan Kerja

Panduan ini memasang dan memperbarui DMS Kepser di satu komputer server Windows di jaringan lokal kantor. Pegawai membuka
aplikasi dari peramban di komputer masing-masing.

```text
Peramban pegawai ──(jaringan kantor, port 3000)──> Server Windows
                                                    ├─ Aplikasi DMS (Node.js, pnpm start)
                                                    ├─ PostgreSQL 16 (Docker, hanya 127.0.0.1:5432)
                                                    └─ Folder lampiran (DMS_LOCAL_STORAGE_ROOT)
```

Tiga bagian itu terpisah. Halaman login bisa terbuka (aplikasi menyala) padahal login gagal (PostgreSQL mati).

---

## Mulai dari sini: situasi Anda yang mana?

| Situasi | Kerjakan |
|---|---|
| **A.** Server baru, DMS belum pernah dipasang | Pakai [`panduan-instalasi-server-baru.md`](panduan-instalasi-server-baru.md). Tanpa Docker: langkah 0 sampai 12 di sini dengan Lampiran A |
| **B.** Versi lama sudah terpasang, datanya **dipakai** | Bila login bermasalah, perbaiki dulu lewat [langkah 14](#14-tidak-bisa-login). Lalu [langkah 13](#13-memperbarui-dari-versi-lama) |
| **C.** Versi lama sudah terpasang, isinya **hanya percobaan** | [Langkah 13](#13-memperbarui-dari-versi-lama) juga, karena paling mudah. Bila ingin mulai dari kosong: [langkah 16](#16-mulai-lagi-dengan-data-kosong) |
| **D.** Dulu bisa login, sekarang tidak | [Langkah 14](#14-tidak-bisa-login) |
| **E.** Server habis restart atau listrik padam, atau alamat IP berubah | [Langkah 14](#14-tidak-bisa-login), lalu 14.5 supaya tidak terulang |
| **F.** Pembaruan gagal di tengah jalan | [Langkah 15](#15-kembali-ke-versi-lama) |

Belum yakin? Jalankan ini di PowerShell server. Semuanya hanya membaca:

```powershell
Test-Path D:\dms-kepser\package.json          # True = kode aplikasi sudah ada
Test-Path D:\dms-kepser\.env                  # True = sudah pernah dikonfigurasi
docker ps -a --filter "name=kepser-postgres"  # ada baris = basis data sudah pernah dibuat
docker volume ls --filter "name=kepser"       # kepser_postgres_data = datanya masih ada
```

Keempatnya kosong atau `False` berarti situasi **A**. Bila folder aplikasinya bukan `D:\dms-kepser`, sesuaikan di semua perintah.

> **Jangan pernah menjalankan `docker compose down -v` atau `docker volume rm`.** Keduanya menghapus seluruh isi basis data.
> Memasang ulang dari nol juga bukan obat untuk gagal login; datanya hilang, penyebabnya tetap ada.

### Yang dibawa ke kantor

- [ ] Kode terbaru sudah di-**push** dari laptop. Periksa di laptop: `git status -sb` tidak menampilkan kata `ahead`.
- [ ] Akun GitHub yang punya akses ke repo, atau *personal access token* dengan izin baca.
- [ ] Flashdisk atau disk lain untuk cadangan.
- [ ] Akun Windows berhak Administrator di server.
- [ ] Bila versi lama sudah terpasang: kata sandi akun ADMIN-nya.
- [ ] Untuk Google Drive (boleh dikerjakan di hari lain): OAuth client ID dan secret, file kunci **robot khusus kantor** (bukan yang
      dipakai di laptop), dan akses login ke akun Google kantor.

Jangan membawa `.env`, `node_modules`, atau basis data dari laptop. Server punya rahasia dan datanya sendiri, dan basis data laptop
masih terhubung ke akun Google percobaan.

---

## 0. Persiapan

### Spesifikasi server (saran minimal)

| Komponen | Saran |
|---|---|
| Sistem operasi | Windows 10/11 (64-bit). Windows Server hanya tanpa Docker (Lampiran A), karena tidak didukung Docker Desktop |
| RAM | 8 GB (Docker + PostgreSQL + Node.js) |
| Disk | SSD, ruang kosong ≥ 50 GB; lampiran disimpan di disk ini |
| Jaringan | **IP tetap** di jaringan kantor (minta ke pengelola jaringan / atur reservasi DHCP) |
| Daya | Tidak ikut sleep/hibernate; sebaiknya memakai UPS |

Catat IP server, misalnya `10.72.214.55`. Contoh di panduan ini memakai alamat tersebut. Ganti dengan IP server Anda.

### Perangkat lunak yang diunduh

| Perangkat lunak | Versi | Harus sama dengan laptop pengembangan? |
|---|---|---|
| Node.js | **24 LTS** (24.x mana pun) | Versi mayor sebaiknya sama. Laptop pengembangan memakai v24.14.0. Node 22 masih jalan (termasuk Google Drive), tetapi belum teruji. Jangan di bawah 22 |
| pnpm | **10.33.0** | Versi mayor sebaiknya sama (10.x) agar `pnpm-lock.yaml` terbaca dengan cara yang sama. Ikut Node.js lewat Corepack, tidak diunduh terpisah (langkah 2) |
| Git | terbaru | Tidak perlu sama; hanya untuk mengambil dan memperbarui kode |
| Docker Desktop | terbaru | Menjalankan PostgreSQL 16 (PostgreSQL **tidak** perlu diunduh terpisah) |

**Code editor (VS Code dan sejenisnya) tidak perlu dipasang di server.** pnpm adalah program baris perintah yang
menumpang di Node.js, bukan bagian dari code editor; di laptop pun VS Code hanya menyediakan jendela terminal untuk
menjalankannya. Semua perintah di panduan ini dijalankan dari **PowerShell** biasa.

> Ketentuan Docker Desktop mewajibkan instansi pemerintah berlangganan. Bila satker tidak mengizinkan Docker, lihat [Lampiran A](#lampiran-a-postgresql-tanpa-docker).

---

## 1. Pasang Docker Desktop

1. Unduh Docker Desktop dari situs resmi Docker, lalu pasang dengan opsi **WSL 2**.
2. Restart komputer bila diminta.
3. Buka Docker Desktop → **Settings → General** → centang **Start Docker Desktop when you sign in**.
4. Uji di PowerShell:

   ```powershell
   docker version
   docker compose version
   ```

> Docker Desktop baru berjalan setelah ada pengguna Windows yang login. Atur server agar login otomatis ke akun
> khusus DMS, atau minta petugas login setelah server menyala. Pilihan lain: Lampiran A, karena PostgreSQL yang dipasang
> langsung berjalan sebagai layanan Windows tanpa perlu login.

## 2. Pasang Node.js, pnpm, dan Git

1. Pasang **Node.js 24 LTS** (installer Windows 64-bit `.msi`) dari nodejs.org. Biarkan opsi *Add to PATH* tercentang.
   Opsi *Tools for Native Modules* tidak wajib.
2. Pasang Git for Windows (versi terbaru, opsi bawaan).
3. Tutup lalu buka lagi PowerShell **sebagai Administrator** (agar PATH baru terbaca), kemudian:

   ```powershell
   corepack enable
   corepack prepare pnpm@10.33.0 --activate
   node -v        # v24.x.x
   pnpm -v        # 10.33.0
   git --version
   ```

   Corepack sudah ikut terpasang bersama Node.js. Bila `corepack` bermasalah, alternatifnya:
   `npm install -g pnpm@10.33.0`.

## 3. Ambil kode aplikasi

Pilih folder kerja yang tetap, misalnya `D:\dms-kepser`.

```powershell
cd D:\
git clone https://github.com/BingoAndBro/aplikasi-web-dms-kepser.git dms-kepser
cd D:\dms-kepser
pnpm install --frozen-lockfile
```

- Repo ini privat, jadi Git akan meminta login GitHub. Pakai akun yang punya akses, atau *personal access token*
  dengan izin baca repo.
- Jalankan `pnpm install` **di server itu sendiri**. Jangan menyalin `node_modules` dari laptop, karena paket `argon2`
  berisi modul native yang dibangun untuk mesin tempat ia dipasang.

## 4. Siapkan basis data (PostgreSQL 16 lewat Docker)

### 4.1 Buat file compose khusus server

Jangan memakai kata sandi bawaan `kepser_dev_password`. Buat file `infra\docker\postgres\.env` (tidak ikut di-commit,
karena pola `.env*` diabaikan Git) berisi:

```env
POSTGRES_PASSWORD=GantiDenganKataSandiPanjangDanAcak
```

Lalu buat `infra\docker\postgres\docker-compose.server.yml`:

```yaml
services:
  postgres:
    image: postgres:16
    container_name: kepser-postgres
    restart: unless-stopped
    environment:
      POSTGRES_DB: kepser
      POSTGRES_USER: kepser
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      TZ: Asia/Jakarta
      PGTZ: Asia/Jakarta
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - kepser_postgres_data:/var/lib/postgresql/data
      - ./init:/docker-entrypoint-initdb.d:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U kepser -d kepser"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 10s

volumes:
  kepser_postgres_data:
    name: kepser_postgres_data
```

Bedanya dengan file pengembangan: kata sandi diambil dari `.env`, dan `restart: unless-stopped` membuat database ikut
menyala setiap kali Docker menyala. Port tetap hanya dibuka ke `127.0.0.1`, sehingga database tidak bisa diakses
dari komputer lain.

### 4.2 Jalankan

```powershell
cd D:\dms-kepser\infra\docker\postgres
docker compose -f docker-compose.server.yml up -d
docker ps
```

Tunggu sampai status container `kepser-postgres` menjadi `healthy`. Saat pertama kali menyala, PostgreSQL otomatis
menjalankan `init\001-create-schemas.sql` (membuat skema `auth`, `master`, `dokumen`, `arsip`, `app`, `audit`).

> **Server tanpa internet?** Di laptop yang punya internet: `docker pull postgres:16` lalu
> `docker save postgres:16 -o postgres16.tar`. Salin `postgres16.tar` ke server, lalu `docker load -i postgres16.tar`.

## 5. Konfigurasi aplikasi

Di `D:\dms-kepser`:

```powershell
Copy-Item .env.example .env
Copy-Item .env.migration.example .env.migration
```

### 5.1 Buat rahasia acak

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Pakai hasilnya untuk `DMS_FILE_TOKEN_SECRET`. Simpan juga salinannya di tempat aman (lemari arsip/pengelola sandi),
bukan di repo.

### 5.2 Isi `.env`

```env
DATABASE_URL=postgresql://kepser:GantiDenganKataSandiPanjangDanAcak@localhost:5432/kepser
DMS_LOCAL_STORAGE_ROOT=D:\dms-data\storage
DMS_FILE_TOKEN_SECRET=<hasil langkah 5.1>

HOST=0.0.0.0
PORT=3000
APP_URL=http://10.72.214.55:3000
DMS_PUBLIC_BASE_URL=http://10.72.214.55:3000

# false selama masih HTTP. Ubah ke true setelah memasang HTTPS (lihat langkah 10).
DMS_SESSION_COOKIE_SECURE=false
```

Catatan penting:

- **Nama database adalah `kepser`.** `.env.example` masih berisi `kepser_workflow`; ganti.
- **Baris `DMS_SESSION_COOKIE_SECURE=false` wajib ada** selama alamatnya `http://`. Bila dihapus, login dari komputer pegawai selalu
  kembali ke halaman login (langkah 14.4).
- **Kata sandi basis data: huruf dan angka saja.** Tanda seperti `@`, `#`, `/`, dan `%` merusak `DATABASE_URL`.
- **`APP_URL`** diisi alamat yang diketik pegawai di peramban. **`DMS_PUBLIC_BASE_URL`** menentukan alamat di tautan yang dibagikan. Ubah
  keduanya bila IP server berubah.
- **`DMS_LOCAL_STORAGE_ROOT`** sebaiknya di luar folder kode (misalnya `D:\dms-data\storage`), supaya pembaruan kode
  tidak menyentuh lampiran dan folder ini mudah dicadangkan. Buat foldernya:
  `New-Item -ItemType Directory -Force D:\dms-data\storage`.
- **Jangan menulis `NODE_ENV`** di `.env`.

### 5.3 Isi `.env.migration`

File ini dipakai perintah migrasi dan seed. Samakan `DATABASE_URL`, `DMS_FILE_TOKEN_SECRET`, dan
`DMS_LOCAL_STORAGE_ROOT` dengan `.env`. `DMS_DEV_SEED_PASSWORD_HASH` diisi di langkah 6.

## 6. Migrasi dan akun admin pertama

### 6.1 Terapkan migrasi

```powershell
cd D:\dms-kepser
pnpm db:local:migrate
```

### 6.2 Seed peran dan akun awal

Aplikasi belum punya perintah khusus untuk membuat admin produksi. Caranya: buat akun sementara lewat seed, lalu pakai
akun itu untuk membuat akun asli.

1. Buat hash kata sandi sementara yang kuat:

   ```powershell
   $env:DMS_DEV_SEED_PASSWORD = Read-Host "Kata sandi sementara"
   pnpm --silent auth:hash-password
   $env:DMS_DEV_SEED_PASSWORD = $null
   ```

2. Tempel hash ke `DMS_DEV_SEED_PASSWORD_HASH` di `.env.migration`.
3. Jalankan seed:

   ```powershell
   pnpm db:local:seed
   ```

Seed membuat:
- enam peran;
- akun `dev.admin` (ADMIN) dan `dev.multirole` (semua peran non-admin), keduanya dengan kata sandi sementara tadi;
- data master contoh berawalan **"Dev"** (fungsi, kegiatan, komponen, jenis, kategori, detail, klasifikasi `DEV`) dan
  satu penugasan PJ Kegiatan contoh.

Seed hanya untuk basis data baru. Jangan dijalankan lagi setelah aplikasi dipakai, karena mengaktifkan kembali kedua akun itu.

Setelah seed berhasil, **hapus isi `DMS_DEV_SEED_PASSWORD_HASH`** dari `.env.migration`.

## 7. Build dan uji jalan

```powershell
cd D:\dms-kepser
pnpm build
pnpm start
```

Buka `http://localhost:3000` di server. Bila halaman login muncul, hentikan dengan `Ctrl+C` lalu lanjut ke langkah 8.

### 7.1 Buka port di Windows Firewall

PowerShell sebagai Administrator:

```powershell
New-NetFirewallRule -DisplayName "DMS Kepser 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Domain,Private
```

Pastikan profil jaringan server adalah **Private** atau **Domain** (bukan Public). Uji dari komputer pegawai:
`http://10.72.214.55:3000`.

## 8. Jalankan otomatis saat server menyala

Buat `D:\dms-kepser\start-dms.cmd`:

```bat
@echo off
cd /d D:\dms-kepser
if not exist logs mkdir logs
pnpm start >> logs\dms.log 2>&1
```

Daftarkan di **Task Scheduler**:

1. *Create Task…* (bukan *Basic Task*).
2. **General**: nama `DMS Kepser`; pilih **Run whether user is logged on or not**; centang **Run with highest privileges**.
3. **Triggers**: *At startup*, dengan *Delay task for* **1 minute** (memberi waktu Docker/PostgreSQL menyala).
4. **Actions**: *Start a program* → `D:\dms-kepser\start-dms.cmd`.
5. **Settings**: centang *If the task fails, restart every* 1 menit, hingga 3 kali; **hapus centang** *Stop the task if
   it runs longer than…*.
6. Restart server, lalu login dari komputer lain di `http://10.72.214.55:3000`. Jangan hanya melihat halamannya terbuka; halaman login tetap
   terbuka walau basis datanya mati (langkah 14.5).

> Bila PostgreSQL berjalan lewat Docker Desktop, aplikasi baru bisa tersambung setelah pengguna Windows login (lihat
> catatan di langkah 1). Bila aplikasi lebih dulu menyala, ia akan gagal tersambung lalu diulang oleh Task Scheduler.

### 8.1 Pembersihan unggahan tertunda (disarankan)

Tambahkan tugas terjadwal harian (misalnya pukul 02.00) yang menjalankan `start-sweep.cmd`:

```bat
@echo off
cd /d D:\dms-kepser
pnpm storage:sweep-pending >> logs\sweep.log 2>&1
```

## 9. Konfigurasi awal di aplikasi

1. Login sebagai `dev.admin`.
2. **Buat akun asli**: menu Pengguna. Buat satu akun ADMIN untuk pengelola, lalu akun pegawai dengan peran masing-masing
   (Pegawai, PPK, PPSPM, Kepala Sub Bagian Umum, Penanggung Jawab Kinerja). Ingat: ADMIN tidak bisa digabung dengan
   peran lain.
3. Logout, login dengan akun ADMIN asli, lalu **nonaktifkan `dev.admin` dan `dev.multirole`**.
4. **Data master**: isi fungsi, kegiatan, komponen, jenis/kategori/detail permintaan, dan kelengkapan dokumen sesuai
   kondisi satker. Ubah atau nonaktifkan semua data berawalan "Dev", termasuk penugasan PJ Kegiatan contoh.
5. **Penugasan PJ Kegiatan** per kegiatan (di layar lama bernama Ketua Tim).
6. **Klasifikasi arsip**: isi kode klasifikasi sesuai pedoman kearsipan; ganti/nonaktifkan klasifikasi `DEV`.
7. **Pengaturan**: identitas satker dan tema.
8. Uji satu alur lengkap dengan akun asli: Pegawai mengajukan dokumen material → PPK → PPSPM → `COMPLETED` → Kepala Sub
   Bagian Umum memberkaskan.

## 10. HTTPS (disarankan sebelum dipakai penuh)

Selama masih HTTP, kata sandi dan token tautan laporan terkirim tanpa enkripsi di jaringan kantor. Setelah sertifikat
tersedia (dari pengelola TI/BPS, atau *reverse proxy* seperti Caddy/IIS di depan port 3000):

1. Ubah `APP_URL` dan `DMS_PUBLIC_BASE_URL` ke alamat `https://...`.
2. Ubah `DMS_SESSION_COOKIE_SECURE=true`.
3. Bila memakai *reverse proxy*, ubah aturan firewall: hanya buka port 443, dan biarkan port 3000 hanya untuk localhost.
4. Restart tugas `DMS Kepser`.

## 11. Google Drive (opsional)

Lewati langkah ini bila tidak memakai arsip dan tautan Google Drive. Tanpa variabel Google, pilihan Drive tampil
nonaktif.

1. Di Google Cloud Console: aktifkan **Google Drive API**, buat **OAuth client ID** tipe **Desktop app**, dan
   **publikasikan** aplikasi OAuth. Mode *Testing* membuat token kedaluwarsa setiap 7 hari.
2. Buat kunci enkripsi:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

3. Tambahkan ke `.env`: `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `DMS_DRIVE_TOKEN_KEY`. Simpan
   salinan kunci di tempat aman; mengganti `DMS_DRIVE_TOKEN_KEY` membuat akun harus dihubungkan ulang.
4. Buat **akun robot**, yaitu akun yang memberi dan mencabut akses pegawai ke folder `DMS Kepser`. Ia tidak bisa melihat isi lain
   akun Google kantor.
   1. Google Cloud Console → **IAM & Admin** → **Service Accounts** → **Create service account**. Isi nama (mis. `dms-kepser-robot`),
      lalu **Done** tanpa memilih peran.
   2. Klik akun itu → **Keys** → **Add key** → **Create new key** → **JSON**. Simpan filenya di luar folder aplikasi, mis.
      `D:\kunci-dms\robot.json`, dan batasi folder itu hanya untuk akun Windows yang menjalankan aplikasi.
   3. Tambahkan ke `.env`: `DMS_DRIVE_ROBOT_KEY_FILE=D:/kunci-dms/robot.json` (garis miring biasa).
5. Restart aplikasi. ADMIN → Pengaturan → **Hubungkan akun Google**, lalu ikuti alur salin-tempel alamat
   `http://127.0.0.1:53682/...`.
   Folder `DMS Kepser` otomatis dibagikan ke robot. Bila kartu **Arsip dokumen** memuat peringatan akun robot, ikuti langkah di kartu itu.
6. Tambahkan tugas terjadwal tiap 15 menit yang menjalankan `pnpm drive:sync` (pola sama dengan `start-sweep.cmd`).

Server perlu akses internet keluar ke Google untuk fitur ini.

## 12. Pencadangan

Yang **wajib** dicadangkan berkala:

1. **Basis data**:

   ```powershell
   $tgl = Get-Date -Format "yyyyMMdd-HHmm"
   docker exec kepser-postgres pg_dump -U kepser -d kepser -Fc -f /tmp/dms-db-$tgl.dump
   docker cp kepser-postgres:/tmp/dms-db-$tgl.dump "E:\backup-dms\dms-db-$tgl.dump"
   docker exec kepser-postgres rm /tmp/dms-db-$tgl.dump
   ```

2. **Folder lampiran** (`D:\dms-data\storage`), disalin pada waktu yang sama dengan dump database.
3. **File `.env`** (berisi rahasia; simpan terpisah dan terlindungi).

Simpan cadangan di disk lain atau di luar server. Cara memeriksa dan memulihkan cadangan ada di
`docs/dms-backup-restore-testing-guide.md`. Lakukan uji pulih minimal sekali sebelum aplikasi dipakai penuh.

## 13. Memperbarui dari versi lama

Data, akun, dan lampiran tetap ada. Aplikasi tidak bisa dipakai selama langkah 13.3 sampai 13.7 (sekitar 15–30 menit), jadi beri tahu
pegawai lebih dulu. Kerjakan berurutan dan **berhenti bila ada langkah yang galat**.

Semua perintah dijalankan di **PowerShell sebagai Administrator**, dari `D:\dms-kepser`, dan di **satu jendela yang sama** karena
variabel `$cadangan` dipakai berulang.

### 13.1 Catat keadaan sekarang

```powershell
cd D:\dms-kepser
$tgl = Get-Date -Format "yyyyMMdd-HHmm"
$cadangan = "E:\backup-dms\$tgl"          # ganti E: dengan disk lain atau flashdisk
New-Item -ItemType Directory -Force $cadangan
git remote -v                              # harus .../aplikasi-web-dms-kepser.git
git rev-parse HEAD | Tee-Object "$cadangan\versi-lama.txt"
docker exec kepser-postgres psql -U kepser -d kepser -c "SELECT (SELECT count(*) FROM auth.users) AS pengguna, (SELECT count(*) FROM dokumen.dokumen_transaksi) AS dokumen, (SELECT count(*) FROM arsip.berkas_arsip) AS berkas;"
```

Foto hasil hitungan terakhir. Angkanya dibandingkan lagi setelah pembaruan.

Bila muncul galat seperti `container ... is not running`, basis datanya sedang mati: selesaikan dulu [langkah 14.2](#142-internal-server-error).
Bila muncul `database "kepser" does not exist`, nama basis datanya berbeda: lihat bagian terakhir `DATABASE_URL` di `.env`, lalu
pakai nama itu di semua perintah.

### 13.2 Periksa tautan Google Drive versi lama

```powershell
docker exec kepser-postgres psql -U kepser -d kepser -c "SELECT (SELECT count(*) FROM app.laporan_tautan WHERE akses = 'DRIVE' AND revoked_at IS NULL) AS tautan_drive_aktif, (SELECT count(*) FROM app.drive_job WHERE jenis IN ('HAPUS_TAUTAN','HAPUS_FILE') AND status IN ('MENUNGGU','PROSES')) AS penghapusan_belum_selesai;"
```

- **Keduanya `0`**, atau muncul `column "akses" does not exist` / `relation ... does not exist` (Drive belum ada di versi itu): lanjut ke 13.3.
- **Ada yang bukan `0`**: selagi versi lama masih menyala, login sebagai pembuat tautannya → **Riwayat Tautan** → cabut semua tautan Google
  Drive. Tunggu sampai statusnya **terhapus** dan daftar "Perlu dihapus manual di Drive" di ADMIN → Pengaturan kosong, lalu ulangi
  perintah di atas. Migrasi versi baru sengaja menolak berjalan selama masih ada yang aktif.

### 13.3 Hentikan aplikasi

Task Scheduler → `DMS Kepser` → **End**. Bila aplikasi dijalankan dari jendela PowerShell, tekan `Ctrl+C` di jendela itu. Lalu pastikan
port 3000 benar-benar kosong:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Get-Process -Id $_.OwningProcess } | Select-Object Id, ProcessName, StartTime
```

Tidak ada keluaran berarti sudah berhenti. Bila masih ada baris `node`, hentikan dengan `Stop-Process -Id <angka Id>`. Jangan dilewati: bila
versi lama masih memegang port 3000, versi baru langsung berhenti dan yang terbuka tetap versi lama.

### 13.4 Cadangkan

Biarkan PostgreSQL tetap menyala.

```powershell
docker exec kepser-postgres pg_dump -U kepser -d kepser -Fc -f /tmp/dms-db.dump
docker exec kepser-postgres pg_restore --list /tmp/dms-db.dump | Select-Object -First 8
docker cp kepser-postgres:/tmp/dms-db.dump "$cadangan\dms-db.dump"
docker exec kepser-postgres rm /tmp/dms-db.dump

Select-String -Path .env -Pattern '^DMS_LOCAL_STORAGE_ROOT='      # lihat letak folder lampiran
robocopy "D:\dms-data\storage" "$cadangan\storage" /E /NFL /NDL /R:2 /W:2   # sesuaikan dengan hasil di atas
Copy-Item .env, .env.migration $cadangan
Get-ChildItem $cadangan
```

Perintah kedua harus menampilkan daftar yang diawali `; Archive created at ...`. Di ringkasan `robocopy`, kolom **FAILED** harus `0`. Di folder cadangan harus ada `dms-db.dump` (bukan 0 byte),
`storage`, `.env`, `.env.migration`, dan `versi-lama.txt`. **Jangan lanjut bila salah satunya tidak ada.** Cadangan ini memuat
rahasia, jadi simpan flashdisknya di tempat aman.

### 13.5 Ambil versi baru

```powershell
git status --short
git pull
git log -1 --format="%h %ad %s" --date=short
```

Baris berawalan `??` (misalnya `start-dms.cmd`, `logs/`, `docker-compose.server.yml`) adalah berkas milik server dan tidak perlu disentuh.
Bila `git pull` menolak karena `src/routeTree.gen.ts`, jalankan `git restore src/routeTree.gen.ts` lalu ulangi; berkas itu dibuat otomatis.
Bila yang disebut berkas lain, jangan dibuang dulu; periksa siapa yang mengubahnya.

Baris terakhir harus sama dengan commit terbaru di laptop.

### 13.6 Pasang dan bangun

Jalankan satu per satu. Lanjut hanya bila yang sebelumnya berhasil.

```powershell
pnpm install --frozen-lockfile
pnpm db:local:migrate
pnpm build
```

- `pnpm db:local:migrate` harus berakhir dengan `migrations applied successfully!`.
- **Migrasi `0028` menghapus tabel versi lama secara permanen.** Setelah langkah ini versi lama tidak bisa dijalankan lagi, kecuali dengan
  cadangan dari 13.4.
- `.env` lama tetap berlaku. Versi baru hanya menambah satu isian opsional untuk Google Drive, yaitu `DMS_DRIVE_ROBOT_KEY_FILE`
  (langkah 11).
- **Jangan menjalankan `pnpm db:local:seed`.** Perintah itu mengaktifkan lagi akun `dev.admin` dan `dev.multirole`.

Pastikan jumlah migrasi di basis data sama dengan jumlah berkasnya:

```powershell
docker exec kepser-postgres psql -U kepser -d kepser -Atc "SELECT count(*) FROM drizzle.__drizzle_migrations;"
(Get-ChildItem drizzle\*.sql).Count
```

Bila berbeda, `.env.migration` menunjuk ke basis data lain daripada yang dipakai aplikasi. Samakan `DATABASE_URL`-nya dengan `.env`, lalu
ulangi migrasi.

### 13.7 Nyalakan dan periksa

Task Scheduler → `DMS Kepser` → **Run**, tunggu sekitar 30 detik, lalu dari komputer pegawai:

- [ ] Login berhasil, dan tetap masuk setelah halaman dimuat ulang.
- [ ] Ulangi hitungan di 13.1: jumlah pengguna, dokumen, dan berkas tidak berkurang.
- [ ] Satu dokumen lama bisa dibuka beserta lampirannya.
- [ ] Satu pengajuan baru bisa dikirim.

Di versi baru, "Ketua Tim" bernama **PJ Kegiatan**, dan Laporan Kegiatan digabung ke **Laporan Kinerja**.

### 13.8 Sambungkan Google Drive

Baru setelah 13.7 lolos, kerjakan langkah 11. Lalu minta pegawai mengisi email Google mereka di **Profil**. Begitu akun terhubung, **semua
dokumen yang sudah selesai** mulai disalin ke akun itu, jadi pastikan yang dihubungkan memang akun kantor.

## 14. Tidak bisa login

### 14.1 Cocokkan pesannya

| Yang terlihat | Artinya | Langkah |
|---|---|---|
| Halaman login terbuka, lalu muncul **`Internal Server Error`** | Aplikasi menyala, tetapi **tidak tersambung ke basis data**. Paling sering karena Docker belum menyala setelah restart | 14.2 |
| Halaman tidak terbuka sama sekali | Aplikasi mati, IP server berubah, atau firewall | 14.3 |
| `Terjadi kesalahan saat login. Silakan coba lagi.` | Halamannya sudah telanjur terbuka, tetapi server tidak terjangkau | 14.3 |
| Login seperti berhasil, lalu **kembali ke halaman login** | Peramban menolak cookie karena disetel khusus HTTPS | 14.4 |
| Bisa login di server (`localhost`), tetapi tidak dari komputer lain | Sama dengan baris di atas | 14.4 |
| `Username/NIP atau password salah` | Salah ketik, atau aplikasi membaca basis data yang lain | 14.6 |
| `Terlalu banyak percobaan login. Coba lagi nanti.` | Salah 5 kali dalam 10 menit. Terkunci 15 menit | Tunggu 15 menit, atau restart aplikasi |
| `Akun Anda tidak aktif. Hubungi Administrator.` | Akun dinonaktifkan. Wajar untuk `dev.admin` setelah langkah 9 | Pakai ADMIN asli, atau 14.6 |
| `Akun tidak memiliki role aktif.` / `Konfigurasi role akun tidak valid.` | Akun tanpa peran, atau ADMIN digabung peran lain | Perbaiki perannya lewat menu Pengguna |
| `Permintaan tidak diizinkan` | Ada *reverse proxy* yang mengubah alamat | Samakan `APP_URL` dengan alamat di peramban, restart |

Keluar sendiri setelah 8 jam adalah wajar; itu batas sesi.

Bila pesannya tidak jelas, jalankan pemeriksaan ini **di server**. Hanya membaca dan tidak menampilkan rahasia, jadi hasilnya aman difoto:

```powershell
cd D:\dms-kepser
"1. Versi kode:";      git log -1 --format="%h %ad %s" --date=short
"2. Basis data:";      docker ps -a --filter "name=kepser-postgres" --format "{{.Names}} | {{.Status}}"
"3. Aplikasi:";        Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Get-Process -Id $_.OwningProcess } | Select-Object Id, ProcessName, StartTime | Format-Table
"4. Pengaturan:";      Select-String -Path .env -Pattern '^(HOST|PORT|APP_URL|DMS_SESSION_COOKIE_SECURE)=' | ForEach-Object { $_.Line }
"5. Alamat server:";   Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object IPAddress, InterfaceAlias, PrefixOrigin | Format-Table
"6. Uji sambungan:";   try { Invoke-WebRequest http://localhost:3000/api/auth/login -Method Post -ContentType 'application/json' -Headers @{ Origin = 'http://localhost:3000' } -Body '{"identifier":"cek.koneksi","password":"cek-koneksi"}' -UseBasicParsing } catch { "Kode: $([int]$_.Exception.Response.StatusCode)" }
```

Nomor 6 mencoba login dengan akun yang tidak ada. Bacanya:

- **`Kode: 401`**: aplikasi dan basis data sehat. Masalahnya di akun (14.6) atau di cookie (14.4).
- **`Kode: 500`**: aplikasi menyala, tetapi basis datanya bermasalah (14.2).
- **`Kode: 0`**: aplikasi tidak menyala (14.3).

### 14.2 `Internal Server Error`

1. Buka **Docker Desktop** dan tunggu sampai berstatus *running*.
2. Periksa dan nyalakan basis datanya:

   ```powershell
   docker ps -a --filter "name=kepser-postgres"
   docker start kepser-postgres
   ```

3. Tunggu sampai statusnya `healthy`, lalu coba login lagi. Aplikasinya tidak perlu dinyalakan ulang.

Bila basis data sudah menyala tetapi pesannya tetap sama, lihat penyebabnya di log (cari baris yang memuat `cause` atau `error:`):

```powershell
Get-Content D:\dms-kepser\logs\dms.log -Tail 60
```

| Isi log | Penyebab | Solusi |
|---|---|---|
| `ECONNREFUSED` | PostgreSQL belum menyala, atau portnya salah | Ulangi langkah 1–3 di atas |
| `password authentication failed` | Kata sandi di `DATABASE_URL` tidak cocok | Lihat catatan di bawah tabel |
| `database "..." does not exist` | Nama basis data di `.env` salah, sering karena masih `kepser_workflow` | Ganti menjadi `kepser`, restart aplikasi |
| `relation "..." does not exist` / `column "..." does not exist` | Kode sudah baru, migrasinya belum | `pnpm db:local:migrate`, restart aplikasi |

Kata sandi PostgreSQL **hanya ditetapkan saat volume pertama kali dibuat**. Mengubah `POSTGRES_PASSWORD` sesudahnya tidak mengubah apa
pun. Untuk menyetel ulang tanpa kehilangan data, jalankan perintah berikut, ketik `\password kepser` di dalamnya, masukkan kata sandi dua kali,
lalu `\q`. Setelah itu samakan `DATABASE_URL` di `.env` **dan** `.env.migration`, dan restart aplikasi.

```powershell
docker exec -it kepser-postgres psql -U kepser -d kepser
```

Pakai huruf dan angka saja. Tanda seperti `@`, `#`, `/`, dan `%` merusak `DATABASE_URL`.

### 14.3 Halaman tidak terbuka

1. Di server, buka `http://localhost:3000`. Bila **tidak terbuka**, aplikasinya mati: Task Scheduler → `DMS Kepser` → **Run**. Bila tetap mati,
   jalankan `pnpm start` langsung di PowerShell supaya galatnya terlihat.
2. Bila di server **terbuka** tetapi dari komputer lain tidak, lihat alamat server (nomor 5 di pemeriksaan tadi; pakai
   baris `Ethernet` atau `Wi-Fi`, abaikan `vEthernet`). Bila berbeda dari alamat yang
   dipakai pegawai, IP-nya berubah: pegawai memakai alamat baru, lalu ubah `APP_URL` dan `DMS_PUBLIC_BASE_URL` di `.env` dan restart aplikasi.
   `PrefixOrigin` bertuliskan `Dhcp` berarti alamat itu bisa berubah lagi; minta IP tetap (14.5).
3. Bila alamatnya benar, periksa aturan firewall dan profil jaringan (langkah 7.1), dan pastikan `HOST=0.0.0.0` di `.env`.

### 14.4 Login berhasil lalu kembali ke halaman login

Di `.env` harus ada baris ini selama alamatnya masih `http://`:

```env
DMS_SESSION_COOKIE_SECURE=false
```

Bila barisnya **tidak ada**, aplikasi menganggapnya `true`, dan peramban membuang cookie login di alamat `http://`. Di `localhost` peramban
biasanya tetap menerimanya, sehingga dari server terlihat normal. Setelah diubah, restart aplikasi.

Hanya terjadi di satu komputer? Hapus cookie untuk alamat DMS di peramban itu, dan pastikan jam komputernya benar.

### 14.5 Supaya tidak terulang setelah restart

1. **Basis data ikut menyala bersama Docker.** Berkas `docker-compose.yml` bawaan (untuk laptop) tidak mengaturnya, jadi bila dulu memakai
   berkas itu, basis data tetap mati setelah server restart. Perbaikannya sekali saja dan tidak menyentuh data:

   ```powershell
   docker update --restart unless-stopped kepser-postgres
   ```

2. **Docker ikut menyala.** Docker Desktop → Settings → General → centang *Start Docker Desktop when you sign in*. Docker baru menyala setelah
   ada yang login ke Windows. Bila server sering menyala tanpa ada orang, pakai PostgreSQL tanpa Docker (Lampiran A).
3. **Aplikasi ikut menyala.** Tugas `DMS Kepser` di langkah 8.
4. **IP tetap.** Minta ke pengelola jaringan.
5. **Server tidak tidur.** Windows → Settings → System → Power → *Sleep*: Never.

Uji dengan **merestart server**, login ke Windows, tunggu 3 menit, lalu login ke DMS dari komputer lain. Jangan pulang sebelum uji ini lolos.

### 14.6 Lupa kata sandi atau akun ADMIN terkunci

Pengguna biasa: ADMIN mengganti kata sandinya lewat menu Pengguna.

Bila ADMIN-nya sendiri yang tidak bisa masuk, lihat dulu akun yang ada:

```powershell
docker exec kepser-postgres psql -U kepser -d kepser -c "SELECT u.username, u.is_active, string_agg(r.nama, ', ') AS peran FROM auth.users u LEFT JOIN auth.user_roles ur ON ur.user_id = u.id LEFT JOIN auth.roles r ON r.id = ur.role_id GROUP BY u.id ORDER BY 1;"
```

- **Akun yang Anda kenal tidak ada di daftar**: aplikasi memakai basis data yang lain atau yang kosong. Jangan mengganti kata sandi; periksa nama
  basis data di `DATABASE_URL`.
- **Akunnya ada**: pasang kata sandi baru. Ganti `nama.admin` di baris `$akun`:

  ```powershell
  cd D:\dms-kepser
  $akun = 'nama.admin'
  $env:DMS_DEV_SEED_PASSWORD = Read-Host "Kata sandi baru"
  $hash = pnpm --silent auth:hash-password
  $env:DMS_DEV_SEED_PASSWORD = $null
  "UPDATE auth.users SET password_hash = '$hash', is_active = true WHERE username = '$akun';" | docker exec -i kepser-postgres psql -U kepser -d kepser
  ```

  Hasilnya harus `UPDATE 1`. `UPDATE 0` berarti username-nya salah. Perintah ini juga mengaktifkan lagi akunnya. Setelah berhasil login, ganti kata
  sandinya lewat Profil. Lakukan hanya pada akun yang memang Anda kelola, dan beri tahu pemiliknya.

Menjalankan seed ulang **tidak** mengganti kata sandi `dev.admin`; seed hanya mengaktifkannya kembali.

## 15. Kembali ke versi lama

Pakai hanya bila pembaruan gagal dan tidak bisa diperbaiki. Semua yang diisi **setelah** cadangan 13.4 ikut hilang. Bila Google Drive sudah
dihubungkan di versi baru, putuskan dulu akunnya di ADMIN → Pengaturan.

Bila gagalnya **sebelum** `pnpm db:local:migrate`, basis data belum berubah: kerjakan nomor 1, 2, dan 5 saja. Selain itu, kerjakan semuanya.

```powershell
cd D:\dms-kepser
$cadangan = "E:\backup-dms\<folder cadangan>"
$tgl = Get-Date -Format "yyyyMMdd_HHmm"

# 1. Hentikan aplikasi (langkah 13.3)

# 2. Kembalikan kode ke versi yang dicatat di 13.1
git checkout (Get-Content "$cadangan\versi-lama.txt")
pnpm install --frozen-lockfile

# 3. Pulihkan basis data. Yang sekarang diganti namanya, tidak dihapus
docker exec kepser-postgres psql -U kepser -d postgres -c "ALTER DATABASE kepser RENAME TO kepser_gagal_$tgl;"
docker exec kepser-postgres createdb -U kepser -O kepser kepser
docker cp "$cadangan\dms-db.dump" kepser-postgres:/tmp/pulih.dump
docker exec kepser-postgres pg_restore -U kepser -d kepser --no-owner --exit-on-error /tmp/pulih.dump
docker exec kepser-postgres rm /tmp/pulih.dump

# 4. Pulihkan lampiran. Folder yang sekarang diganti namanya, tidak dihapus
Rename-Item D:\dms-data\storage "storage-gagal-$tgl"
robocopy "$cadangan\storage" "D:\dms-data\storage" /E /NFL /NDL /R:2 /W:2

# 5. Bangun, lalu jalankan lagi tugas "DMS Kepser"
pnpm build
```

Untuk mencoba memperbarui lagi nanti: `git checkout main`, lalu ulangi langkah 13.

## 16. Mulai lagi dengan data kosong

Hanya bila isi server memang percobaan. Data lama disimpan dengan nama lain, tidak dihapus.

1. Bila akun Google pernah dihubungkan, putuskan dulu di ADMIN → Pengaturan.
2. Kerjakan 13.1 sampai 13.5 (termasuk cadangan), lalu `pnpm install --frozen-lockfile`.
3. Sisihkan data lama dan siapkan yang baru:

   ```powershell
   $tgl = Get-Date -Format "yyyyMMdd_HHmm"
   docker exec kepser-postgres psql -U kepser -d postgres -c "ALTER DATABASE kepser RENAME TO kepser_lama_$tgl;"
   docker exec kepser-postgres createdb -U kepser -O kepser kepser
   docker exec kepser-postgres psql -U kepser -d kepser -f /docker-entrypoint-initdb.d/001-create-schemas.sql
   Rename-Item D:\dms-data\storage "storage-lama-$tgl"
   New-Item -ItemType Directory D:\dms-data\storage
   ```

4. Lanjutkan dari langkah 6 (migrasi dan akun admin), 7 (build), lalu 9.

## 17. Pemecahan masalah lain

Untuk masalah login, lihat langkah 14.

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| Sudah `git pull`, tampilannya masih versi lama | `pnpm build` belum dijalankan, atau proses lama masih memegang port 3000 | Langkah 13.3, lalu `pnpm build` dan jalankan lagi |
| Aplikasi langsung berhenti tanpa pesan | Port 3000 sudah dipakai proses lain | Periksa dengan perintah di 13.3 |
| `Migrasi 0027 berhenti: ...` atau `Migrasi 0028 berhenti: ...` | Masih ada tautan Google Drive versi lama | Kembalikan kode (langkah 15 nomor 2, lalu `pnpm build` dan nyalakan), kerjakan 13.2, lalu ulangi dari 13.3 |
| Tautan laporan tidak bisa dibuka pegawai lain | `DMS_PUBLIC_BASE_URL` memakai IP lama atau yang tak terjangkau | Pakai IP tetap yang terjangkau dari semua jaringan kantor |
| `pnpm install` galat terkait `argon2` | Modul native gagal dibangun | Pakai Node 24 LTS 64-bit; ulangi `pnpm install` |
| `pnpm` / `node` tidak dikenali | PowerShell dibuka sebelum Node.js terpasang | Buka ulang PowerShell; ulangi `corepack enable` sebagai Administrator |
| `pnpm install --frozen-lockfile` gagal karena lockfile | Versi pnpm berbeda | `pnpm -v` harus 10.33.0 (`corepack prepare pnpm@10.33.0 --activate`) |
| Skrip `.ps1` tidak boleh dijalankan (*running scripts is disabled*) | Kebijakan PowerShell | `Set-ExecutionPolicy -Scope Process Bypass`; berlaku untuk jendela itu saja |
| Peringatan akun robot di kartu **Arsip dokumen** | Kunci robot belum terpasang atau folder belum dibagikan | Ikuti langkah di kartu itu |

Log aplikasi ada di `D:\dms-kepser\logs\dms.log`. Saat meminta bantuan, sertakan **foto pesan yang muncul**, hasil pemeriksaan di 14.1, dan
60 baris terakhir log. Jangan mengirim isi `.env`.

---

## Lampiran A: PostgreSQL tanpa Docker

Pakai cara ini bila Docker tidak diizinkan, atau bila database harus menyala tanpa pengguna Windows login.

1. Unduh installer **PostgreSQL 16** (EnterpriseDB) untuk Windows. Versi minor 16.x terbaru bebas.
   - Catat kata sandi superuser `postgres`.
   - Port `5432`, locale bawaan.
   - Stack Builder tidak perlu.
2. Pastikan layanan `postgresql-x64-16` berjenis *Automatic* (services.msc).
3. Buka **SQL Shell (psql)** sebagai `postgres`, lalu jalankan:

   ```sql
   CREATE ROLE kepser LOGIN PASSWORD 'GantiDenganKataSandiPanjangDanAcak';
   CREATE DATABASE kepser OWNER kepser;
   ALTER DATABASE kepser SET timezone TO 'Asia/Jakarta';
   \c kepser
   SET ROLE kepser;
   \i 'D:/dms-kepser/infra/docker/postgres/init/001-create-schemas.sql'
   ```

   File init ini **wajib** dijalankan. Di Docker ia berjalan otomatis; migrasi awal tidak membuat skema `auth`,
   `master`, `dokumen`, dan `arsip`.
4. Pastikan PostgreSQL hanya mendengarkan localhost. Di `postgresql.conf`, `listen_addresses = 'localhost'` (bawaan).
   Jangan membuka port 5432 di firewall.
5. Lanjutkan ke langkah 5. Untuk pencadangan, pakai `pg_dump` langsung (dari `C:\Program Files\PostgreSQL\16\bin`),
   tanpa `docker exec`:

   ```powershell
   & "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" -U kepser -d kepser -Fc -f "E:\backup-dms\dms-db.dump"
   ```

Bila memindahkan data dari laptop pengembangan dengan `pg_dump`/`pg_restore`, PostgreSQL di server harus versi yang
sama (16) atau lebih baru.
