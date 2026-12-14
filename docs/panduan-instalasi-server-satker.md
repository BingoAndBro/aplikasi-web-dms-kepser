# Panduan Instalasi DMS Kepser di Server Satuan Kerja

Panduan ini memasang DMS Kepser di satu komputer server Windows di jaringan lokal kantor. Pegawai membuka aplikasi
dari peramban di komputer masing-masing.

Ringkasan susunan:

```text
Peramban pegawai ──(jaringan kantor, port 3000)──> Server Windows
                                                    ├─ Aplikasi DMS (Node.js, pnpm start)
                                                    ├─ PostgreSQL 16 (Docker, hanya 127.0.0.1:5432)
                                                    └─ Folder lampiran (DMS_LOCAL_STORAGE_ROOT)
```

---

## 0. Persiapan

### Spesifikasi server (saran minimal)

| Komponen | Saran |
|---|---|
| Sistem operasi | Windows 10/11 Pro atau Windows Server 2019+ (64-bit) |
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

> Bila satker tidak mengizinkan Docker, lihat [Lampiran A](#lampiran-a-postgresql-tanpa-docker).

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
- **`APP_URL` harus sama persis** dengan alamat yang diketik pegawai di peramban (skema, host, dan port). Bila tidak sama,
  aksi simpan/kirim akan ditolak dengan pesan "Permintaan tidak diizinkan".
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
   pnpm auth:hash-password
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
  satu penugasan Ketua Tim contoh.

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
6. Restart server, lalu periksa `http://10.72.214.55:3000` dari komputer lain.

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
   kondisi satker. Ubah atau nonaktifkan semua data berawalan "Dev", termasuk penugasan Ketua Tim contoh.
5. **Penugasan Ketua Tim** per kegiatan.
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

Lewati langkah ini bila tidak memakai Tautan Laporan berakses Drive. Tanpa variabel Google, pilihan Drive tampil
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

## 13. Memperbarui aplikasi

```powershell
# 1. Cadangkan dulu (langkah 12)
# 2. Hentikan tugas "DMS Kepser" di Task Scheduler (End)
cd D:\dms-kepser
git pull
pnpm install --frozen-lockfile
pnpm db:local:migrate
pnpm build
# 3. Jalankan lagi tugas "DMS Kepser" (Run)
```

## 14. Pemecahan masalah

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| Halaman tidak terbuka dari komputer lain | Firewall, profil jaringan Public, `HOST` bukan `0.0.0.0` | Langkah 7.1; periksa `.env` |
| Login berhasil lalu kembali ke halaman login | `DMS_SESSION_COOKIE_SECURE=true` padahal masih HTTP | Ubah ke `false` atau pasang HTTPS |
| Aksi simpan ditolak "Permintaan tidak diizinkan" | `APP_URL` beda dengan alamat di peramban | Samakan `APP_URL` lalu restart |
| `ECONNREFUSED 127.0.0.1:5432` | Docker/PostgreSQL belum menyala | Buka Docker Desktop; `docker ps`; `docker compose ... up -d` |
| `password authentication failed` | Kata sandi di `DATABASE_URL` tidak cocok | Samakan dengan `POSTGRES_PASSWORD` (kata sandi hanya dipakai saat volume pertama kali dibuat) |
| Tautan laporan tidak bisa dibuka pegawai lain | `DMS_PUBLIC_BASE_URL` memakai IP yang berubah / tak terjangkau | Pakai IP tetap yang terjangkau dari semua jaringan kantor |
| Error saat `pnpm install` terkait `argon2` | Modul native gagal dibangun | Pakai Node 24 LTS 64-bit; ulangi `pnpm install` |
| `pnpm` / `node` tidak dikenali | PowerShell dibuka sebelum Node.js terpasang | Tutup dan buka lagi PowerShell; ulangi `corepack enable` sebagai Administrator |
| `pnpm install --frozen-lockfile` gagal karena lockfile | Versi pnpm berbeda dengan pengembangan, atau `pnpm-lock.yaml` tidak ikut ter-commit | `pnpm -v` harus 10.33.0 (`corepack prepare pnpm@10.33.0 --activate`); pastikan `git status` bersih, lalu ulangi |

Log aplikasi ada di `D:\dms-kepser\logs\dms.log`.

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
