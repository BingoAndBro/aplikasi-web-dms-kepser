"""Isi Buku Panduan Admin. Jalankan: python docs/buku-panduan/skrip/buku_admin.py"""
from buku import Buku

b = Buku(
    "Buku Panduan Admin DMS Kepser",
    "Memasang, mengelola, mengamankan, dan memulihkan DMS",
    "Untuk administrator aplikasi dan petugas yang menjaga komputer server. Buku ini memuat cara kerja server, jadi jangan dibagikan ke semua pegawai. Pegawai memakai Buku Panduan Pengguna DMS Kepser.",
)
SKRIP = r"cd D:\dms-kepser\docs\buku-panduan\skrip-admin"

# ================================================================== 1
b.h1("Mulai dari sini")
b.h2("Cari yang Anda perlukan")
b.tabel(["Keadaan", "Buka"], [
    ["Memasang DMS di komputer baru", "Bab 2, 3, dan 4"],
    ["Menambah pegawai, kegiatan, atau mengatur aplikasi", "Bab 5"],
    ["Pekerjaan harian, mingguan, dan bulanan", "Bab 6"],
    ["Mencadangkan dan memulihkan data", "Bab 7"],
    ["**Ada masalah sekarang**", "**Bab 10**"],
    ["Memperbarui versi atau pindah komputer server", "Bab 11"],
    ["Ganti admin, pegawai pindah, atau tahun anggaran baru", "Bab 12"],
], [10, 6])

b.h2("Tugas dan batas admin")
b.poin(
    "Admin mengelola akun, penugasan PJ Kegiatan, data referensi, tautan, tampilan, dan koneksi Google Drive.",
    "Admin **tidak bisa membaca, memeriksa, atau mengubah dokumen**. Role Administrator juga tidak bisa digabung dengan role lain.",
    "Admin yang juga mengajukan dokumen perlu **dua akun**: satu akun admin dan satu akun pegawai.",
    "Siapkan **minimal dua akun admin** yang dipegang dua orang, supaya kantor tidak terkunci bila salah satunya berhalangan.",
)

b.h2("Di mana data DMS disimpan")
b.gambar("admin/letak-data", "Letak data DMS")
b.tabel(["Bagian", "Letak", "Isinya", "Bila hilang"], [
    ["Basis data", "Docker, container `kepser-postgres`", "Akun, data dokumen, status, dan riwayat", "Hanya bisa kembali dari cadangan"],
    ["Folder lampiran", "`D:\\dms-data\\storage`", "Semua file yang diunggah", "Dari cadangan, sebagian dari Google Drive"],
    ["Konfigurasi", "`D:\\dms-kepser\\.env`", "Alamat, password basis data, dan kunci rahasia", "Dari cadangan"],
    ["Aplikasi", "`D:\\dms-kepser`", "Program DMS", "Ambil lagi dari GitHub"],
    ["Google Drive", "Folder `DMS Kepser` di akun Google kantor", "Salinan dokumen yang sudah selesai", "DMS mengunggahnya lagi dari server"],
], [2.6, 4.6, 4.6, 4.2])
b.kotak("penting", "**Google Drive bukan cadangan.** Isinya hanya dokumen yang sudah selesai, tanpa akun, status, riwayat, dan dokumen yang masih berjalan. File yang dihapus di DMS juga ikut terhapus di sana. Satu-satunya penyelamat bila server rusak adalah cadangan di Bab 7.")

b.h2("Cara memakai perintah di buku ini")
b.poin(
    "Login ke Windows di **komputer server** dengan akun yang menjalankan DMS.",
    "Buka **PowerShell sebagai Administrator**: Start, ketik `PowerShell`, klik kanan, lalu pilih Run as administrator.",
    "Salin satu kotak perintah, tempel, tekan Enter, lalu cocokkan hasilnya. Bila berbeda, **berhenti** dan buka Bab 10.",
    "Buku ini memakai drive `D:` untuk DMS, `E:` untuk disk cadangan, dan alamat contoh `192.168.1.10`. Ganti sesuai keadaan server Anda.",
)
b.p("Buku ini memakai beberapa skrip siap pakai supaya Anda tidak perlu mengetik perintah panjang. Letaknya di `D:\\dms-kepser\\docs\\buku-panduan\\skrip-admin`, dan daftarnya ada di Lampiran A.")

# ================================================================== 2
b.h1("Memasang DMS di server baru")
b.p("Untuk komputer yang **belum pernah** dipasangi DMS. Bila DMS sudah ada dan hanya ingin diperbarui, buka Bab 11.")

b.h2("Siapkan dulu")
b.centang(
    "Komputer Windows 10 atau 11, 64-bit. **Bukan Windows Server**, karena Docker Desktop tidak mendukungnya",
    "RAM minimal 8 GB dan ruang kosong minimal 50 GB",
    "Sambungan internet di server",
    "**Alamat IP tetap** dari pengelola jaringan. Bila alamatnya berubah-ubah, pegawai tidak bisa membuka DMS",
    "Akun GitHub yang punya akses ke repo `aplikasi-web-dms-kepser`",
    "Dua disk eksternal untuk cadangan, dipakai bergantian",
    "Kepastian lisensi Docker Desktop. Ketentuannya mewajibkan instansi pemerintah berlangganan. Bila tidak bisa, pakai PostgreSQL tanpa Docker (`docs\\panduan-instalasi-server-satker.md`, Lampiran A). Skrip di buku ini memerlukan Docker",
    "UPS, supaya server tidak mati mendadak saat listrik padam (sangat disarankan)",
)

b.h2("Periksa isi komputer")
b.kode(r"""Test-Path D:\
Test-Path D:\dms-kepser
node -v
git --version
docker version --format "Docker {{.Server.Version}}"
docker ps -a --filter "name=kepser-postgres"
Get-NetTCPConnection -LocalPort 3000,5433 -State Listen -ErrorAction SilentlyContinue""")
b.tabel(["Baris", "Harus muncul", "Bila tidak"], [
    ["`Test-Path D:\\`", "`True`", "Server tidak punya drive D. Ganti semua `D:\\` di buku ini menjadi `C:\\`, dan tambahkan pilihan letak folder pada skrip (Lampiran A)"],
    ["`Test-Path D:\\dms-kepser`", "`False`", "`True` berarti DMS pernah dipasang. **Berhenti**"],
    ["`node`, `git`, `docker`", "Nomor versi. Node harus `v24` atau `v22`", "Pasang di langkah berikutnya"],
    ["`docker ps`", "Tidak ada baris `kepser-postgres`", "Basis data DMS pernah dibuat. **Berhenti**"],
    ["Port 3000 dan 5433", "Kosong", "Port dipakai aplikasi lain. **Berhenti** dan cari tahu dulu"],
], [4.2, 4.8, 7])

b.h2("Pasang program yang diperlukan")
b.langkah(
    "**Node.js 24**: unduh dari nodejs.org, pilih versi 24 (Windows Installer .msi, 64-bit), pasang dengan pilihan bawaan. Bila sudah ada Node.js versi lain, pastikan tidak dipakai aplikasi lain sebelum menggantinya.",
    "**Git**: unduh dari git-scm.com, pasang dengan pilihan bawaan.",
    "**Docker Desktop**: unduh dari docker.com, pasang dengan pilihan WSL 2, lalu restart bila diminta.",
    "Buka Docker Desktop dan tunggu sampai berstatus running.",
    "Buka Settings, General, lalu centang **Start Docker Desktop when you sign in**.",
)
b.gambar("admin/ss-docker-berjalan", "Docker Desktop sudah berjalan")
b.gambar("admin/ss-docker-autostart", "Docker Desktop menyala sendiri saat login")
b.p("Tutup PowerShell, buka lagi sebagai Administrator, lalu jalankan:")
b.kode(r"""Set-ExecutionPolicy -Scope CurrentUser RemoteSigned -Force
npm install -g pnpm@10.33.0
node -v
pnpm -v
git --version
docker version --format "Docker {{.Server.Version}}" """)
b.p("**Harus muncul:** empat nomor versi, dan pnpm harus `10.33.0`.")

b.h2("Ambil aplikasi")
b.kode(r"""cd D:\
git clone https://github.com/BingoAndBro/aplikasi-web-dms-kepser.git dms-kepser
cd D:\dms-kepser
pnpm install --frozen-lockfile""")
b.p("Login GitHub akan terbuka di peramban. **Harus muncul:** `Done in ...` di baris terakhir. Peringatan `Ignored build scripts` boleh diabaikan.")

b.h2("Buat konfigurasi")
b.p("Cari alamat IP server. Pakai baris Ethernet atau Wi-Fi, abaikan vEthernet:")
b.kode("Get-NetIPAddress -AddressFamily IPv4 | Select-Object IPAddress, InterfaceAlias, PrefixOrigin")
b.p("Bila `PrefixOrigin` bertuliskan `Dhcp`, alamat itu masih bisa berubah. Minta pengelola jaringan menetapkannya. Lalu jalankan dengan alamat server Anda:")
b.kode(SKRIP + "\n" + r".\siapkan-konfigurasi.ps1 -Ip 192.168.1.10")
b.p("**Harus muncul:** `Konfigurasi selesai dibuat untuk alamat ...`. Password basis data dan kunci rahasia dibuat acak dan disimpan di `.env`.")
b.kotak("jangan", "Jangan mengirim isi `.env` lewat chat atau email, dan jangan memotretnya. Isinya setara dengan kunci ke seluruh data DMS.")

b.h2("Nyalakan basis data")
b.kode(r"""cd D:\dms-kepser\infra\docker\postgres
docker compose -f docker-compose.server.yml up -d
Start-Sleep -Seconds 25
docker inspect -f "{{.State.Health.Status}}" kepser-postgres""")
b.p("**Harus muncul:** `healthy`. Bila masih `starting`, tunggu sebentar, lalu ulangi baris terakhir.")

b.h2("Buat tabel dan akun pertama")
b.kode(r"""cd D:\dms-kepser
pnpm db:local:migrate""")
b.p("**Harus muncul:** `migrations applied successfully!`. Lalu buat akun sementara. Anda diminta mengetik password, pakai yang kuat dan ingat baik-baik:")
b.kode(r"""$env:DMS_DEV_SEED_PASSWORD = Read-Host "Password sementara untuk dev.admin"
$env:DMS_DEV_SEED_PASSWORD_HASH = pnpm --silent auth:hash-password
pnpm db:local:seed
$env:DMS_DEV_SEED_PASSWORD = $null
$env:DMS_DEV_SEED_PASSWORD_HASH = $null""")
b.p("**Harus muncul:** `Seed foundation completed.`")
b.kotak("jangan", "Jangan menjalankan `pnpm db:local:seed` lagi setelah DMS dipakai. Perintah itu mengaktifkan kembali akun `dev.admin` dan `dev.multirole`.")

b.h2("Bangun dan nyalakan aplikasi")
b.kode("pnpm build\n" + SKRIP + "\n" + r".\nyalakan-otomatis.ps1")
b.p("Skrip ini membuat `start-dms.cmd`, memasang pintasannya di folder Startup Windows, lalu menyalakan DMS. Di taskbar muncul jendela **DMS Kepser - JANGAN DITUTUP**.")
b.gambar("admin/ss-jendela-dms", "Jendela DMS yang tidak boleh ditutup")
b.kotak("penting", "Selama jendela itu ada, DMS menyala. Menutup jendelanya atau **Sign out** dari Windows mematikan DMS. Mengunci layar dengan **Win+L** aman.")

b.h2("Buka untuk komputer pegawai")
b.kode(r"""Get-NetConnectionProfile | Select-Object InterfaceAlias, NetworkCategory
New-NetFirewallRule -DisplayName "DMS Kepser 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Domain,Private
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0""")
b.p("`NetworkCategory` harus `Private` atau `DomainAuthenticated`. Bila `Public`, ubah di Settings, Network & internet, pilih jaringannya, lalu **Private network**. Dua baris terakhir mencegah server tertidur.")
b.gambar("admin/ss-jaringan-private", "Jaringan kantor disetel Private")

b.h2("Periksa, lalu uji dengan restart")
b.kode(SKRIP + "\n" + r".\periksa-dms.ps1")
b.p("Baris **Uji sambungan** harus bertuliskan `401 = SEHAT`. Setelah itu lakukan uji ini, **jangan dilewati**:", rapat=True)
b.langkah(
    "Restart server, lalu login ke Windows dengan akun yang sama.",
    "Tunggu 3 menit.",
    "Dari **komputer lain**, buka `http://192.168.1.10:3000` dan benar-benar **login** sebagai `dev.admin`. Halaman login tetap terbuka walau basis datanya mati, jadi melihat halamannya saja belum cukup.",
)
b.p("Lanjutkan ke Bab 4 untuk menyiapkan isi aplikasi. Google Drive (Bab 3) bisa dikerjakan kemudian.")

# ================================================================== 3
b.h1("Menghubungkan Google Drive")
b.p("Bagian ini opsional. Setelah terhubung, setiap dokumen yang selesai, **termasuk dokumen lama**, otomatis disalin ke Google Drive kantor, dan pegawai bisa membukanya dari luar kantor.")
b.tabel(["Yang dibuat", "Fungsinya"], [
    ["Akun Google kantor", "Tempat arsip disimpan. Pakai akun milik kantor, bukan akun pribadi, dan catat siapa yang memegang akses pemulihannya"],
    ["OAuth client", "Izin bagi DMS untuk menyimpan file di akun itu. DMS hanya bisa melihat file yang dibuatnya sendiri"],
    ["Akun robot (service account)", "Memberi dan mencabut akses pegawai ke folder arsip"],
], [5, 11])
b.kotak("penting", "Periksa kapasitas akun Google. Akun gratis hanya mendapat 15 GB, dibagi dengan Gmail dan Google Photos.", "Tampilan Google Cloud Console sering berubah. Bila nama menunya berbeda, cari nama yang paling mirip.")

b.h2("Siapkan Google Cloud")
b.langkah(
    "Buka `console.cloud.google.com` dengan akun Google kantor. Buat project baru, misalnya `dms-kepser`.",
    "Buka **APIs & Services**, **Library**, cari **Google Drive API**, lalu klik **Enable**.",
    "Buka **Google Auth Platform** (dulu bernama OAuth consent screen). Isi nama aplikasi dan email kantor, lalu pilih **External**.",
    "Di bagian **Audience**, klik **Publish app** sampai statusnya **In production**.",
    "Di bagian **Clients**, klik **Create client**, pilih tipe **Desktop app**, lalu buat.",
    "Salin **Client ID** dan **Client secret** saat itu juga ke tempat aman. Client secret bisa jadi tidak ditampilkan lagi.",
)
b.gambar("admin/ss-google-drive-api", "Google Drive API sudah diaktifkan")
b.gambar("admin/ss-google-publish", "Aplikasi OAuth berstatus In production")
b.gambar("admin/ss-google-oauth-client", "Membuat OAuth client tipe Desktop app")
b.kotak("penting", "Jangan membiarkan statusnya **Testing**. Dalam mode itu Google memutus akun setiap 7 hari.")

b.h2("Buat akun robot")
b.langkah(
    "Di Google Cloud Console, buka **IAM & Admin**, **Service Accounts**, lalu **Create service account**.",
    "Isi nama, misalnya `dms-kepser-robot`, lalu klik **Done**. Tidak perlu memilih peran.",
    "Klik akun itu, buka **Keys**, **Add key**, **Create new key**, pilih **JSON**. Filenya terunduh.",
    "Buat folder `D:\\kunci-dms`, pindahkan file itu ke sana, dan beri nama `robot.json`.",
)
b.gambar("admin/ss-google-robot", "Akun robot di daftar Service Accounts")
b.gambar("admin/ss-google-kunci-json", "Membuat kunci JSON untuk robot")
b.p("Batasi folder kuncinya supaya hanya bisa dibuka akun Windows yang menjalankan DMS:")
b.kode(r"""$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls D:\kunci-dms /inheritance:r /grant:r "*${sid}:(OI)(CI)F" "SYSTEM:(OI)(CI)F"
Get-Content D:\kunci-dms\robot.json -TotalCount 1""")
b.p("**Harus muncul:** tanda `{`. Bila muncul `Access is denied`, jalankan `icacls D:\\kunci-dms /reset /T`, lalu ulangi.")
b.kotak("jangan", "Siapa pun yang memegang `robot.json` bisa membaca dan mengubah isi folder `DMS Kepser`. Jangan menaruhnya di folder aplikasi, flashdisk umum, chat, atau email. Hapus juga salinannya di folder Downloads.")

b.h2("Isi konfigurasi")
b.p("Buat kunci enkripsi, lalu buka `.env`:")
b.kode(r"""node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
notepad D:\dms-kepser\.env""")
b.p("Tambahkan empat baris ini di bagian bawah, ganti isinya, lalu simpan:")
b.kode(r"""GOOGLE_OAUTH_CLIENT_ID=isi-client-id
GOOGLE_OAUTH_CLIENT_SECRET=isi-client-secret
DMS_DRIVE_TOKEN_KEY=isi-kunci-enkripsi-tadi
DMS_DRIVE_ROBOT_KEY_FILE=D:/kunci-dms/robot.json""")
b.p("Pada baris terakhir pakai garis miring biasa (`/`). Setelah itu tutup jendela **DMS Kepser** dan klik dua kali `D:\\dms-kepser\\start-dms.cmd`.")

b.h2("Hubungkan akun Google")
b.gambar("admin/drive-belum", "Google Drive belum terhubung")
b.langkah(
    "Login ke DMS sebagai admin, buka **Pengaturan Aplikasi**, lalu klik **Hubungkan akun Google**.",
    "Klik **Buka halaman login Google** dan pilih **akun Google kantor**.",
    "Centang izin yang diminta, lalu klik **Izinkan**.",
    "Tab itu kemudian menampilkan halaman **gagal dimuat**. Itu normal. Salin seluruh alamat di bagian atas peramban, yang diawali `http://127.0.0.1:53682`.",
    "Kembali ke DMS, tempel alamatnya, lalu klik **Hubungkan**.",
)
b.gambar("admin/drive-hubungkan", "Tiga langkah menghubungkan akun Google", lebar=10.5)
b.gambar("admin/ss-google-izinkan", "Halaman izin Google")
b.gambar("admin/ss-google-gagal-dimuat", "Halaman gagal dimuat itu normal")
b.p("Alamat itu hanya berlaku sebentar. Bila lebih dari 10 menit atau DMS sempat dimatikan, ulangi dari langkah 1.")
b.p("DMS langsung membuat folder `DMS Kepser` dan mulai mengunggah. Pantau angkanya di Pengaturan Aplikasi. Bila muncul peringatan tentang akun robot, ikuti langkah di Bab 10.")
b.gambar("admin/ss-drive-folder", "Folder DMS Kepser di Google Drive kantor")
b.kotak("jangan", "Jangan menghubungkan akun Google kantor dari komputer selain server, misalnya laptop percobaan. Semua dokumen di komputer itu akan terunggah dan bercampur dengan arsip asli.")

# ================================================================== 4
b.h1("Menyiapkan isi aplikasi")
b.p("Kerjakan berurutan setelah instalasi selesai. Cara memakai setiap menunya ada di Bab 5.")
b.centang(
    "Login sebagai `dev.admin`, lalu buat akun **Administrator** untuk diri Anda dan satu admin cadangan",
    "Sign Out, lalu login dengan akun admin yang baru",
    "**Nonaktifkan `dev.admin` dan `dev.multirole`**",
    "Isi data referensi berurutan: Departemen Fungsi, Master Kegiatan, Master Komponen, Jenis Permintaan, Kategori Permintaan, Detail Permintaan, lalu Kelengkapan Dokumen",
    "Ubah atau hapus semua contoh berawalan Dev",
    "Buat akun semua pegawai beserta rolenya",
    "Tetapkan PJ Kegiatan untuk setiap kegiatan",
    "Minta Kepala Sub Bagian Umum mengisi **Master Klasifikasi Dokumen** dan menonaktifkan contoh `DEV`",
    "Isi identitas dan pilih tema di Pengaturan Aplikasi",
    "Coba satu dokumen sampai selesai: Pegawai, PPK, PPSPM, lalu Kepala Sub Bagian Umum",
    "Pasang cadangan harian dan **uji pulih** satu kali (Bab 7)",
    "Bagikan alamat DMS dan Buku Panduan Pengguna kepada pegawai",
)
b.kotak("tips", "Beri password awal yang berbeda untuk setiap pegawai, sampaikan langsung kepada orangnya, dan minta segera diganti. Ingatkan juga untuk mengisi email Google di Profil.")

# ================================================================== 5
b.h1("Menu admin")
b.gambar("admin/dashboard", "Dashboard Admin Sistem")
b.tabel(["Menu", "Kegunaan"], [
    ["Dashboard", "Ringkasan jumlah pengguna, role, dan kegiatan"],
    ["Master User", "Akun, role, password, dan penugasan PJ Kegiatan"],
    ["Departemen Fungsi", "Daftar fungsi di kantor"],
    ["Master Kegiatan", "Kegiatan di setiap fungsi"],
    ["Master Komponen", "Komponen di setiap kegiatan"],
    ["Jenis, Kategori, dan Detail Permintaan", "Tiga tingkat pilihan saat pegawai mengajukan dokumen"],
    ["Kelengkapan Dokumen", "Lampiran yang wajib dan opsional untuk setiap pilihan"],
    ["Profil", "Data diri dan password admin"],
    ["Log Aktivitas", "Riwayat aktivitas semua pengguna"],
    ["Tautan Dibagikan", "Semua tautan yang masih aktif"],
    ["Pengaturan Aplikasi", "Identitas, tema, dan Google Drive"],
], [6, 10])

b.h2("Master User")
b.gambar("admin/user", "Master User", [
    "Menambah akun.",
    "Mencari dan menyaring menurut status, role, atau PJ Kegiatan.",
    "Mengubah data, role, dan penugasan PJ Kegiatan.",
    "Mereset password.",
    "Menonaktifkan akun.",
])
b.h3("Menambah akun")
b.gambar("admin/user-tambah", "Menambah akun", [
    "Username: 3 sampai 30 karakter, huruf kecil, angka, titik, garis bawah, atau strip. Wajib memuat huruf.",
    "Nama lengkap, lalu NIP. Pegawai juga bisa login dengan NIP.",
    "Password awal, minimal 8 karakter.",
    "Hak akses. Pegawai otomatis terpilih untuk semua akun selain admin. Admin Sistem tidak bisa digabung.",
    "Menyimpan akun.",
], lebar=10.5)
b.h3("Mengubah akun dan menetapkan PJ Kegiatan")
b.p("Klik ikon pensil. Di bagian **Penugasan PJ Kegiatan**, pilih kegiatannya. Satu kegiatan hanya bisa punya satu PJ Kegiatan, jadi untuk menggantinya, lepas dulu dari pegawai lama, lalu pilih di pegawai baru.")
b.gambar("admin/user-ubah", "Mengubah akun", lebar=10.5)
b.kotak("catatan", "Admin tidak bisa mengisi atau mengubah email Google pegawai. Pegawai mengisinya sendiri di Profil, karena email itu memberi akses ke seluruh arsip.")
b.h3("Mereset password")
b.p("Klik ikon kunci, isi password baru, lalu sampaikan langsung kepada orangnya. Semua sesi login orang itu berakhir.")
b.gambar("admin/user-reset", "Mereset password", lebar=9.5)
b.h3("Menonaktifkan akun")
b.p("Pakai untuk pegawai yang pindah, pensiun, atau cuti panjang. Akun **tidak dihapus**, supaya riwayat dokumennya tetap utuh. Orang itu langsung keluar dari DMS, dan aksesnya ke arsip Google Drive dicabut otomatis. Akunnya bisa diaktifkan lagi kapan saja. Anda tidak bisa menonaktifkan akun sendiri.")
b.gambar("admin/user-nonaktif", "Menonaktifkan akun", lebar=8.5)

b.h2("Fungsi, kegiatan, dan komponen")
b.p("Isi berurutan, karena kegiatan berada di dalam fungsi dan komponen berada di dalam kegiatan. Tombol **Tambah** ada di kanan atas. Ikon pensil untuk mengubah dan ikon tempat sampah untuk menghapus.")
b.gambar("admin/fungsi", "Departemen Fungsi")
b.gambar("admin/fungsi-tambah", "Menambah fungsi", lebar=8.5)
b.gambar("admin/kegiatan", "Master Kegiatan")
b.gambar("admin/kegiatan-tambah", "Menambah kegiatan", lebar=8.5)
b.gambar("admin/komponen", "Master Komponen")
b.gambar("admin/komponen-tambah", "Menambah komponen", lebar=8.5)

b.h2("Jenis, kategori, dan detail permintaan")
b.p("Tiga tingkat ini menjadi pilihan saat mengajukan dokumen, misalnya **Perjalanan Dinas**, lalu **Translok**, lalu **Translok < 8 Jam**. Detail boleh dikosongkan bila tidak perlu.")
b.gambar("admin/jenis", "Jenis Permintaan")
b.gambar("admin/jenis-tambah", "Menambah jenis permintaan", lebar=8.5)
b.gambar("admin/kategori", "Kategori Permintaan")
b.gambar("admin/kategori-tambah", "Menambah kategori permintaan", lebar=8.5)
b.gambar("admin/detail", "Detail Permintaan")
b.gambar("admin/detail-tambah", "Menambah detail permintaan", lebar=8.5)

b.h2("Mengubah dan menghapus data referensi")
b.gambar("admin/hapus-dipakai", "Konfirmasi menghapus", lebar=8.5)
b.poin(
    "**Menghapus** fungsi, kegiatan, komponen, jenis, kategori, atau detail hanya menyembunyikannya dari pilihan. Dokumen lama tetap ada.",
    "Sebelum menghapus fungsi atau kegiatan, pastikan tidak ada dokumen yang masih berjalan di dalamnya.",
    "**Mengganti nama** fungsi atau kegiatan juga mengganti nama foldernya di Google Drive. Pakai hanya untuk memperbaiki salah ketik. Untuk kegiatan baru, buat data baru.",
    "Nama **fungsi** yang pernah dihapus tidak bisa dibuat lagi. Cara mengembalikannya ada di Bab 10.",
)

b.h2("Kelengkapan Dokumen")
b.p("Menentukan lampiran yang diminta saat pegawai mengajukan dokumen. Daftarnya dibedakan untuk PJ Kegiatan dan untuk anggota.")
b.langkah(
    "Pilih fungsi, kegiatan, dan komponen di sebelah kiri.",
    "Pilih jenis, kategori, dan detail di sebelah kanan.",
    "Klik **Tambah Dokumen PJ Kegiatan** atau **Tambah Dokumen Anggota**.",
    "Isi nama dokumen, pilih **Wajib** atau **Opsional**, lalu simpan.",
)
b.gambar("admin/kelengkapan", "Kelengkapan Dokumen")
b.gambar("admin/kelengkapan-tambah", "Menambah kelengkapan", lebar=9)
b.kotak("penting", "Kelengkapan berlaku untuk satu kombinasi saja. Setiap kombinasi baru perlu diisi, termasuk kegiatan baru di tahun anggaran baru.")

b.h2("Tautan Dibagikan")
b.p("Memuat semua tautan aktif dari semua pengguna. Anda melihat judul, pembuat, jumlah dokumen, dan email luar, tetapi tidak bisa membuka isinya.")
b.gambar("admin/tautan", "Tautan Dibagikan")
b.poin(
    "Penanda **Lewat 1 tahun**: tautan sudah lama. Tanyakan ke pembuatnya apakah masih perlu.",
    "Penanda **Akun nonaktif**: pembuatnya sudah tidak aktif. Biasanya aman dicabut.",
    "**Cabut** langsung mematikan tautan dan tidak bisa dibatalkan. Dokumennya tidak terhapus.",
)
b.gambar("admin/tautan-cabut", "Mencabut tautan", lebar=8.5)

b.h2("Pengaturan Aplikasi: identitas dan tema")
b.gambar("admin/pengaturan-tampilan", "Identitas dan tema aplikasi", [
    "Menyimpan judul dan sub-judul, misalnya nama sensus yang sedang berjalan.",
    "Tema warna: Sensus Ekonomi, Sensus Penduduk, atau Sensus Pertanian.",
])
b.gambar("admin/pengaturan-tema", "Konfirmasi mengganti tema", lebar=8.5)
b.kotak("penting", "Mengganti identitas atau tema **membuat semua pengguna keluar** dari DMS. Isian yang belum dikirim hilang. Lakukan di luar jam kerja.")

b.h2("Pengaturan Aplikasi: Google Drive")
b.gambar("admin/drive", "Google Drive sudah terhubung", [
    "Mengganti akun Google. Seluruh arsip diunggah ulang dan semua link berubah.",
    "Memutus akun Google.",
    "Jumlah dokumen terunggah, menunggu, gagal, dan yang filenya tidak ada di server.",
    "Memeriksa isi Drive sekarang juga. DMS juga memeriksanya sendiri setiap hari pukul 15.00 WIB.",
])
b.tabel(["Angka", "Artinya", "Tindakan"], [
    ["Menunggu", "Sedang diantrekan", "Wajar. Periksa lagi bila tidak berkurang sampai besok"],
    ["Gagal", "Sudah dicoba berkali-kali dan tidak berhasil", "Perbaiki penyebabnya (Bab 10), lalu klik **Coba lagi**"],
    ["File tidak ada di server", "Lampirannya hilang dari folder lampiran", "**Segera** buka Bab 10, bagian lampiran hilang"],
], [4, 5.5, 6.5])
b.gambar("admin/drive-ganti", "Mengganti akun Google", lebar=10)
b.gambar("admin/drive-putuskan", "Memutus akun Google", lebar=8.5)
b.kotak("jangan", "Jangan mengganti atau memutus akun hanya karena ada gangguan. Bila statusnya **Perlu dihubungkan ulang**, klik **Hubungkan ulang** dengan akun yang **sama**.")

b.h2("Log Aktivitas")
b.p("Menampilkan aktivitas semua pengguna pada dokumen. Pakai untuk menelusuri siapa melakukan apa dan kapan. Catatan ini tidak bisa diubah atau dihapus dari aplikasi.")
b.gambar("umum/log-aktivitas", "Log Aktivitas")

# ================================================================== 6
b.h1("Pekerjaan rutin")
b.h2("Setiap hari kerja")
b.centang(
    "Jendela **DMS Kepser** masih ada di taskbar server",
    "Cadangan semalam berhasil: lihat baris terakhir `E:\\backup-dms\\riwayat.txt`",
)
b.p("Keduanya bisa diperiksa sekaligus:")
b.kode(SKRIP + "\n" + r".\periksa-dms.ps1")
b.tabel(["Baris", "Yang diharapkan"], [
    ["Basis data", "`Up ... (healthy)`"],
    ["Aplikasi", "`menyala sejak ...`"],
    ["Alamat di .env dan Alamat komputer ini", "Keduanya memakai angka yang sama"],
    ["Ruang kosong", "Lebih dari 20 GB"],
    ["Cadangan terakhir", "`BERHASIL`, dengan tanggal terbaru"],
    ["Uji sambungan", "`401 = SEHAT`. Angka 401 memang benar, karena skrip mencoba akun yang tidak ada"],
], [6.5, 9.5])

b.h2("Setiap minggu")
b.centang(
    "Tukar disk cadangan. Yang satu dipasang, yang satu disimpan di ruangan atau gedung lain",
    "Buka Pengaturan Aplikasi dan pastikan angka **Gagal** dan **File tidak ada di server** adalah 0",
)
b.h2("Setiap bulan")
b.centang(
    "Jalankan **uji pulih** pada cadangan terbaru (Bab 7)",
    "Jalankan `.\\periksa-lampiran.ps1` dan pastikan hasilnya `Tidak ada di server: 0`",
    "Tinjau Tautan Dibagikan dan cabut yang tidak diperlukan",
    "Tinjau Master User: nonaktifkan pegawai yang sudah pindah dan periksa role yang tidak sesuai jabatan",
    "Pasang pembaruan Windows, restart, lalu uji login dari komputer lain",
    "Bersihkan sisa unggahan yang tidak jadi dikirim: di `D:\\dms-kepser`, jalankan `pnpm storage:sweep-pending`",
)
b.h2("Setiap tahun")
b.centang(
    "Siapkan kegiatan, komponen, dan kelengkapan untuk tahun anggaran baru (Bab 12)",
    "Perbarui PJ Kegiatan",
    "Simpan satu cadangan akhir tahun yang tidak ikut terhapus. Salin foldernya ke disk terpisah",
    "Ganti password semua akun admin dan akun Google kantor",
    "Periksa umur komputer server dan disk cadangan",
)

# ================================================================== 7
b.h1("Cadangan dan pemulihan")
b.h2("Aturan dasarnya")
b.poin(
    "**Tiga salinan**: data asli di server, satu cadangan di disk yang terpasang, dan satu di disk yang disimpan di tempat lain.",
    "Basis data dan folder lampiran harus dicadangkan **pada waktu yang sama**. Skrip di bawah sudah melakukannya.",
    "Disk cadangan yang selalu terpasang bisa ikut rusak terkena virus atau lonjakan listrik. Karena itu disknya harus ditukar.",
    "Cadangan yang belum pernah diuji belum bisa dipercaya.",
)

b.h2("Mencadangkan sekarang")
b.kode(SKRIP + "\n" + r".\cadangkan-dms.ps1 -Tujuan E:\backup-dms")
b.p("**Harus muncul:** `BERHASIL: E:\\backup-dms\\20261216-1700 (... lampiran, ... MB)`. DMS boleh tetap dipakai. Isi setiap cadangan:", rapat=True)
b.tabel(["Isi", "Keterangan"], [
    ["`dms-db.dump`", "Basis data, sudah dibaca ulang untuk memastikan tidak rusak"],
    ["`storage`", "Seluruh lampiran, jumlahnya sudah dibandingkan dengan aslinya"],
    ["`.env` dan `.env.migration`", "Konfigurasi dan kunci rahasia"],
    ["`versi.txt`", "Versi aplikasi saat dicadangkan"],
], [5, 11])
b.kotak("jangan", "Disk cadangan memuat seluruh dokumen dan kunci rahasia. Simpan di lemari terkunci, jangan dipinjamkan, dan jangan dipakai untuk keperluan lain.")
b.kotak("catatan", "Cadangan tidak memuat `D:\\kunci-dms\\robot.json`. Simpan satu salinannya di tempat aman, atau buat kunci baru bila hilang (Bab 10).")

b.h2("Mencadangkan otomatis setiap hari")
b.kode(SKRIP + "\n" + r".\jadwalkan-cadangan.ps1 -Tujuan E:\backup-dms -Jam 17:00")
b.p("Skrip ini membuat tugas **DMS Cadangan Harian** di Task Scheduler. Bila server mati pada jam itu, cadangan dikerjakan setelah server menyala dan akun Windows login. Uji sekali dengan menjalankan tugasnya:")
b.kode(r"""Start-ScheduledTask -TaskName "DMS Cadangan Harian"
Start-Sleep -Seconds 60
Get-Content E:\backup-dms\riwayat.txt -Tail 3""")
b.gambar("admin/ss-tugas-cadangan", "Tugas DMS Cadangan Harian di Task Scheduler")
b.poin(
    "Yang disimpan adalah 14 cadangan terakhir. Yang lebih lama dihapus otomatis, dan hanya setelah cadangan baru berhasil.",
    "Setiap cadangan adalah salinan penuh, jadi ruang yang diperlukan kira-kira ukuran folder lampiran dikali 14. Bila disknya kecil, tambahkan misalnya `-Simpan 7` saat menjadwalkan.",
    "Pastikan kedua disk yang ditukar memakai huruf drive yang sama, yaitu `E:`.",
)

b.h2("Menguji cadangan setiap bulan")
b.p("Uji ini memulihkan cadangan ke basis data sementara, lalu menghapusnya lagi. Data yang sedang dipakai tidak disentuh. Ganti nama foldernya dengan cadangan terbaru:")
b.kode(SKRIP + "\n" + r"""Get-ChildItem E:\backup-dms -Directory
.\pulihkan-dms.ps1 -Cadangan E:\backup-dms\20261216-1700 -Uji""")
b.p("**Harus muncul:** `Cadangan ini BISA dipulihkan.` Bandingkan juga **Isi cadangan** dengan **Isi sekarang**. Selisih kecil wajar, karena ada dokumen baru setelah cadangan dibuat.")

b.h2("Memulihkan semuanya dari cadangan")
b.kotak("penting", "Semua yang diisi **setelah** cadangan dibuat akan hilang dari DMS. Pakai hanya bila basis data rusak atau hilang. Bila yang hilang hanya file lampiran, pakai cara di Bab 10 yang tidak membuang data terbaru.")
b.langkah(
    "Beri tahu semua pengguna supaya berhenti memakai DMS.",
    "Bila basis datanya masih bisa dibaca, buat dulu satu cadangan dari keadaan sekarang.",
    "Tutup jendela **DMS Kepser**.",
    "Jalankan perintah di bawah dengan cadangan terbaru yang baik, lalu ketik `PULIHKAN` saat diminta.",
    "Nyalakan lagi dengan klik dua kali `D:\\dms-kepser\\start-dms.cmd`, lalu login dan buka beberapa dokumen beserta lampirannya.",
)
b.kode(SKRIP + "\n" + r".\pulihkan-dms.ps1 -Cadangan E:\backup-dms\20261216-1700")
b.p("Data sebelumnya **tidak dihapus**, hanya diganti namanya menjadi `kepser_lama_...` dan `storage-lama-...`. Biarkan minimal satu bulan.")

b.h3("Yang harus dilakukan setelah memulihkan")
b.centang(
    "Bila aplikasi sudah diperbarui sejak cadangan itu dibuat, jalankan `pnpm db:local:migrate` di `D:\\dms-kepser` sebelum menyalakan DMS",
    "Beri tahu pengguna sampai tanggal dan jam berapa datanya kembali",
    "Minta pengguna memasukkan lagi dokumen setelah waktu itu. Dokumen yang sempat selesai filenya masih ada di Google Drive, dan file lainnya ada di folder `storage-lama-...`",
    "Password dan role yang diubah setelah cadangan kembali ke yang lama. Periksa pegawai yang baru dinonaktifkan",
    "Dokumen yang dibatalkan atau dibersihkan setelah cadangan muncul lagi. Minta pemiliknya mengulanginya",
    "Buka Pengaturan Aplikasi dan klik **Periksa sekarang**",
)
b.kotak("catatan", "Dokumen yang dimasukkan ulang mendapat folder baru di Google Drive. Folder lamanya tidak dikelola DMS lagi. Hapus sendiri setelah dipastikan isinya sudah ada di folder baru.")

# ================================================================== 8
b.h1("Menjaga keamanan")
b.h2("Komputer server")
b.poin(
    "Letakkan di ruangan terkunci. Kunci layar dengan **Win+L** setiap kali ditinggal.",
    "Beri password yang kuat pada akun Windows, dan jangan dipakai bersama.",
    "Pakai hanya untuk DMS. Jangan untuk membuka email, menjelajah internet, atau memasang program lain.",
    "Nyalakan Windows Update dan antivirus. Atur **Active hours** supaya tidak restart sendiri di jam kerja.",
    "Nyalakan BitLocker bila tersedia, dan simpan kunci pemulihannya di luar server.",
    "Jangan membuka port `5433` di firewall. Basis data hanya boleh dipakai dari server itu sendiri.",
)
b.h2("Akun")
b.poin(
    "Satu orang satu akun. Jangan membuat akun bersama.",
    "Beri role sesuai jabatan dan cabut begitu jabatannya berganti.",
    "Nonaktifkan akun **pada hari** pegawai pindah atau berhenti.",
    "Pakai verifikasi dua langkah di akun Google kantor. Catat nomor dan email pemulihannya, dan pastikan masih dikuasai kantor.",
)
b.h2("Rahasia")
b.tabel(["Rahasia", "Letak", "Bila bocor"], [
    ["Password basis data dan kunci aplikasi", "`.env`, `.env.migration`, dan `infra\\docker\\postgres\\.env`", "Bab 10, rahasia bocor"],
    ["Kunci robot", "`D:\\kunci-dms\\robot.json`", "Buat kunci baru, hapus kunci lama"],
    ["Client secret Google", "`.env`", "Buat secret baru di Google Cloud"],
    ["Password akun admin", "Hanya di ingatan atau pengelola password", "Ganti di Profil"],
    ["Disk cadangan", "Lemari terkunci", "Anggap semua rahasia di atas ikut bocor"],
], [5, 6, 5])
b.h2("Jaringan dan HTTPS")
b.p("DMS saat ini memakai `http://`, jadi data yang lewat di jaringan kantor tidak terenkripsi. Karena itu:", rapat=True)
b.poin(
    "Jangan membuka DMS ke internet, termasuk lewat port forwarding atau layanan terowongan.",
    "Pisahkan Wi-Fi tamu dari jaringan kantor.",
    "Minta sertifikat HTTPS ke pengelola TI bila memungkinkan. Langkah pemasangannya ada di `docs\\panduan-instalasi-server-satker.md`, langkah 10.",
)

# ================================================================== 9
b.h1("Yang boleh dan tidak boleh dilakukan")
b.tabel(["Boleh", "Jangan"], [
    ["Menutup jendela DMS saat akan memperbarui atau memulihkan, setelah memberi tahu pengguna", "Menutup jendela DMS atau Sign out Windows di jam kerja"],
    ["Mengunci layar dengan Win+L", "Mematikan server langsung dari tombol daya atau mencabut kabelnya"],
    ["Menonaktifkan akun", "Menghapus data pengguna langsung dari basis data"],
    ["Mengubah dokumen hanya lewat aplikasi, oleh role yang berwenang", "Mengubah status, nominal, atau riwayat lewat perintah basis data"],
    ["Menambah file yang hilang ke folder lampiran mengikuti Bab 10", "Mengganti nama, memindahkan, atau merapikan isi `D:\\dms-data\\storage`"],
    ["Membuka folder `DMS Kepser` di Drive untuk melihat", "Menghapus, memindahkan, mengganti nama, atau membagikan folder itu dari Google Drive"],
    ["Menekan **Hubungkan ulang** dengan akun Google yang sama", "Mengganti akun Google tanpa keperluan"],
    ["`docker start kepser-postgres`", "`docker compose down -v`, `docker volume rm`, `docker system prune --volumes`, atau **Clean / Purge data** dan **Reset to factory defaults** di Docker Desktop. **Semuanya bisa menghapus seluruh basis data**"],
    ["`pnpm db:local:migrate` saat memperbarui", "`pnpm db:local:seed` setelah DMS dipakai"],
    ["Mencadangkan sebelum setiap perubahan besar", "Menghapus `kepser_lama_...` atau `storage-lama-...` sebelum satu bulan"],
    ["Mengirim foto hasil `periksa-dms.ps1` saat meminta bantuan", "Mengirim isi `.env`, `robot.json`, atau password"],
    ["Mencoba hal baru di komputer lain tanpa akun Google kantor", "Menyalakan salinan DMS di komputer lain dengan `.env` yang sama. Kedua DMS akan mengubah arsip Drive yang sama"],
], [7, 9])

# ================================================================== 10
b.h1("Bila ada masalah")
b.h2("Langkah pertama")
b.langkah(
    "**Jangan menghapus apa pun dan jangan memasang ulang.** Sebagian besar masalah selesai dengan menyalakan sesuatu yang mati.",
    "Jalankan pemeriksaan di bawah, lalu foto hasilnya.",
    "Cari gejalanya di bagian yang sesuai.",
)
b.kode(SKRIP + "\n" + r".\periksa-dms.ps1")
b.tabel(["Uji sambungan", "Artinya", "Buka"], [
    ["`401 = SEHAT`", "Server baik. Masalahnya di akun, jaringan, atau peramban", "10.3 dan 10.4"],
    ["`500 = BASIS DATA BERMASALAH`", "Aplikasi menyala, basis datanya tidak", "10.2"],
    ["`0 = APLIKASI MATI`", "Aplikasi tidak menyala", "10.2"],
], [6, 6.5, 3.5])
b.p("Bila penyebabnya belum jelas, lihat catatan aplikasi. Baris paling bawah adalah yang terbaru:")
b.kode(r"Get-Content D:\dms-kepser\logs\dms.log -Tail 60")

b.h2("DMS mati atau galat")
b.tabel(["Yang terjadi", "Penyebab", "Yang dilakukan"], [
    ["DMS mati setelah listrik padam atau server restart", "Belum ada yang login ke Windows", "Login dengan akun yang menjalankan DMS, tunggu 3 menit, lalu jalankan `periksa-dms.ps1`"],
    ["Jendela DMS tertutup", "Ditutup seseorang", "Klik dua kali `D:\\dms-kepser\\start-dms.cmd`"],
    ["Jendela DMS muncul lalu langsung hilang", "Aplikasi gagal menyala atau port 3000 sudah dipakai", "Jalankan `periksa-dms.ps1`. Bila aplikasinya sudah menyala, jendela kedua memang tidak diperlukan. Bila mati, baca `dms.log`"],
    ["Login menampilkan `Internal Server Error`", "Basis data mati", "Buka Docker Desktop dan tunggu running, lalu jalankan `docker start kepser-postgres`. Tunggu `healthy`. DMS tidak perlu dinyalakan ulang"],
    ["Docker Desktop tidak mau menyala", "WSL bermasalah atau disk penuh", "Periksa ruang kosong drive C, jalankan `wsl --update`, lalu restart. **Jangan** memilih Reset atau Purge data. Bila tetap gagal, buka 10.5"],
    ["`dms.log` memuat `ECONNREFUSED`", "Basis data belum menyala", "Sama dengan `Internal Server Error`"],
    ["`dms.log` memuat `password authentication failed`", "Password di `.env` berbeda dengan basis data", "Kembalikan `.env` dari cadangan. Bila tidak ada, setel ulang dengan cara di bawah tabel ini"],
    ["`dms.log` memuat `relation ... does not exist` atau `column ... does not exist`", "Aplikasi sudah baru, basis datanya belum", "Di `D:\\dms-kepser` jalankan `pnpm db:local:migrate`, lalu nyalakan ulang DMS"],
    ["DMS lambat", "Disk hampir penuh, RAM habis, atau banyak ekspor ZIP bersamaan", "Periksa ruang kosong dan Task Manager. Tutup program lain, lalu nyalakan ulang DMS di luar jam kerja"],
], [4.6, 4.2, 7.2])
b.h3("Menyetel ulang password basis data")
b.p("Perintah ini tidak mengubah data. Ketik `\\password kepser`, isi password baru dua kali, lalu ketik `\\q`. Pakai huruf dan angka saja.")
b.kode("docker exec -it kepser-postgres psql -U kepser -d kepser")
b.p("Setelah itu ganti password di baris `DATABASE_URL` pada `.env` **dan** `.env.migration`, lalu nyalakan ulang DMS.")

b.h2("Pegawai tidak bisa membuka DMS")
b.tabel(["Yang terjadi", "Penyebab", "Yang dilakukan"], [
    ["Semua pegawai tidak bisa, tetapi di server bisa dibuka", "Alamat IP server berubah, jaringan Public, atau firewall", "Bandingkan **Alamat di .env** dengan **Alamat komputer ini**. Bila berbeda, ikuti cara di bawah tabel. Bila sama, ulangi 2.10"],
    ["Hanya satu komputer yang tidak bisa", "Komputer itu tidak di jaringan kantor", "Periksa Wi-Fi atau kabelnya, matikan VPN, coba peramban lain"],
    ["Login berhasil lalu kembali ke halaman login", "Cookie ditolak", "Pastikan `.env` memuat `DMS_SESSION_COOKIE_SECURE=false` selama alamatnya `http://`, lalu nyalakan ulang. Bila hanya di satu komputer, hapus cookie dan periksa jamnya"],
    ["`Permintaan tidak diizinkan`", "Alamat yang dibuka berbeda dengan `APP_URL`", "Buka dengan alamat yang sama persis dengan `APP_URL`"],
    ["Tautan yang dibagikan tidak bisa dibuka", "`DMS_PUBLIC_BASE_URL` masih memakai alamat lama", "Samakan dengan alamat server, nyalakan ulang, lalu salin lagi tautannya dari Riwayat Tautan"],
], [4.6, 4.2, 7.2])
b.h3("Alamat IP server berubah")
b.langkah(
    "Minta pengelola jaringan mengembalikan alamat lama dan menetapkannya. Ini cara terbaik, karena alamat yang dipakai pegawai tidak berubah.",
    "Bila tidak bisa, buka `.env`, ganti alamat di `APP_URL` dan `DMS_PUBLIC_BASE_URL`, simpan, lalu nyalakan ulang DMS.",
    "Umumkan alamat baru. Tautan DMS yang pernah dikirim dengan alamat lama perlu dikirim ulang. Tautan Google Drive tidak terpengaruh.",
)

b.h2("Masalah akun dan data referensi")
b.tabel(["Yang terjadi", "Yang dilakukan"], [
    ["Pegawai lupa password", "Reset di Master User"],
    ["`Terlalu banyak percobaan login`", "Tunggu 15 menit. Bila mendesak, nyalakan ulang DMS"],
    ["`Akun Anda tidak aktif`", "Aktifkan di Master User bila memang masih bertugas"],
    ["`Akun tidak memiliki role aktif`", "Beri role di Master User"],
    ["Pegawai tidak menemukan kegiatan atau jenis permintaan", "Periksa apakah datanya ada dan berada di fungsi yang benar"],
    ["Daftar lampiran kosong saat mengajukan", "Kelengkapan untuk kombinasi itu belum diisi"],
    ["Kegiatan tidak bisa dipilih untuk PJ baru", "Masih dipegang PJ lama. Lepas dulu dari akun lamanya"],
    ["Akun salah role, lalu terlanjur memeriksa dokumen", "Perbaiki rolenya. Catat dokumennya dari Log Aktivitas, lalu minta pejabat yang benar memeriksa ulang"],
], [6.5, 9.5])
b.h3("Semua admin tidak bisa login")
b.p("Minta admin cadangan mereset password Anda. Bila tidak ada admin yang bisa masuk, jalankan di server, dengan username admin Anda:")
b.kode(SKRIP + "\n" + r".\ganti-sandi.ps1 -Akun nama.admin")
b.p("Akunnya juga diaktifkan lagi. Setelah masuk, ganti password lewat Profil. Bila muncul `tidak ditemukan`, lihat daftar username:")
b.kode('docker exec kepser-postgres psql -U kepser -d kepser -c "SELECT username, nama_lengkap, is_active FROM auth.users ORDER BY 1;"')
b.h3("Fungsi terhapus dan tidak bisa dibuat lagi")
b.p("DMS menampilkan `Gagal membuat fungsi` bila namanya pernah dipakai. Aktifkan lagi yang lama, dengan nama yang persis sama:")
b.kode("docker exec kepser-postgres psql -U kepser -d kepser -c \"UPDATE master.master_fungsi SET is_active = true WHERE nama = 'Sosial';\"")
b.p("**Harus muncul:** `UPDATE 1`. Kegiatan, komponen, jenis, kategori, dan detail yang terhapus cukup dibuat lagi dari menunya. Periksa juga kelengkapan dan PJ Kegiatannya.")

b.h2("Basis data hilang atau rusak")
b.p("**Tandanya:** `database \"kepser\" does not exist`, akun dan dokumen mendadak kosong, atau container `kepser-postgres` tidak ada.")
b.langkah(
    "**Berhenti memakai DMS** dan tutup jendelanya. Jangan mengisi data baru.",
    "Lihat apakah datanya sebenarnya masih ada. Bila volumenya muncul, kemungkinan hanya container-nya yang hilang:",
)
b.kode(r"""docker volume ls --filter "name=kepser"
docker ps -a --filter "name=kepser-postgres" """)
b.tabel(["Hasilnya", "Yang dilakukan"], [
    ["Container ada, statusnya `Exited`", "`docker start kepser-postgres`"],
    ["Container tidak ada, volume `kepser_postgres_data` ada", "Buat lagi containernya dengan perintah di 2.6. **Datanya masih ada** dan tidak perlu dipulihkan"],
    ["Keduanya tidak ada", "Buat basis data kosong dengan perintah di 2.6, lalu pulihkan dari cadangan (7.5)"],
    ["Container menyala, tetapi terus restart atau datanya galat", "Simpan dulu hasil `docker logs kepser-postgres --tail 100`, lalu pulihkan dari cadangan (7.5)"],
], [6.5, 9.5])
b.p("Bila Docker Desktop sendiri yang rusak dan harus dipasang ulang, anggap basis datanya hilang. Pasang Docker, kerjakan 2.6, lalu 7.5.")

b.h2("Folder atau file lampiran hilang")
b.p("**Tandanya:** lampiran tidak bisa dibuka, atau angka **File tidak ada di server** di Pengaturan Aplikasi lebih dari 0. Salinan di Google Drive **tidak** ikut terhapus.")
b.kotak("jangan", "Jangan memakai `pulihkan-dms.ps1` untuk masalah ini. Basis datanya masih baik, dan memulihkan semuanya akan membuang data terbaru.")
b.langkah(
    "Periksa **Recycle Bin** di server. Bila filenya ada di sana, klik kanan, lalu **Restore**. Selesai.",
    "Bila foldernya dipindahkan atau diganti namanya, kembalikan ke `D:\\dms-data\\storage`.",
    "Bila tidak ada, salin yang hilang dari cadangan terbaru. Perintah ini hanya menambah file yang tidak ada, dan tidak menimpa yang masih ada:",
)
b.kode(r"robocopy E:\backup-dms\20261216-1700\storage D:\dms-data\storage /E /XC /XN /XO /R:2 /W:2")
b.p("Lalu cari yang masih kurang, yaitu file yang diunggah setelah cadangan dibuat:")
b.kode(SKRIP + "\n" + r".\periksa-lampiran.ps1")
b.p("Bila hasilnya `Tidak ada di server: 0`, semua sudah kembali. Bila tidak, buka `D:\\dms-kepser\\logs\\lampiran-hilang.csv` dengan Excel. Untuk setiap baris:", rapat=True)
b.langkah(
    "Bila `folder_drive` terisi, buka link itu dengan akun Google kantor dan unduh file yang tertulis di `nama_di_drive`.",
    "Bila kosong, minta file aslinya kepada pengajunya.",
    "Simpan file itu di server dengan letak dan nama yang **persis sama** dengan kolom `simpan_sebagai`.",
    "Jalankan `periksa-lampiran.ps1` lagi sampai hasilnya 0.",
    "Di Pengaturan Aplikasi, klik **Coba lagi**, lalu **Periksa sekarang**.",
)
b.kotak("tips", "Bila file yang hilang milik dokumen yang masih diperiksa, cara paling mudah adalah meminta PPK atau PPSPM menolaknya, lalu pengaju mengunggah ulang lampirannya.")
b.h3("File ada tetapi rusak")
b.p("Bila file terbuka kosong atau galat, ganti hanya file itu dengan salinan dari cadangan atau Google Drive. Nama dan letaknya harus sama. Bila banyak file rusak sekaligus, curigai disk yang mulai rusak (10.9) atau virus (10.10).")

b.h2("Google Drive bermasalah")
b.h3("File atau folder di Drive hilang, dipindah, atau diganti nama")
b.p("Datanya aman, karena yang asli ada di server.")
b.langkah(
    "Buka **Pengaturan Aplikasi**, lalu klik **Periksa sekarang**. DMS mengembalikan yang hilang, salah nama, atau salah tempat.",
    "Tunggu sampai angka **Menunggu** menjadi 0.",
    "Folder yang sudah dihapus permanen dibuat ulang dengan **link baru**. Minta pengguna memakai tombol di Dashboard dan menyalin lagi link dari Riwayat Tautan.",
)
b.h3("Banyak isi Drive hilang sekaligus")
b.p("Bila yang hilang lebih dari 20 item dan lebih dari 10%, DMS berhenti dulu dan menunggu keputusan Anda.")
b.gambar("admin/drive-rem", "DMS menunggu keputusan admin")
b.langkah(
    "Buka Google Drive dengan akun kantor, lalu lihat **Trash**. Bila folder `DMS Kepser` ada di sana, klik **Restore**, lalu klik **Periksa sekarang** di DMS. Google mengosongkan Trash setelah 30 hari.",
    "Periksa apakah `GOOGLE_OAUTH_CLIENT_ID` di `.env` baru saja diganti. Dengan Client ID lain, DMS tidak bisa melihat file lamanya. Kembalikan yang lama, lalu nyalakan ulang.",
    "Periksa **Activity** di Google Drive untuk mencari siapa yang menghapus. Bila tidak dikenal, segera ganti password akun Google kantor.",
    "Bila memang terhapus permanen, klik **Buat ulang**. Semua dokumen diunggah lagi dari server.",
)
b.gambar("admin/drive-rem-konfirmasi", "Konfirmasi membuat ulang arsip", lebar=8.5)
b.h3("Akun perlu dihubungkan ulang")
b.p("Terjadi bila password Google diganti, izinnya dicabut, atau aplikasi OAuth masih berstatus Testing. Klik **Hubungkan ulang**, lalu ikuti 3.4 dengan akun yang **sama**. Arsip dilanjutkan, tidak diunggah dari awal. Bila terulang setiap minggu, ubah statusnya ke In production (3.1).")
b.gambar("admin/drive-hubung-ulang", "Akun Google perlu dihubungkan ulang")
b.h3("Peringatan akun robot")
b.p("Dokumen tetap tersalin, tetapi akses pegawai belum bisa diatur. Ikuti langkah di kartunya: buka Drive dengan akun kantor, bagikan folder `DMS Kepser` ke email robot sebagai **Editor**, lalu klik **Periksa sekarang**.")
b.gambar("admin/drive-robot", "Folder arsip belum dibagikan ke akun robot")
b.gambar("admin/ss-drive-bagikan-robot", "Membagikan folder DMS Kepser ke robot")
b.p("Bila pesannya menyebut kunci robot, periksa letak `robot.json` dan baris `DMS_DRIVE_ROBOT_KEY_FILE`. Bila filenya hilang, buat kunci JSON baru (3.2), ganti filenya, lalu nyalakan ulang DMS.")
b.h3("Ada yang gagal")
b.gambar("admin/drive-gagal", "Dokumen gagal dan penghapusan yang tertunda")
b.tabel(["Yang terjadi", "Yang dilakukan"], [
    ["Dokumen **Gagal**", "Pastikan internet server menyala, lalu klik **Coba lagi**"],
    ["**File tidak ada di server**", "Ikuti 10.6"],
    ["**Perlu dihapus manual di Drive**", "Klik **Coba lagi penghapusan yang gagal**. Bila tetap gagal, buka akun Google yang disebut dan hapus foldernya sendiri. Selama belum terhapus, linknya masih bisa dibuka orang"],
    ["`Kuota Google Drive penuh`", "Kosongkan Trash, Gmail, dan file lain yang bukan milik DMS, atau tambah kapasitas. Lalu klik **Coba lagi**. Jangan menghapus isi folder `DMS Kepser`"],
    ["Pegawai tidak bisa membuka arsip", "Minta pegawai memakai akun Google yang emailnya tertulis di Profil. Bila emailnya benar, klik **Periksa sekarang**"],
    ["Orang luar masih bisa membuka tautan yang sudah dicabut", "Periksa internet server dan bagian Perlu dihapus manual. File yang sudah diunduh tidak bisa ditarik kembali"],
    ["Dokumen yang dihapus di DMS masih ada di Drive", "Biasanya karena akunnya sedang terputus. Hubungkan lagi akun yang sama"],
], [6, 10])
b.h3("Akun Google kantor hilang atau dibajak")
b.langkah(
    "Pulihkan lewat `accounts.google.com/signin/recovery` dengan nomor dan email pemulihan.",
    "Bila berhasil, ganti passwordnya, keluarkan perangkat yang tidak dikenal, lalu klik **Hubungkan ulang** di DMS.",
    "Bila akunnya tidak bisa diselamatkan, siapkan akun Google baru, lalu pakai **Ganti akun**. Seluruh arsip diunggah ulang dari server dan semua link berganti, jadi tautan Drive perlu dicabut dan dibuat lagi.",
    "Bila akunnya dibajak, anggap isi arsipnya sudah dilihat orang lain dan laporkan ke pimpinan.",
)

b.h2("Salah hapus dan salah proses")
b.tabel(["Yang terjadi", "Bisa dikembalikan?"], [
    ["Akun dinonaktifkan", "**Bisa.** Aktifkan lagi di Master User"],
    ["Data referensi dihapus", "**Bisa.** Lihat 10.4"],
    ["Tautan dicabut", "**Tidak**, tetapi bisa dibuat tautan baru"],
    ["Dokumen salah ditolak", "**Bisa.** Pengaju mengirim ulang"],
    ["Dokumen salah disetujui PPSPM", "**Tidak bisa dari aplikasi.** Catat kesalahannya secara resmi dan diskusikan dengan pengembang"],
    ["Dokumen salah klasifikasi atau berkas terlanjur ditutup", "**Tidak bisa dari aplikasi.** Catat dan diskusikan dengan pengembang"],
    ["Dokumen dibatalkan pengajunya", "**Tidak.** Filenya masih bisa diambil dari cadangan sebelum pembatalan, lalu diajukan sebagai dokumen baru"],
    ["Lampiran dibersihkan atau berkas dimusnahkan", "**Tidak.** Filenya hanya ada di cadangan yang dibuat sebelumnya. Salin folder cadangan itu ke tempat lain sebelum terhapus otomatis"],
], [6.5, 9.5])
b.kotak("penting", "Cadangan hanya disimpan 14 kali terakhir. Begitu tahu ada file yang salah hapus, **segera** salin cadangan yang masih memuatnya ke disk lain.")

b.h2("Disk penuh atau mulai rusak")
b.h3("Disk penuh")
b.p("**Tandanya:** unggahan gagal, basis data berhenti, atau cadangan GAGAL. Kosongkan berurutan dari yang paling aman:", rapat=True)
b.langkah(
    "Recycle Bin, folder Downloads, dan file pemasangan lama.",
    "Sisa unggahan: `pnpm storage:sweep-pending` di `D:\\dms-kepser`.",
    "Catatan aplikasi. Tutup jendela DMS, hapus `D:\\dms-kepser\\logs\\dms.log`, lalu nyalakan lagi.",
    "Folder `storage-lama-...` yang umurnya lebih dari satu bulan dan sudah dipastikan tidak diperlukan.",
    "Minta PJ Kegiatan menjalankan Pembersihan Dokumen, dan Kepala Sub Bagian Umum menjalankan Pembersihan Berkas.",
    "Bila tetap kurang, tambah disk atau pindah server (11.3).",
)
b.h3("Disk mulai rusak")
b.p("**Tandanya:** Windows menawarkan Scan and repair, file tidak terbaca, atau disk berbunyi. **Segera cadangkan ke disk lain**, lalu ganti disknya. Periksa kesehatannya dengan:")
b.kode("Get-PhysicalDisk | Select-Object FriendlyName, MediaType, HealthStatus")
b.h3("Cadangan gagal")
b.tabel(["Pesan", "Yang dilakukan"], [
    ["`Disk tujuan E: tidak terpasang`", "Pasang disknya dan periksa huruf drive-nya"],
    ["`Basis data tidak bisa dicadangkan`", "Docker Desktop belum menyala (10.2), atau disk penuh"],
    ["`Ada lampiran yang gagal disalin` atau jumlahnya kurang", "Disk cadangan penuh atau rusak. Coba disk lain"],
    ["Tidak ada baris baru di `riwayat.txt`", "Buka Task Scheduler, lihat **DMS Cadangan Harian**. Bila tidak ada, jadwalkan lagi (7.3)"],
], [6.5, 9.5])

b.h2("Virus, pembobolan, atau rahasia bocor")
b.h3("File berubah nama atau terkunci (ransomware)")
b.langkah(
    "**Cabut kabel jaringan dan matikan Wi-Fi server sekarang juga.** Jangan dimatikan dulu, dan jangan memasang disk cadangan.",
    "Tutup jendela DMS supaya tidak ada yang tersalin ke Google Drive.",
    "Laporkan ke pengelola TI atau tim keamanan BPS. Jangan membayar tebusan.",
    "Siapkan komputer bersih, atau pasang ulang Windows. Jangan memakai lagi Windows yang terinfeksi.",
    "Periksa disk cadangan dengan antivirus di komputer lain, lalu pulihkan seperti pindah server (11.3) dengan cadangan **sebelum** kejadian.",
    "Ganti semua rahasia dan password seperti di bawah.",
)
b.h3("File .env, disk cadangan, atau server jatuh ke orang lain")
b.tabel(["Yang diganti", "Caranya", "Akibatnya"], [
    ["Password basis data", "Setel ulang (10.2)", "Tidak ada"],
    ["`DMS_FILE_TOKEN_SECRET`", "Buat nilai baru: `node -e \"console.log(require('crypto').randomBytes(48).toString('base64url'))\"`, ganti di `.env` dan `.env.migration`", "Halaman yang sedang terbuka perlu dimuat ulang"],
    ["Client secret Google", "Google Cloud, Clients, tambah secret baru lalu hapus yang lama. Client ID **jangan** diganti", "Perlu nyalakan ulang DMS"],
    ["`DMS_DRIVE_TOKEN_KEY`", "Buat nilai baru (3.3)", "Akun Google harus dihubungkan ulang"],
    ["Kunci robot", "Buat kunci baru, ganti `robot.json`, lalu **hapus kunci lama** di Google Cloud", "Perlu nyalakan ulang DMS"],
    ["Password admin dan pengguna", "Reset di Master User", "Semua perlu login lagi"],
    ["Tautan Tanpa login", "Cabut di Tautan Dibagikan", "Perlu dibagikan ulang"],
], [4, 7.5, 4.5])
b.p("Bila disk cadangan atau server yang hilang, isi dokumennya juga harus dianggap bocor. Laporkan ke pimpinan sesuai aturan keamanan informasi.")
b.h3("Password atau akun pegawai dipakai orang lain")
b.p("Reset passwordnya. Semua sesinya langsung berakhir. Lihat **Log Aktivitas** untuk mengetahui apa yang dilakukan, periksa tautan yang dibuatnya, dan pastikan email Google di Profilnya tidak diganti.")
b.h3("Tautan atau dokumen tersebar ke orang yang salah")
b.langkah(
    "Cabut tautannya di Tautan Dibagikan.",
    "Pada tautan Google Drive, pastikan tidak muncul di Perlu dihapus manual.",
    "Catat judul tautan, pembuat, email penerima, dan waktunya, lalu laporkan. File yang sudah diunduh tidak bisa ditarik.",
)

b.h2("Meminta bantuan")
b.p("Kirimkan:", rapat=True)
b.poin(
    "foto pesan yang muncul, dan halaman atau langkah saat kejadian;",
    "foto hasil `periksa-dms.ps1`;",
    "60 baris terakhir `dms.log`. Baca dulu, lalu tutupi bila ada nama orang atau dokumen;",
    "apa yang terakhir diubah sebelum masalah muncul.",
)
b.p("Jangan mengirim `.env`, `robot.json`, password, atau alamat `http://127.0.0.1:53682/...` dari Google.")

# ================================================================== 11
b.h1("Memperbarui dan memindahkan")
b.h2("Memperbarui ke versi baru")
b.p("DMS tidak bisa dipakai selama pembaruan. Kerjakan di luar jam kerja, berurutan, dan **berhenti bila ada yang galat**.")
b.langkah(
    "Beri tahu pengguna. Baca catatan versi dari pengembang, barangkali ada langkah tambahan.",
    "Cadangkan, dan pastikan hasilnya BERHASIL:",
)
b.kode(SKRIP + "\n" + r".\cadangkan-dms.ps1 -Tujuan E:\backup-dms")
b.p("Tutup jendela **DMS Kepser**, lalu ambil dan bangun versi baru. Jalankan satu baris demi satu baris:")
b.kode(r"""cd D:\dms-kepser
git pull
pnpm install --frozen-lockfile
pnpm db:local:migrate
pnpm build""")
b.tabel(["Perintah", "Harus muncul"], [
    ["`git pull`", "Daftar perubahan, atau `Already up to date.`"],
    ["`pnpm install`", "`Done in ...`"],
    ["`pnpm db:local:migrate`", "`migrations applied successfully!`"],
    ["`pnpm build`", "Selesai tanpa tulisan `error`"],
], [6, 10])
b.p("Nyalakan dengan `start-dms.cmd`, lalu periksa dari komputer lain: login berhasil, satu dokumen lama beserta lampirannya terbuka, dan satu pengajuan baru bisa dikirim.")
b.kotak("catatan", "Bila `git pull` menolak karena `src/routeTree.gen.ts`, jalankan `git restore src/routeTree.gen.ts`, lalu ulangi. Bila yang disebut file lain, tanyakan dulu ke pengembang.", "Tampilan masih versi lama setelah diperbarui? `pnpm build` belum berhasil, atau jendela DMS yang lama belum ditutup.")

b.h2("Kembali ke versi sebelumnya")
b.p("Pakai hanya bila versi baru gagal dan tidak bisa diperbaiki. Data yang diisi setelah pembaruan ikut hilang. Tutup jendela DMS, lalu jalankan dengan cadangan yang dibuat **tepat sebelum** memperbarui:")
b.kode(r"""cd D:\dms-kepser
.\docs\buku-panduan\skrip-admin\pulihkan-dms.ps1 -Cadangan E:\backup-dms\20261216-1700
git checkout (Get-Content E:\backup-dms\20261216-1700\versi.txt)
pnpm install --frozen-lockfile
pnpm build""")
b.p("Nyalakan lagi DMS. Untuk mencoba memperbarui di lain hari, jalankan `git checkout main` lebih dulu.")

b.h2("Pindah ke komputer server baru")
b.p("Dipakai juga bila server lama rusak total atau hilang.")
b.langkah(
    "Bila server lama masih hidup: umumkan waktunya, buat cadangan terakhir, lalu tutup jendela DMS dan **hapus pintasannya** dari folder Startup supaya tidak menyala lagi.",
    "Di komputer baru, kerjakan **2.1 sampai 2.4**.",
    "Pasang disk cadangan, lalu buat konfigurasi dari cadangan:",
)
b.kode(SKRIP + "\n" + r".\siapkan-konfigurasi.ps1 -Ip 192.168.1.10 -DariCadangan E:\backup-dms\20261216-1700")
b.p("Nyalakan basis data (2.6), lalu pulihkan dan bangun:")
b.kode(SKRIP + "\n" + r""".\pulihkan-dms.ps1 -Cadangan E:\backup-dms\20261216-1700
cd D:\dms-kepser
pnpm db:local:migrate
pnpm build""")
b.p("Selesaikan dengan langkah berikut:", rapat=True)
b.centang(
    "**Jangan** menjalankan langkah 2.7. Akun dan tabelnya sudah ada di cadangan",
    "Salin `robot.json` ke `D:\\kunci-dms`, atau buat kunci baru (3.2)",
    "Kerjakan **2.8 sampai 2.10**",
    "Buka Pengaturan Aplikasi. Bila Google Drive meminta dihubungkan ulang, pakai akun yang sama, lalu klik **Periksa sekarang**",
    "Jadwalkan lagi cadangan harian (7.3)",
    "Bila alamatnya berubah, umumkan alamat baru",
)
b.kotak("jangan", "Jangan menyalakan DMS di server lama dan baru bersamaan. Keduanya akan mengubah arsip Google Drive yang sama, dan datanya terpecah.", "Sebelum server lama dibuang atau dipakai untuk hal lain, hapus isinya dengan aman.")

# ================================================================== 12
b.h1("Pergantian orang dan tahun")
b.h2("Pegawai pindah atau berhenti")
b.centang(
    "Dokumennya yang **Perlu Revisi** sudah diselesaikan atau dibatalkan. Setelah akunnya nonaktif, tidak ada yang bisa memperbaikinya",
    "Penugasan PJ Kegiatannya sudah dialihkan",
    "Role pejabatnya sudah diberikan ke penggantinya",
    "Tautan yang dibuatnya sudah ditinjau di Tautan Dibagikan",
    "Akunnya dinonaktifkan",
)
b.h2("Pergantian PPK, PPSPM, atau Kepala Sub Bagian Umum")
b.langkah(
    "Beri role kepada pejabat baru di Master User.",
    "Cabut role dari pejabat lama. Akun pegawainya tetap aktif.",
    "Minta pejabat baru login dan memeriksa antreannya. Dokumen yang menunggu otomatis tampil, karena antrean mengikuti role, bukan orang.",
)
b.p("Tautan berkas juga mengikuti jabatan, sehingga Kepala Sub Bagian Umum yang baru langsung bisa mengelolanya.")

b.h2("Pergantian admin")
b.centang(
    "Admin baru sudah punya akun Administrator sendiri",
    "Kedua buku panduan dan formulir di Lampiran C diserahkan",
    "Letak server, disk cadangan, dan kunci ruangan diserahkan",
    "Akses akun Google kantor, termasuk nomor dan email pemulihan, dipindahkan",
    "Akses Google Cloud dan GitHub dipindahkan",
    "Admin baru **mempraktikkan** cadangan, uji pulih, dan menyalakan DMS setelah restart",
    "Password Windows, akun Google, dan akun admin diganti",
    "Akun admin lama dinonaktifkan",
)

b.h2("Tahun anggaran baru")
b.langkah(
    "Buat cadangan akhir tahun dan simpan terpisah.",
    "Tambahkan kegiatan dan komponen baru. Jangan mengganti nama kegiatan lama.",
    "Isi Kelengkapan Dokumen untuk kegiatan baru.",
    "Tetapkan PJ Kegiatan.",
    "Minta Kepala Sub Bagian Umum menutup berkas tahun lalu setelah semua dokumennya masuk. Berkas tahun baru dibuat sendiri saat dokumen pertamanya diklasifikasikan.",
    "Hapus kegiatan lama dari pilihan setelah tidak ada lagi dokumen yang berjalan.",
)

# ================================================================== Lampiran
b.lampiran("A", "Skrip dan perintah")
b.p("Semua skrip ada di `D:\\dms-kepser\\docs\\buku-panduan\\skrip-admin`. Buka PowerShell sebagai Administrator, masuk ke folder itu, lalu jalankan.")
b.tabel(["Skrip", "Kegunaan", "Mengubah data?"], [
    ["`periksa-dms.ps1`", "Memeriksa keadaan server", "Tidak"],
    ["`cadangkan-dms.ps1 -Tujuan E:\\backup-dms`", "Membuat cadangan", "Hanya di disk cadangan"],
    ["`jadwalkan-cadangan.ps1 -Tujuan E:\\backup-dms`", "Menjadwalkan cadangan harian", "Hanya Task Scheduler"],
    ["`pulihkan-dms.ps1 -Cadangan <folder> -Uji`", "Menguji cadangan", "Tidak"],
    ["`pulihkan-dms.ps1 -Cadangan <folder>`", "Memulihkan semuanya", "**Ya**"],
    ["`periksa-lampiran.ps1`", "Mencari lampiran yang hilang", "Tidak"],
    ["`ganti-sandi.ps1 -Akun <username>`", "Mengganti password saat tidak ada admin yang bisa masuk", "**Ya**, satu akun"],
    ["`siapkan-konfigurasi.ps1 -Ip <alamat>`", "Membuat `.env` di server baru", "Menolak bila `.env` sudah ada"],
    ["`nyalakan-otomatis.ps1`", "Membuat `start-dms.cmd` dan pintasannya", "Tidak"],
], [7, 5.5, 3.5])
b.p("Bila DMS tidak dipasang di drive D, tambahkan `-Aplikasi C:\\dms-kepser` atau `-Lampiran C:\\dms-data\\storage` pada skrip yang memerlukannya. Pada `periksa-lampiran.ps1`, tambahkan juga `-Hasil C:\\dms-kepser\\logs\\lampiran-hilang.csv`.")
b.tabel(["Perintah lain", "Kegunaan"], [
    ["`docker start kepser-postgres`", "Menyalakan basis data"],
    ["`docker ps -a`", "Melihat keadaan basis data"],
    ["`D:\\dms-kepser\\start-dms.cmd`", "Menyalakan DMS (klik dua kali)"],
    ["`Get-Content D:\\dms-kepser\\logs\\dms.log -Tail 60`", "Melihat catatan aplikasi"],
    ["`pnpm storage:sweep-pending`", "Membersihkan sisa unggahan yang umurnya lebih dari 24 jam"],
], [9, 7])

b.lampiran("B", "Kartu ringkas di samping server")
b.p("Cetak halaman ini dan tempel di dekat server.")
b.tabel(["Bila", "Lakukan"], [
    ["Server baru menyala atau listrik baru hidup", "1. Login ke Windows\n2. Tunggu 3 menit\n3. Pastikan jendela **DMS Kepser** ada di taskbar\n4. Coba login dari komputer lain"],
    ["Akan meninggalkan server", "Tekan **Win+L**. Jangan Sign out, jangan Shut down"],
    ["DMS tidak bisa dibuka siapa pun", "Klik dua kali `D:\\dms-kepser\\start-dms.cmd`"],
    ["Login menampilkan Internal Server Error", "Buka Docker Desktop dan tunggu sampai running"],
    ["File berubah nama atau terkunci", "Cabut kabel jaringan, lalu hubungi admin"],
    ["Selain itu", "Jangan menghapus atau memasang ulang apa pun. Hubungi admin"],
], [6, 10])
b.tabel(["Kontak", "Nama", "Nomor"], [
    ["Admin utama", "", ""], ["Admin cadangan", "", ""], ["Pengelola jaringan", "", ""], ["Pengembang aplikasi", "", ""],
], [5, 6, 5])

b.lampiran("C", "Catatan server")
b.p("Isi setelah pemasangan dan perbarui bila berubah. **Jangan menulis password atau kunci di sini**, cukup tulis di mana disimpan.")
b.tabel(["Keterangan", "Isi"], [
    ["Letak komputer server", ""],
    ["Alamat DMS", "http://"],
    ["Akun Windows yang menjalankan DMS", ""],
    ["Letak aplikasi dan lampiran", "`D:\\dms-kepser` dan `D:\\dms-data\\storage`"],
    ["Tanggal pemasangan", ""],
    ["Akun Google kantor", ""],
    ["Pemegang nomor dan email pemulihan Google", ""],
    ["Nama project Google Cloud", ""],
    ["Letak kunci robot dan salinannya", ""],
    ["Pemilik repo GitHub", ""],
    ["Jam cadangan harian", ""],
    ["Letak disk cadangan 1", ""],
    ["Letak disk cadangan 2", ""],
    ["Tanggal uji pulih terakhir", ""],
    ["Tempat penyimpanan password", ""],
], [7, 9])

b.simpan("Buku Panduan Admin DMS Kepser.docx")
