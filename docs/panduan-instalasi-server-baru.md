# Panduan Instalasi DMS Kepser di Server Baru

Untuk komputer Windows yang **belum pernah** dipasangi DMS. Bila versi lama sudah terpasang, jangan pakai panduan ini; pakai
`panduan-instalasi-server-satker.md` langkah 13.

Yang dipasang: aplikasi DMS (Node.js) dan PostgreSQL 16 di dalam Docker. PostgreSQL **tidak** perlu dipasang terpisah. Waktu pengerjaan
sekitar 1–2 jam, tergantung kecepatan internet.

**Cara memakai panduan ini**

- Login ke Windows dengan akun yang nantinya menjalankan DMS. Akun itu harus berhak Administrator.
- Semua perintah dijalankan di **PowerShell sebagai Administrator**: Start → ketik `PowerShell` → klik kanan → *Run as administrator*.
- Salin satu kotak perintah, tempel, tekan Enter, lalu cocokkan dengan **Harus muncul**.
- Bila hasilnya berbeda, **berhenti** dan lihat [Bila ada galat](#bila-ada-galat). Jangan lanjut ke langkah berikutnya.
- Panduan ini memakai drive `D:`. Bila server hanya punya `C:`, ganti semua `D:\` menjadi `C:\`.

---

## Siapkan sebelum mulai

- [ ] Windows 10 atau 11, 64-bit. **Bukan Windows Server**, karena Docker Desktop tidak mendukungnya.
- [ ] RAM minimal 8 GB dan ruang kosong minimal 50 GB.
- [ ] Internet di server.
- [ ] **IP tetap** untuk server ini. Minta ke pengelola jaringan. Bila alamatnya berubah-ubah, pegawai tidak bisa membuka DMS.
- [ ] Akun GitHub yang punya akses ke repo `aplikasi-web-dms-kepser`.
- [ ] Flashdisk atau disk lain untuk cadangan.
- [ ] Kepastian dari kantor soal lisensi Docker Desktop. Ketentuannya mewajibkan instansi pemerintah berlangganan. Bila tidak bisa, pakai
      PostgreSQL langsung (`panduan-instalasi-server-satker.md`, Lampiran A).

---

## 1. Periksa isi server

Kotak ini hanya membaca, tidak mengubah apa pun:

```powershell
Test-Path D:\
Test-Path D:\dms-kepser
node -v
git --version
docker version --format "Docker {{.Server.Version}}"
docker ps -a --filter "name=kepser-postgres" --format "{{.Names}} {{.Status}}"
Get-NetTCPConnection -LocalPort 3000,5433 -State Listen -ErrorAction SilentlyContinue | Select-Object LocalPort, OwningProcess
```

| Baris | Harus muncul | Bila tidak |
|---|---|---|
| `Test-Path D:\` | `True` | Ganti semua `D:\` di panduan ini menjadi `C:\` |
| `Test-Path D:\dms-kepser` | `False` | `True` berarti DMS pernah dipasang. Berhenti; ini bukan server baru |
| `node -v` | `v24...` atau `v22...` | Langkah 2 |
| `git --version` | Nomor versi apa pun | Langkah 2 |
| `docker version` | `Docker` dan nomornya | Langkah 2 |
| `docker ps` | Kosong | Ada hasil berarti basis data DMS pernah dibuat. Berhenti |
| Port 3000 dan 5433 | Kosong | Port sudah dipakai aplikasi lain. Berhenti dan tanyakan dulu |

PostgreSQL yang sudah ada di server tidak perlu disentuh. DMS memakai port **5433**, jadi tidak bentrok dengan port 5432.

## 2. Pasang program yang kurang

Lewati yang sudah ada dan versinya sesuai.

**Node.js 24.** Unduh dari nodejs.org, pilih versi **24** (bukan yang paling baru), *Windows Installer (.msi) 64-bit*. Pasang dengan pilihan
bawaan. Bila server sudah punya Node.js versi lain, tanyakan dulu apakah ada aplikasi lain yang memakainya, karena pemasangan ini menggantikannya.

**Git.** Unduh dari git-scm.com. Pasang dengan pilihan bawaan.

**Docker Desktop.** Unduh dari docker.com, pasang dengan pilihan **WSL 2**, lalu restart bila diminta. Buka Docker Desktop dan tunggu sampai
berstatus *running*.

Baik Docker baru maupun yang sudah ada: buka **Docker Desktop → Settings → General** dan centang **Start Docker Desktop when you sign in**.

Setelah itu **tutup PowerShell dan buka lagi sebagai Administrator**, lalu pasang pnpm:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned -Force
npm install -g pnpm@10.33.0
node -v
pnpm -v
git --version
docker version --format "Docker {{.Server.Version}}"
```

**Harus muncul:** `v24...` (atau `v22...`), `10.33.0`, versi Git, dan versi Docker. Baris pertama mengizinkan `npm` dan `pnpm` berjalan di
PowerShell; tanpa itu Windows menolaknya.

## 3. Ambil kode aplikasi

```powershell
cd D:\
git clone https://github.com/BingoAndBro/aplikasi-web-dms-kepser.git dms-kepser
cd D:\dms-kepser
pnpm install --frozen-lockfile
```

Jendela login GitHub akan terbuka. Login dengan akun yang punya akses ke repo.

**Harus muncul:** `Done in ...` di baris terakhir. Peringatan boleh diabaikan, termasuk kotak `Ignored build scripts: argon2`.

## 4. Buat konfigurasi

Cari alamat IP server:

```powershell
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object IPAddress, InterfaceAlias, PrefixOrigin
```

Pakai baris `Ethernet` atau `Wi-Fi`, abaikan `vEthernet`. Bila `PrefixOrigin` bertuliskan `Dhcp`, alamatnya masih bisa berubah; pastikan
pengelola jaringan sudah menetapkannya.

**Ganti alamat di baris pertama** dengan alamat server Anda:

```powershell
$ip = "10.72.214.55"
```

Lalu jalankan kotak ini di jendela yang sama. Kata sandi basis data dan kunci rahasianya dibuat acak dan tidak ditampilkan:

```powershell
cd D:\dms-kepser
if ((Test-Path .env) -or -not $ip) { "BERHENTI: .env sudah ada, atau alamat IP belum diisi." } else {
$sandi = node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
$kunci = node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
New-Item -ItemType Directory -Force D:\dms-data\storage | Out-Null

$isi = @"
DATABASE_URL=postgresql://kepser:$sandi@localhost:5433/kepser
DMS_LOCAL_STORAGE_ROOT=D:/dms-data/storage
DMS_FILE_TOKEN_SECRET=$kunci
HOST=0.0.0.0
PORT=3000
APP_URL=http://${ip}:3000
DMS_PUBLIC_BASE_URL=http://${ip}:3000
DMS_SESSION_COOKIE_SECURE=false
"@
[IO.File]::WriteAllText("D:\dms-kepser\.env", $isi)
[IO.File]::WriteAllText("D:\dms-kepser\.env.migration", $isi)
[IO.File]::WriteAllText("D:\dms-kepser\infra\docker\postgres\.env", "POSTGRES_PASSWORD=$sandi")

[IO.File]::WriteAllText("D:\dms-kepser\infra\docker\postgres\docker-compose.server.yml", @'
name: dms-kepser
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
      - "127.0.0.1:5433:5432"
    volumes:
      - kepser_postgres_data:/var/lib/postgresql/data
      - ./init:/docker-entrypoint-initdb.d:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U kepser -d kepser"]
      interval: 10s
      timeout: 5s
      retries: 5
volumes:
  kepser_postgres_data:
    name: kepser_postgres_data
'@)
"Konfigurasi selesai dibuat."
}
```

**Harus muncul:** `Konfigurasi selesai dibuat.`

Periksa alamatnya. Perintah ini tidak menampilkan rahasia:

```powershell
Select-String -Path .env -Pattern '^(APP_URL|PORT|DMS_SESSION_COOKIE_SECURE)=' | ForEach-Object { $_.Line }
```

> Berkas `.env` berisi rahasia. Jangan dikirim lewat chat atau email.

## 5. Nyalakan basis data

```powershell
cd D:\dms-kepser\infra\docker\postgres
docker compose -f docker-compose.server.yml up -d
Start-Sleep -Seconds 25
docker inspect -f "{{.State.Health.Status}}" kepser-postgres
cd D:\dms-kepser
```

Pertama kali, Docker mengunduh PostgreSQL 16 lebih dulu.

**Harus muncul:** `healthy`. Bila masih `starting`, tunggu sebentar lalu ulangi baris `docker inspect`.

## 6. Buat tabel dan akun pertama

```powershell
pnpm db:local:migrate
```

**Harus muncul:** `migrations applied successfully!`

Lalu buat akun sementara. Anda akan diminta mengetik kata sandi; pakai yang kuat dan ingat baik-baik:

```powershell
$env:DMS_DEV_SEED_PASSWORD = Read-Host "Kata sandi sementara untuk dev.admin"
$env:DMS_DEV_SEED_PASSWORD_HASH = pnpm --silent auth:hash-password
pnpm db:local:seed
$env:DMS_DEV_SEED_PASSWORD = $null
$env:DMS_DEV_SEED_PASSWORD_HASH = $null
docker exec kepser-postgres psql -U kepser -d kepser -Atc "SELECT username FROM auth.users ORDER BY 1;"
```

**Harus muncul:** `Seed foundation completed.`, lalu `dev.admin` dan `dev.multirole`.

Langkah ini hanya dijalankan **sekali**. Jangan diulang setelah DMS dipakai, karena kedua akun itu akan aktif lagi.

## 7. Bangun dan coba

```powershell
pnpm build
pnpm start
```

**Harus muncul:** `Listening on: http://...`. Jendela ini memang tampak diam selama aplikasi menyala.

Di server, buka `http://localhost:3000` dan login sebagai `dev.admin` dengan kata sandi dari langkah 6. Bila berhasil, kembali ke PowerShell
dan tekan `Ctrl+C` untuk menghentikannya. Bila ditanya `Terminate batch job (Y/N)?`, ketik `Y`.

## 8. Buka untuk komputer pegawai

```powershell
Get-NetConnectionProfile | Select-Object InterfaceAlias, NetworkCategory
New-NetFirewallRule -DisplayName "DMS Kepser 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Domain,Private
```

**Harus muncul:** `NetworkCategory` bertuliskan `Private` atau `DomainAuthenticated`. Bila `Public`, ubah lewat Settings → Network & internet →
jaringan yang dipakai → **Private network**. Lakukan hanya bila server memang tersambung ke jaringan kantor.

Supaya server tidak tertidur saat tersambung listrik:

```powershell
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
```

## 9. Nyalakan otomatis

Di langkah 7 aplikasi sudah bisa berjalan, tetapi ikut mati saat jendela PowerShell-nya ditutup atau server restart. Langkah ini menaruh
pintasan di folder **Startup** Windows, supaya DMS menyala sendiri setiap kali akun ini login.

```powershell
[IO.File]::WriteAllText("D:\dms-kepser\start-dms.cmd", @'
@echo off
title DMS Kepser - JANGAN DITUTUP
cd /d D:\dms-kepser
if not exist logs mkdir logs
echo DMS Kepser sedang berjalan. Jangan tutup jendela ini.
node --env-file=.env .output\server\index.mjs >> logs\dms.log 2>&1
'@)

$pintasan = (New-Object -ComObject WScript.Shell).CreateShortcut("$([Environment]::GetFolderPath('Startup'))\DMS Kepser.lnk")
$pintasan.TargetPath = "D:\dms-kepser\start-dms.cmd"
$pintasan.WorkingDirectory = "D:\dms-kepser"
$pintasan.WindowStyle = 7
$pintasan.Save()
Start-Process "D:\dms-kepser\start-dms.cmd" -WindowStyle Minimized
```

**Harus muncul:** jendela kecil **DMS Kepser - JANGAN DITUTUP** di taskbar. Selama jendela itu ada, DMS menyala. Menutupnya atau *Sign out* dari
Windows mematikan DMS. Mengunci layar (`Win+L`) aman.

Tunggu 15 detik, lalu periksa:

```powershell
try { Invoke-WebRequest http://localhost:3000/api/auth/login -Method Post -ContentType 'application/json' -Headers @{ Origin = 'http://localhost:3000' } -Body '{"identifier":"cek.koneksi","password":"cek-koneksi"}' -UseBasicParsing } catch { "Kode: $([int]$_.Exception.Response.StatusCode)" }
```

**Harus muncul:** `Kode: 401`. Perintah ini mencoba akun yang tidak ada, jadi penolakan `401` berarti aplikasi **dan** basis datanya sehat.

- `Kode: 0` berarti aplikasi belum menyala.
- `Kode: 500` berarti basis datanya bermasalah.

Untuk mematikan lalu menyalakan lagi, misalnya setelah mengubah `.env`, tutup jendela **DMS Kepser** itu, lalu klik dua kali
`D:\dms-kepser\start-dms.cmd`.

## 10. Uji dengan restart

Langkah ini **jangan dilewati**.

1. Restart server.
2. Login ke Windows dengan akun yang sama. Docker dan DMS baru menyala setelah itu.
3. Tunggu 3 menit.
4. Dari **komputer lain**, buka `http://<alamat IP server>:3000`, lalu **login** sebagai `dev.admin`.

Harus benar-benar login, bukan hanya melihat halamannya. Halaman login tetap terbuka walau basis datanya mati.

> Setiap kali server menyala lagi, misalnya setelah listrik padam, harus ada yang login ke Windows dengan akun ini,
> dan jendela **DMS Kepser** tidak boleh ditutup. Beri tahu petugas di kantor.

## 11. Akun asli dan data awal

1. Login sebagai `dev.admin` → menu **Pengguna**. Buat satu akun **ADMIN** untuk pengelola, lalu akun pegawai beserta perannya. ADMIN tidak
   bisa digabung dengan peran lain.
2. Logout, lalu login dengan akun ADMIN yang baru. **Nonaktifkan `dev.admin` dan `dev.multirole`.**
3. Isi **data master**: fungsi, kegiatan, komponen, jenis, kategori, dan detail permintaan, serta kelengkapan dokumen. Ubah atau nonaktifkan
   semua contoh berawalan "Dev".
4. Tetapkan **PJ Kegiatan** untuk tiap kegiatan.
5. Isi **klasifikasi arsip**, dan nonaktifkan klasifikasi `DEV`.
6. Isi identitas satker di **Pengaturan**.
7. Coba satu alur penuh: Pegawai mengajukan dokumen → PPK → PPSPM → Kepala Sub Bagian Umum memberkaskan.

## 12. Cadangkan

Lakukan sekali sekarang, lalu ulangi berkala, misalnya setiap minggu. Ganti `E:` dengan flashdisk atau disk lain.

```powershell
cd D:\dms-kepser
$cadangan = "E:\backup-dms\$(Get-Date -Format 'yyyyMMdd-HHmm')"
New-Item -ItemType Directory -Force $cadangan | Out-Null
docker exec kepser-postgres pg_dump -U kepser -d kepser -Fc -f /tmp/dms-db.dump
docker cp kepser-postgres:/tmp/dms-db.dump "$cadangan\dms-db.dump"
docker exec kepser-postgres rm /tmp/dms-db.dump
robocopy D:\dms-data\storage "$cadangan\storage" /E /NFL /NDL /NJH /R:2 /W:2
Copy-Item .env, .env.migration $cadangan
Get-ChildItem $cadangan
```

**Harus muncul:** `dms-db.dump` (bukan 0 byte), `storage`, `.env`, dan `.env.migration`. Cadangan ini memuat rahasia, jadi simpan di tempat aman.

## 13. Google Drive (opsional, boleh di hari lain)

Kerjakan setelah langkah 10 lolos. Ikuti `panduan-instalasi-server-satker.md` **langkah 11**, dengan dua catatan:

- Pakai akun Google kantor dan **kunci robot khusus kantor**, bukan yang dipakai di laptop.
- Setelah mengubah `.env`, matikan dan nyalakan aplikasinya (akhir langkah 9).

---

## Bila ada galat

| Pesan atau gejala | Penyebab | Yang dilakukan |
|---|---|---|
| `running scripts is disabled on this system` | Windows menolak skrip | Jalankan baris `Set-ExecutionPolicy` di langkah 2 |
| `node`, `pnpm`, atau `git` `is not recognized` | PowerShell dibuka sebelum programnya terpasang | Tutup dan buka lagi PowerShell |
| `error during connect` atau `cannot connect to the Docker daemon` | Docker Desktop belum menyala | Buka Docker Desktop, tunggu *running*, ulangi |
| `Repository not found` saat `git clone` | Akun GitHub tidak punya akses | Login dengan akun yang benar |
| `password authentication failed` | Kata sandi di `.env` berbeda dengan saat basis data pertama dibuat | Lihat di bawah tabel |
| `ECONNREFUSED` | Basis data belum menyala | `docker start kepser-postgres`, tunggu `healthy` |
| Login menampilkan `Internal Server Error` | Aplikasi tidak tersambung ke basis data | Sama dengan baris di atas |
| Di server bisa login, dari komputer lain kembali ke halaman login | `DMS_SESSION_COOKIE_SECURE=false` tidak ada di `.env` | Tambahkan, lalu matikan dan nyalakan aplikasi |
| Di server terbuka, dari komputer lain tidak | Firewall, jaringan *Public*, atau alamat IP salah | Ulangi langkah 8; periksa IP |
| `Terlalu banyak percobaan login` | Salah kata sandi 5 kali | Tunggu 15 menit |
| `Kode: 0` di langkah 9, atau jendela DMS langsung hilang | Aplikasi gagal menyala, atau port 3000 masih dipakai jendela dari langkah 7 | Tutup jendela langkah 7, klik dua kali `start-dms.cmd`. Bila tetap, lihat `logs\dms.log` |

**Ingin mengulang basis data dari awal**, misalnya karena `password authentication failed`? Perintah ini **menghapus seluruh isi basis data
secara permanen**. Pakai hanya selama DMS belum dipakai dan belum ada data yang diisi:

```powershell
cd D:\dms-kepser\infra\docker\postgres
docker compose -f docker-compose.server.yml down -v
```

Lalu ulangi dari langkah 5.

Saat meminta bantuan, kirim foto pesannya, nomor langkahnya, dan hasil `Get-Content D:\dms-kepser\logs\dms.log -Tail 60`. Jangan mengirim
isi `.env`.

## Selesai bila

- [ ] Setelah restart, login dari komputer lain berhasil.
- [ ] Akun ADMIN asli sudah ada, `dev.admin` dan `dev.multirole` sudah nonaktif.
- [ ] Satu alur dokumen penuh sudah dicoba.
- [ ] Cadangan pertama sudah ada di disk lain.
- [ ] Petugas tahu bahwa setelah server menyala harus ada yang login ke Windows, dan jendela DMS tidak boleh ditutup.

Di panduan itu, "End" dan "Run" di Task Scheduler berarti menutup jendela DMS dan menjalankan `start-dms.cmd`. Masalah login di kemudian hari: `panduan-instalasi-server-satker.md` langkah 14. Memperbarui ke versi baru: langkah 13. Semua perintahnya berlaku
untuk server ini, hanya port basis datanya **5433**.
