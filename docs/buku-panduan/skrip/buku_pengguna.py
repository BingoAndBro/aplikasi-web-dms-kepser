"""Isi Buku Panduan Pengguna. Jalankan: python docs/buku-panduan/skrip/buku_pengguna.py"""
from buku import Buku

b = Buku(
    "Buku Panduan Pengguna DMS Kepser",
    "Mengajukan, memeriksa, memberkaskan, dan melaporkan dokumen kegiatan",
    "Untuk pegawai, PJ Kegiatan, PPK, PPSPM, Kepala Sub Bagian Umum, dan Penanggung Jawab Kinerja. Administrator memakai buku terpisah: Buku Panduan Admin DMS Kepser.",
)

# ------------------------------------------------------------------ 1
b.h1("Mengenal DMS Kepser")
b.p("DMS Kepser adalah aplikasi untuk mengurus dokumen kegiatan BPS Kabupaten Kepulauan Seribu: mengajukan dokumen, memeriksa kelengkapannya, menyimpannya sebagai arsip keuangan, dan menyediakannya sebagai bukti dukung laporan kinerja.")
b.p("Aplikasi dibuka lewat peramban (Chrome atau Edge) dari komputer atau ponsel yang tersambung ke **jaringan kantor**. Dokumen yang sudah selesai juga disalin ke Google Drive kantor, sehingga tetap bisa dibuka dari luar kantor.")
b.kotak("penting", "Pemeriksaan di DMS adalah pemeriksaan kelengkapan secara elektronik dan **berjalan bersamaan dengan alur dokumen fisik**. DMS tidak mengesahkan dokumen dan tidak menyetujui pembayaran.")

b.h2("Membaca buku ini")
b.p("Baca Bab 1 sampai 3, lalu langsung ke bab sesuai role Anda. Angka merah pada gambar dijelaskan di bawah gambarnya.")
b.tabel(["Anda adalah", "Baca bab"], [
    ["Semua pengguna baru", "Bab 2, persiapan awal"],
    ["Pegawai yang mengajukan dokumen", "Bab 4"],
    ["PJ Kegiatan (pegawai yang ditugaskan memimpin kegiatan)", "Bab 4 dan Bab 5"],
    ["Pejabat Pembuat Komitmen (PPK)", "Bab 6"],
    ["PPSPM", "Bab 7"],
    ["Kepala Sub Bagian Umum", "Bab 8"],
    ["Penanggung Jawab Kinerja", "Bab 9"],
], [10, 6])

b.h2("Role dan tugasnya")
b.tabel(["Role", "Tugas di DMS"], [
    ["Pegawai", "Mengajukan dokumen, memperbaiki dokumen yang dikembalikan, dan melihat rekap dokumennya sendiri."],
    ["PJ Kegiatan", "Bukan role login, melainkan penugasan dari admin kepada seorang pegawai. Ia memantau dokumen timnya, menambahkan dokumen di luar alur pengajuan, dan membersihkan lampiran lama. Satu kegiatan hanya punya satu PJ Kegiatan."],
    ["PPK", "Memeriksa dokumen material yang diajukan, lalu memvalidasi atau menolaknya."],
    ["PPSPM", "Memeriksa dokumen yang sudah divalidasi PPK, lalu menyetujui atau menolaknya."],
    ["Kepala Sub Bagian Umum", "Memasukkan dokumen selesai ke berkas, menambahkan dokumen manual, menutup berkas, dan membersihkan berkas yang habis masa simpannya."],
    ["Penanggung Jawab Kinerja", "Melihat Laporan Kinerja seluruh kegiatan dan menyiapkan bukti dukung. Tidak mengubah dokumen."],
    ["Administrator", "Mengelola akun, data referensi, dan pengaturan. Tidak bisa membaca dokumen."],
], [4.2, 11.8])
b.p("Satu orang bisa memegang beberapa role, misalnya Pegawai sekaligus PPK. Cara berpindah role ada di Bab 3.")

b.h2("Perjalanan sebuah dokumen")
b.gambar("umum/alur-dokumen", "Alur dokumen di DMS Kepser")
b.poin(
    "**Dokumen material** punya nominal realisasi dan harus diperiksa PPK, lalu PPSPM.",
    "**Dokumen non-material** tidak punya nominal, misalnya notulen atau dokumentasi. Dokumen ini langsung tersimpan.",
)

b.h2("Arti status dokumen")
b.tabel(["Status di layar", "Artinya", "Siapa yang bertindak"], [
    ["Validasi PPK / Menunggu PPK", "Menunggu diperiksa PPK", "PPK"],
    ["Menunggu Persetujuan / Menunggu PPSPM", "Lolos dari PPK, menunggu PPSPM", "PPSPM"],
    ["Perlu Revisi", "Dikembalikan kepada pengaju", "Pengaju"],
    ["Dikembalikan ke PPK", "Ditolak PPSPM dan sedang ditangani PPK", "PPK"],
    ["Selesai", "Pemeriksaan selesai, nominal masuk realisasi", "Kepala Sub Bagian Umum memasukkannya ke berkas"],
    ["Tersimpan", "Dokumen non-material yang sudah tersimpan", "Tidak ada"],
    ["Dibatalkan", "Dibatalkan pengajunya. Lampirannya sudah dihapus dan status ini tidak bisa diubah", "Tidak ada"],
], [5, 7, 4])

# ------------------------------------------------------------------ 2
b.h1("Persiapan awal untuk semua pengguna")
b.p("Kerjakan sekali saat pertama kali memakai DMS.")
b.centang(
    "Masuk dengan username dan password dari admin",
    "Ganti password",
    "Periksa data diri dan role Anda di Profil",
    "Isi email Google, lalu tunggu aksesnya siap",
    "Buka Arsip Kantor di Google Drive dan jawab **Ya, bisa**",
    "Simpan alamat DMS sebagai bookmark di peramban",
)

b.h2("Masuk ke DMS")
b.langkah(
    "Sambungkan komputer atau ponsel ke Wi-Fi atau kabel jaringan kantor.",
    "Buka Chrome atau Edge, lalu ketik alamat DMS dari admin, misalnya `http://192.168.1.10:3000`.",
    "Isi username atau NIP dan password, lalu klik **Masuk**.",
)
b.gambar("umum/masuk", "Halaman masuk", [
    "Username atau NIP Anda.",
    "Password. Klik ikon mata untuk melihat apa yang Anda ketik.",
    "Tombol Masuk.",
], lebar=9)
b.kotak("penting", "Lima kali salah password dalam 10 menit membuat login tertahan selama 15 menit. Bila lupa password, berhenti mencoba dan minta admin meresetnya.")

b.h2("Mengganti password")
b.p("Password pertama diketahui admin, jadi segera ganti.")
b.langkah(
    "Klik menu **Profil** di sebelah kiri.",
    "Pada kartu Keamanan Akun, klik **Reset Password**.",
    "Isi password saat ini, password baru (minimal 8 karakter), dan ulangi password barunya.",
    "Klik **Simpan Password**, lalu masuk lagi dengan password baru.",
)
b.gambar("umum/profil", "Halaman Profil", [
    "**Unggah Foto** untuk mengganti foto profil.",
    "**Reset Password** untuk mengganti password Anda sendiri.",
    "Email Google untuk membuka Arsip Kantor.",
    "Informasi Akun: nama, username, NIP, dan fungsi. Bila ada yang salah, minta admin memperbaikinya.",
    "Hak Akses: role yang Anda miliki.",
])
b.gambar("umum/ganti-password", "Mengganti password", lebar=10)
b.kotak("tips", "Pakai kalimat pendek yang mudah Anda ingat tetapi sulit ditebak. Hindari nama, tanggal lahir, NIP, dan password yang sudah dipakai di tempat lain.")

b.h2("Mengisi email Google")
b.p("Dengan email ini Anda bisa membuka **seluruh** arsip dokumen kantor di Google Drive, termasuk dari luar kantor. Isi dengan akun Google yang biasa Anda pakai di komputer atau ponsel.")
b.langkah(
    "Di halaman Profil, cari kartu **Arsip Kantor di Google Drive**.",
    "Ketik email Google Anda, lalu klik **Simpan**.",
    "Baca lagi emailnya di kotak konfirmasi. Bila benar, klik **Ya, simpan**. Bila salah, klik **Periksa lagi**.",
    "Tunggu sampai muncul tombol **Buka Arsip Kantor di Drive**.",
)
b.gambar("umum/email-isi", "Mengisi email Google di Profil", [
    "Email akun Google Anda.",
    "Simpan email.",
], lebar=12)
b.gambar("umum/email-konfirmasi", "Konfirmasi email", lebar=8)
b.kotak("jangan", "Jangan salah ketik email. Pemilik email yang Anda isi bisa melihat dan mengunduh seluruh arsip kantor. Bila terlanjur salah, segera klik **Ganti email**.")

b.h2("Memastikan arsip bisa dibuka")
b.langkah(
    "Klik **Buka Arsip Kantor di Drive**. Folder Google Drive terbuka di tab baru.",
    "Bila Google meminta memilih akun, pilih akun yang emailnya Anda isi tadi.",
    "Kembali ke DMS. Bila foldernya terbuka, klik **Ya, bisa**. Bila tidak, klik **Tidak bisa, ganti email** dan isi email yang benar.",
)
b.gambar("umum/email-siap", "Akses arsip sudah siap", [
    "Membuka folder arsip di Google Drive.",
    "Klik bila arsip berhasil dibuka.",
    "Klik bila tidak bisa dibuka, lalu isi email lain.",
], lebar=12)
b.kotak("catatan", "Kartu yang sama juga ada di Dashboard. Kepala Sub Bagian Umum boleh tidak mengisi email karena dapat memakai akun Google kantor.")

# ------------------------------------------------------------------ 3
b.h1("Hal yang dipakai semua role")
b.h2("Tata letak layar")
b.gambar("umum/tata-letak", "Bagian-bagian layar", [
    "Menu. Isinya mengikuti role yang sedang aktif.",
    "Role Aktif. Hanya tampil bila Anda punya lebih dari satu role.",
    "Menu pengguna untuk membuka profil dan keluar.",
    "Bantuan: tanya jawab singkat menurut role.",
    "Sign Out untuk keluar dari DMS.",
])

b.h2("Berpindah role")
b.p("Klik **Role Aktif** di kanan atas, lalu pilih role. Menu dan Dashboard langsung berganti.")
b.gambar("umum/ganti-peran", "Memilih role kerja", lebar=13)
b.kotak("tips", "Menu yang Anda cari tidak ada? Periksa dulu role yang sedang aktif.")

b.h2("Melihat dan mengunduh lampiran")
b.p("Buka sebuah dokumen, lalu pilih tab **Lampiran**.")
b.gambar("umum/lampiran", "Tab Lampiran pada rincian dokumen", [
    "**Preview** menampilkan file PDF langsung di layar.",
    "**Unduh** menyimpan file ke komputer. Pakai ini untuk Word, Excel, dan gambar.",
])

b.h2("Mencari dan menyaring")
b.poin(
    "Kolom **Cari** mencari dari judul, kegiatan, atau nama.",
    "**Periode** pada halaman laporan: Bulanan, Triwulan, Tahunan, Seluruh Periode, atau Kustom (pilih tanggal sendiri).",
    "**Filter Lanjutan** menyediakan saringan yang lebih rinci.",
    "Daftar kosong? Hapus kata pencarian, lalu pilih periode yang lebih panjang.",
)

b.h2("Mengunduh banyak file sekaligus (ZIP)")
b.langkah(
    "Atur periode dan saringan sampai daftarnya hanya berisi dokumen yang Anda perlukan.",
    "Klik **Ekspor Semua File (ZIP)**, **Ekspor File (ZIP)**, atau **Unduh ZIP**. Namanya berbeda menurut halaman.",
    "Periksa jumlah dokumennya, lalu klik **Ekspor Sekarang**.",
)
b.gambar("umum/ekspor-zip", "Konfirmasi ekspor ZIP", lebar=10)
b.p("Bila dokumennya lebih dari 500 atau ukurannya lebih dari 2 GB, DMS membaginya menjadi beberapa ZIP. Sekali ekspor paling banyak 2.000 dokumen. Di dalam ZIP ada `DAFTAR_ISI.txt` yang memuat daftar isinya.")

b.h2("Membagikan dokumen lewat tautan")
b.p("Tombol **Bagikan Tautan** ada di Laporan Saya, Laporan Kinerja, dan rincian berkas. Tautan laporan berisi dokumen yang sedang tampil, jadi saring dulu daftarnya.")
b.gambar("umum/bagikan", "Membuat tautan", [
    "Judul tautan. Tulis yang mudah dikenali penerima.",
    "**Wajib login**: hanya pengguna DMS, dari jaringan kantor.",
    "**Tanpa login**: siapa saja di jaringan kantor yang memegang tautannya.",
    "**Google Drive**: bisa dibuka dari mana saja oleh pegawai yang sudah mengisi email Google, dan oleh email luar yang Anda tambahkan.",
], lebar=11)
b.tabel(["Penerimanya", "Pilih"], [
    ["Rekan kantor yang punya akun DMS", "Wajib login"],
    ["Tamu atau pemeriksa yang memakai jaringan kantor", "Tanpa login"],
    ["Pegawai yang sedang di luar kantor", "Google Drive"],
    ["Orang luar, misalnya pemeriksa dari instansi lain", "Google Drive, lalu tambahkan emailnya"],
], [10, 6])
b.p("Setelah klik **Buat Tautan**, klik **Salin** dan kirim tautannya. Tautan laporan memuat paling banyak 500 dokumen, atau 2.000 dokumen untuk Google Drive.")
b.gambar("umum/tautan-jadi", "Tautan siap disalin", lebar=11)
b.gambar("umum/tautan-dibuka", "Halaman yang dilihat penerima tautan Tanpa login")

b.h3("Memberi akses kepada orang di luar pegawai")
b.langkah(
    "Pilih **Google Drive** pada dialog Bagikan Tautan.",
    "Isi email Google penerima, klik **Tambah**, periksa emailnya, lalu klik **Ya, beri akses**. Paling banyak 10 email per tautan.",
    "Klik **Buat Tautan**. DMS menyiapkan foldernya. Tunggu sampai siap, lalu salin linknya.",
    "Buka link itu sekali untuk memastikan isinya benar sebelum dikirim.",
)
b.gambar("umum/email-luar-konfirmasi", "Konfirmasi email di luar pegawai", lebar=8)
b.gambar("umum/tautan-drive", "Tautan Google Drive yang sudah siap", lebar=10)
b.kotak("penting", "Penerima bisa mengunduh semua dokumen di tautan itu. File yang sudah diunduh **tidak bisa ditarik kembali**, walaupun tautannya dicabut.", "Tautan Google Drive hanya bisa dibuat setelah Anda mengisi email Google di Profil, kecuali oleh Kepala Sub Bagian Umum.")

b.h3("Mencabut tautan")
b.p("Tautan berlaku sampai dicabut. Klik **Riwayat Tautan**, cari tautannya, lalu klik **Cabut**. Pada tautan Google Drive, Anda juga bisa mencabut satu email saja. Cabut tautan begitu keperluannya selesai.")
b.gambar("umum/riwayat-tautan", "Riwayat Tautan", lebar=13)

b.h2("Log Aktivitas dan Bantuan")
b.p("**Log Aktivitas** mencatat apa yang terjadi pada dokumen dan kapan. Penanggung Jawab Kinerja dapat melihat aktivitas semua pengguna, seperti pada gambar; role lain melihat aktivitasnya sendiri.")
b.gambar("umum/log-aktivitas", "Log Aktivitas")
b.p("**Bantuan** di kiri bawah berisi tanya jawab singkat untuk setiap role.")
b.gambar("umum/bantuan", "Pusat Bantuan")

b.h2("Keluar dari DMS")
b.p("Klik **Sign Out** setelah selesai, terutama di komputer yang dipakai bersama. Sesi juga berakhir sendiri 8 jam setelah Anda masuk. Selesaikan dulu formulir yang sedang diisi, karena isian yang belum dikirim tidak disimpan.")

# ------------------------------------------------------------------ 4
b.h1("Pegawai")
b.tabel(["Menu", "Kegunaan"], [
    ["Dashboard", "Ringkasan dokumen Anda dan hal yang perlu ditindaklanjuti"],
    ["Ajukan Dokumen", "Mengirim dokumen baru"],
    ["Dokumen Diajukan", "Melihat semua dokumen Anda beserta statusnya"],
    ["Revisi Dokumen", "Memperbaiki atau membatalkan dokumen yang dikembalikan"],
    ["Laporan Saya", "Rekap dokumen Anda yang sudah selesai, tautan, dan ZIP"],
    ["Profil", "Data diri, password, dan email Google"],
    ["Log Aktivitas", "Riwayat aktivitas Anda"],
], [4.5, 11.5])

b.h2("Dashboard")
b.gambar("pegawai/dashboard", "Dashboard Pegawai", [
    "**Ajukan Dokumen** untuk langsung membuat pengajuan.",
    "Jumlah dokumen diajukan, perlu revisi, selesai, dan tersimpan.",
    "**Perlu Tindakan**: dokumen yang menunggu perbaikan dari Anda. Periksa bagian ini setiap kali masuk.",
])

b.h2("Mengajukan dokumen")
b.p("Siapkan dulu file lampirannya: PDF, Word, Excel, JPG, atau PNG, paling besar 5 MB per file. PDF paling disarankan karena bisa langsung dilihat pemeriksa.")
b.h3("Langkah 1: Informasi Dasar")
b.gambar("pegawai/aju-1", "Mengisi informasi dasar", [
    "Fungsi yang menaungi kegiatan.",
    "Kegiatan.",
    "**Material** bila ada nominalnya, **Non-Material** bila tidak.",
    "Komponen kegiatan.",
    "Jenis permintaan, lalu kategori dan detailnya. Pilihan ini menentukan lampiran yang wajib.",
    "Tanggal laporan.",
    "Lanjut ke langkah berikutnya.",
])
b.kotak("penting", "Periksa fungsi, kegiatan, jenis, dan tanggal dengan teliti. Setelah dokumen dikirim, bagian ini **tidak bisa diubah**. Bila salah, dokumen harus dibatalkan dan diajukan lagi.")
b.h3("Langkah 2: Unggah Dokumen")
b.gambar("pegawai/aju-2", "Mengunggah lampiran dan mengisi nominal", [
    "**Unggah** file untuk setiap lampiran. Yang bertanda WAJIB harus diisi, yang OPSIONAL boleh kosong.",
    "**Tambah Dokumen Pendukung** untuk file lain di luar daftar.",
    "Nominal realisasi dalam rupiah, hanya untuk dokumen material.",
    "**Lanjut** baru bisa diklik setelah semua yang wajib terisi.",
])
b.p("Setelah diunggah, ikon mata menampilkan file, ikon pensil menggantinya, dan ikon tempat sampah menghapusnya.")
b.h3("Langkah 3: Tinjauan")
b.p("Periksa seluruh isian. Klik **Kembali** untuk memperbaiki, atau **Ajukan Dokumen** untuk mengirim.")
b.gambar("pegawai/aju-3", "Meninjau sebelum mengirim")
b.gambar("pegawai/aju-konfirmasi", "Konfirmasi pengajuan", lebar=8)
b.gambar("pegawai/aju-berhasil", "Pengajuan berhasil")
b.kotak("penting", "Dokumen fisik tetap diserahkan seperti biasa.")

b.h2("Memantau dokumen")
b.p("Buka **Dokumen Diajukan**. Klik tanda panah pada sebuah baris untuk melihat rinciannya.")
b.gambar("pegawai/dokumen-diajukan", "Daftar dokumen yang diajukan")
b.gambar("pegawai/dokumen-detail", "Rincian dokumen", [
    "Tab Metadata Dokumen, Lampiran, dan Riwayat.",
    "Status saat ini dan posisi dokumen di alurnya.",
])
b.p("Tab **Riwayat** menunjukkan siapa melakukan apa dan kapan, termasuk catatan penolakan.")
b.gambar("pegawai/dokumen-riwayat", "Riwayat dokumen")

b.h2("Memperbaiki dokumen yang dikembalikan")
b.langkah(
    "Buka **Revisi Dokumen**, lalu pilih dokumennya.",
    "Baca catatan pemeriksa.",
    "Buka tab **Metadata & Lampiran**, lalu perbaiki nominal atau ganti lampirannya.",
    "Klik **Ajukan Ulang**.",
)
b.gambar("pegawai/revisi-daftar", "Daftar dokumen yang perlu direvisi")
b.gambar("pegawai/revisi", "Halaman revisi", [
    "Catatan dari PPK.",
    "Tab untuk memperbaiki nominal dan lampiran.",
    "Mengirim ulang dokumen.",
    "Membatalkan dokumen.",
])
b.gambar("pegawai/revisi-lampiran", "Mengganti lampiran", [
    "**Ganti** untuk mengunggah file pengganti.",
])

b.h2("Membatalkan dokumen")
b.p("Batalkan bila kegiatan, komponen, jenis permintaan, atau tanggalnya salah. Tombolnya hanya ada saat dokumen dikembalikan kepada Anda. Isi alasan minimal 10 karakter.")
b.gambar("pegawai/batalkan", "Konfirmasi pembatalan", lebar=8.5)
b.kotak("jangan", "Jangan membatalkan bila yang salah hanya nominal atau lampiran. Pembatalan **tidak bisa diurungkan** dan semua lampirannya dihapus permanen.")
b.p("Dokumen masih di PPK atau PPSPM dan Anda sadar ada yang salah? Hubungi pemeriksanya dan minta dokumennya ditolak, supaya kembali kepada Anda.")

b.h2("Laporan Saya")
b.p("Berisi dokumen Anda yang sudah Selesai atau Tersimpan.")
b.gambar("pegawai/laporan-saya", "Laporan Saya", [
    "Periode laporan.",
    "Filter Lanjutan.",
    "Membagikan dokumen yang tampil lewat tautan.",
    "Melihat dan mencabut tautan yang pernah dibuat.",
    "Mengunduh semua file dokumen yang tampil.",
])

# ------------------------------------------------------------------ 5
b.h1("PJ Kegiatan")
b.p("PJ Kegiatan tetap masuk sebagai **Pegawai**. Setelah admin menugaskan Anda pada sebuah kegiatan, menu Pegawai bertambah dengan empat menu berikut. Semua menu di Bab 4 tetap berlaku.")
b.tabel(["Menu", "Kegunaan"], [
    ["Penambahan Dokumen", "Mencatat dokumen material yang tidak lewat alur pengajuan"],
    ["Monitoring Dokumen Tim", "Melihat posisi dokumen anggota di kegiatan yang Anda pimpin"],
    ["Laporan Kinerja", "Melihat dokumen selesai dan realisasi semua kegiatan"],
    ["Pembersihan Dokumen", "Menghapus lampiran dokumen non-material yang sudah lama"],
], [5, 11])

b.h2("Penambahan Dokumen")
b.p("Pakai menu ini hanya untuk dokumen yang memang tidak melewati PPK dan PPSPM di DMS. Dokumen **langsung berstatus Selesai** dan nominalnya langsung masuk realisasi.")
b.langkah(
    "Pilih fungsi, kegiatan, dan komponen. Hanya kegiatan yang Anda pimpin yang tampil.",
    "Isi nama dokumen, tanggal, nominal, dan keterangan mengapa dokumen tidak melewati alur pengajuan (minimal 10 karakter). Klik **Lanjut ke Lampiran**.",
    "Unggah 1 sampai 20 file. Beri nama setiap lampiran, misalnya Kuitansi. Klik **Lanjut ke Tinjauan**.",
    "Periksa sekali lagi, lalu klik **Simpan Dokumen**.",
)
b.gambar("pj-kegiatan/penambahan-1", "Penambahan Dokumen: informasi dokumen")
b.gambar("pj-kegiatan/penambahan-2", "Penambahan Dokumen: lampiran")
b.gambar("pj-kegiatan/penambahan-3", "Penambahan Dokumen: tinjauan")
b.kotak("penting", "PPK, PPSPM, atau Kepala Sub Bagian Umum dapat mengembalikan dokumen ini. Selama dikembalikan, nominalnya keluar dari realisasi. Perbaiki di **Revisi Dokumen**, lalu kirim ulang. Dokumen langsung Selesai lagi.")

b.h2("Monitoring Dokumen Tim")
b.gambar("pj-kegiatan/monitoring", "Monitoring Dokumen Tim", [
    "Jumlah dokumen di setiap posisi. Klik kartunya untuk menyaring daftar.",
    "Mengunduh file dokumen yang tampil.",
])
b.p("Pakai halaman ini untuk mengingatkan anggota yang dokumennya perlu revisi, atau menanyakan dokumen yang lama menunggu di PPK atau PPSPM.")

b.h2("Laporan Kinerja")
b.gambar("pj-kegiatan/laporan-kinerja", "Laporan Kinerja untuk PJ Kegiatan", [
    "**Kegiatan yang saya pimpin** menyaring laporan ke kegiatan Anda saja. **Semua kegiatan** menampilkan seluruh kantor.",
])
b.p("Cara memakai halaman ini selengkapnya ada di Bab 9.")

b.h2("Pembersihan Dokumen")
b.p("Menghapus file lampiran dokumen **non-material** yang tidak diperlukan lagi, supaya penyimpanan server tidak cepat penuh. Data dokumennya tetap ada dan ditandai File Dibersihkan. DMS mengingatkan bila ada dokumen yang umurnya lebih dari 90 hari.")
b.langkah(
    "Unduh dulu file yang mungkin masih diperlukan.",
    "Centang dokumennya, lalu klik **Bersihkan Lampiran**. Sekali proses paling banyak 200 dokumen.",
    "Periksa daftarnya, ketik `BERSIHKAN`, lalu klik **Bersihkan**.",
)
b.gambar("pj-kegiatan/pembersihan", "Memilih dokumen yang dibersihkan")
b.gambar("pj-kegiatan/pembersihan-konfirmasi", "Konfirmasi pembersihan", lebar=8.5)
b.kotak("jangan", "Jangan membersihkan dokumen yang masih dipakai sebagai bukti dukung. File dihapus permanen dari server **dan** dari Google Drive.")

# ------------------------------------------------------------------ 6
b.h1("Pejabat Pembuat Komitmen (PPK)")
b.tabel(["Menu", "Kegunaan"], [
    ["Validasi Dokumen", "Dokumen yang menunggu pemeriksaan Anda"],
    ["Dokumen Tervalidasi", "Dokumen yang sudah lolos pemeriksaan PPK"],
    ["Dokumen Tidak Valid", "Dokumen yang pernah ditolak PPK"],
    ["Revisi Dokumen", "Dokumen yang ditolak PPSPM dan menunggu tindakan Anda"],
    ["Nominal Realisasi", "Total realisasi menurut fungsi, kegiatan, atau pegawai"],
    ["Dokumen dari PJ Kegiatan", "Dokumen yang ditambahkan PJ Kegiatan tanpa validasi"],
], [5, 11])
b.gambar("ppk/dashboard", "Dashboard PPK")

b.h2("Memvalidasi dokumen")
b.langkah(
    "Buka **Validasi Dokumen**, lalu pilih dokumennya.",
    "Periksa data dan nominalnya.",
    "Buka tab **Lampiran**. Pastikan semuanya lengkap, terbaca, dan sesuai dengan nominal.",
    "Klik **Validasi ke PPSPM**, lalu konfirmasi.",
)
b.gambar("ppk/validasi-daftar", "Dokumen yang menunggu validasi")
b.gambar("ppk/validasi", "Memeriksa dokumen", [
    "Tab Lampiran.",
    "Meneruskan dokumen ke PPSPM.",
    "Menolak dan mengembalikan dokumen ke pengaju.",
])
b.gambar("ppk/validasi-konfirmasi", "Konfirmasi validasi", lebar=8.5)

b.h2("Menolak dokumen")
b.gambar("ppk/tolak", "Menolak dokumen", [
    "Pilih alasan yang paling sesuai.",
    "Jelaskan apa yang harus diperbaiki, minimal 10 karakter.",
    "Kirim penolakan.",
], lebar=8.5)
b.p("Dokumen kembali ke pengaju. Ia hanya bisa memperbaiki nominal dan lampiran. Bila kegiatan, komponen, jenis, atau tanggalnya yang salah, tulis di catatan bahwa dokumen harus **dibatalkan dan diajukan ulang**.")
b.kotak("tips", "Tulis catatan yang jelas: \"Kuitansi belum ditandatangani penerima\", bukan \"lampiran salah\".")

b.h2("Dokumen Tervalidasi dan Dokumen Tidak Valid")
b.gambar("ppk/tervalidasi", "Dokumen Tervalidasi")
b.gambar("ppk/tidak-valid", "Dokumen Tidak Valid")

b.h2("Menangani dokumen yang ditolak PPSPM")
b.p("Penolakan PPSPM selalu kembali ke PPK, bukan langsung ke pegawai. Anda punya dua pilihan:", rapat=True)
b.poin(
    "**Ajukan Ulang**: perbaiki sendiri nominal atau lampirannya, lalu kirim lagi ke PPSPM.",
    "**Kembalikan ke Pegawai**: bila pengaju yang harus memperbaiki. Tulis catatannya.",
)
b.gambar("ppk/revisi", "Dokumen yang dikembalikan PPSPM", [
    "Catatan dari PPSPM.",
    "Tab untuk memperbaiki nominal dan lampiran.",
    "Mengirim ulang ke PPSPM.",
    "Meneruskan dokumen ke pegawai.",
])

b.h2("Nominal Realisasi")
b.gambar("ppk/nominal-realisasi", "Monitoring Nominal Realisasi", [
    "Periode yang dihitung.",
    "Pengelompokan menurut fungsi atau pegawai.",
    "Total realisasi. Porsi dari dokumen PJ Kegiatan disebut terpisah.",
])
b.p("Klik panah pada baris untuk melihat kegiatan dan dokumennya. Nominal dokumen yang berkasnya sudah dimusnahkan tidak dihitung lagi.")

b.h2("Dokumen dari PJ Kegiatan")
b.p("Dokumen ini tidak perlu divalidasi. Periksa secara berkala, dan kembalikan bila ada yang keliru.")
b.gambar("ppk/dokumen-pj", "Daftar dokumen dari PJ Kegiatan")
b.gambar("ppk/kembalikan-pj", "Mengembalikan dokumen ke PJ Kegiatan", lebar=8.5)
b.kotak("penting", "Pengembalian hanya bisa dilakukan sebelum Kepala Sub Bagian Umum mengklasifikasikan dokumen itu.")

# ------------------------------------------------------------------ 7
b.h1("PPSPM")
b.tabel(["Menu", "Kegunaan"], [
    ["Persetujuan Dokumen", "Dokumen yang sudah divalidasi PPK dan menunggu Anda"],
    ["Dokumen Ditolak", "Dokumen yang pernah ditolak PPSPM"],
    ["Dokumen Selesai", "Dokumen yang sudah disetujui"],
    ["Nominal Realisasi", "Total realisasi. Cara memakainya sama dengan PPK (Bab 6)"],
    ["Dokumen dari PJ Kegiatan", "Dokumen yang ditambahkan PJ Kegiatan. Cara memakainya sama dengan PPK (Bab 6)"],
], [5, 11])
b.gambar("ppspm/dashboard", "Dashboard PPSPM")

b.h2("Menyetujui dokumen")
b.langkah(
    "Buka **Persetujuan Dokumen**, lalu pilih dokumennya.",
    "Periksa data, nominal, dan semua lampiran. Tab **Riwayat** menunjukkan pemeriksaan PPK.",
    "Klik **Setujui Dokumen**, lalu konfirmasi.",
)
b.gambar("ppspm/persetujuan-daftar", "Dokumen yang menunggu persetujuan")
b.gambar("ppspm/persetujuan", "Memeriksa dokumen yang sudah divalidasi PPK", [
    "Tab Lampiran.",
    "Menyetujui dokumen.",
    "Menolak dan mengembalikan dokumen ke PPK.",
])
b.gambar("ppspm/setujui-konfirmasi", "Konfirmasi persetujuan", lebar=8.5)
b.kotak("penting", "Setelah disetujui, status menjadi **Selesai**, nominalnya terkunci, dan dokumen tidak bisa dikembalikan lagi.")

b.h2("Menolak dokumen")
b.p("Klik **Tolak**, pilih alasannya, dan jelaskan apa yang harus diperbaiki. Dokumen kembali ke **PPK**, yang akan memperbaikinya atau meneruskannya ke pegawai.")
b.gambar("ppspm/ditolak", "Dokumen Ditolak")
b.h2("Dokumen Selesai")
b.gambar("ppspm/selesai", "Dokumen Selesai")

# ------------------------------------------------------------------ 8
b.h1("Kepala Sub Bagian Umum")
b.p("Setiap dokumen material yang selesai dimasukkan ke sebuah **berkas**. Satu berkas memuat dokumen dengan cara pembayaran dan tahun anggaran yang sama, misalnya GUP 2 TA 2026.")
b.tabel(["Menu", "Kegunaan"], [
    ["Pengklasifikasian Dokumen", "Memasukkan dokumen selesai ke berkas"],
    ["Penambahan Dokumen", "Memasukkan dokumen yang tidak melewati alur pengajuan"],
    ["Berkas Terbuka", "Berkas yang masih menerima dokumen"],
    ["Berkas Tertutup", "Berkas yang sudah lengkap dan punya Nomor SPM"],
    ["Pembersihan Berkas", "Menghapus file berkas yang masa simpannya habis"],
    ["Master Klasifikasi Dokumen", "Daftar cara pembayaran, misalnya GUP, TUP, dan LS"],
    ["Laporan Kinerja", "Ada di role Pegawai. Pindah role dulu untuk membukanya (Bab 9)"],
], [5.5, 10.5])
b.gambar("kasubag/dashboard", "Dashboard Kepala Sub Bagian Umum")

b.h2("Mengklasifikasikan dokumen")
b.gambar("kasubag/klasifikasi-daftar", "Dokumen yang menunggu klasifikasi")
b.langkah(
    "Pilih dokumennya. Periksa metadata dan lampirannya.",
    "Pilih tahun anggaran dan cara pembayaran.",
    "Klik **Klasifikasikan Dokumen**. Dokumen masuk ke berkas yang sesuai. Bila berkasnya belum ada, DMS membuatnya.",
)
b.gambar("kasubag/klasifikasi", "Mengklasifikasikan dokumen", [
    "Tahun anggaran.",
    "Cara pembayaran. Yang berkasnya sudah ditutup untuk tahun itu tidak tampil.",
    "Menyimpan klasifikasi.",
])
b.gambar("kasubag/klasifikasi-pilih", "Memilih cara pembayaran")
b.kotak("penting", "Pastikan cara pembayarannya benar. Tidak ada tombol untuk memindahkan dokumen yang sudah diklasifikasikan.", "Dokumen berlabel Ditambahkan PJ Kegiatan yang keliru harus dikembalikan **sebelum** diklasifikasikan.")

b.h2("Menambahkan dokumen manual")
b.p("Pakai untuk dokumen yang tidak melewati alur pengajuan, misalnya dokumen kertas lama yang sudah dipindai.")
b.langkah(
    "**Informasi Dokumen**: isi fungsi, kegiatan, komponen, tanggal, nama, dan keterangan.",
    "**Cara Pembayaran**: pilih tahun anggaran, cara pembayaran, dan isi nominalnya.",
    "**Lampiran**: unggah 1 sampai 20 file.",
    "**Review**: periksa seluruhnya, lalu simpan.",
)
b.gambar("kasubag/penambahan-1", "Penambahan Dokumen: informasi dokumen")
b.gambar("kasubag/penambahan-2", "Penambahan Dokumen: cara pembayaran dan nominal")
b.gambar("kasubag/penambahan-3", "Penambahan Dokumen: lampiran")
b.kotak("penting", "Dokumen manual langsung masuk berkas dan tidak punya tombol ubah atau hapus. Periksa baik-baik pada langkah Review.")

b.h2("Berkas Terbuka")
b.gambar("kasubag/berkas-terbuka", "Daftar Berkas Terbuka")
b.gambar("kasubag/berkas-rincian", "Rincian berkas", [
    "Tab Metadata Berkas, Daftar Dokumen, dan Riwayat Aktivitas Berkas.",
    "Menutup berkas.",
    "Mengunduh seluruh isi berkas. Baru aktif setelah berkas ditutup.",
    "Membagikan berkas.",
    "Melihat dan mencabut tautan berkas.",
])
b.p("**Ekspor CSV** mengunduh daftarnya untuk dibuka di Excel.")

b.h3("Membagikan satu berkas")
b.p("Caranya sama dengan Bab 3, dengan tiga perbedaan:", rapat=True)
b.poin(
    "Isi tautan selalu mengikuti isi berkas. Dokumen yang Anda tambahkan nanti ikut terlihat oleh semua pemegang tautan.",
    "Hanya ada satu tautan aktif untuk setiap jenis akses.",
    "Tautannya milik jabatan. Kepala Sub Bagian Umum berikutnya bisa melihat dan mencabutnya.",
)
b.gambar("kasubag/berkas-tautan", "Membagikan berkas", lebar=10)

b.h2("Menutup berkas")
b.p("Tutup berkas setelah semua dokumennya masuk dan Nomor SPM sudah ada.")
b.gambar("kasubag/tutup-berkas", "Menutup berkas", [
    "Nomor SPM.",
    "Masa simpan minimal: 1, 3, 5, 10 tahun, atau Permanen. Tanggal jatuh temponya dihitung otomatis.",
    "Menyimpan dan menutup berkas.",
], lebar=11.5)
b.kotak("penting", "Berkas yang sudah ditutup **tidak bisa dibuka lagi**. Cara pembayaran itu juga tidak bisa dipakai lagi untuk tahun anggaran yang sama. Periksa dulu apakah masih ada dokumen yang belum masuk.")

b.h2("Berkas Tertutup")
b.gambar("kasubag/berkas-tertutup", "Daftar Berkas Tertutup", [
    "Mengusulkan semua berkas yang sudah jatuh tempo sekaligus.",
    "Mengusulkan satu berkas untuk dibersihkan.",
])

b.h2("Pembersihan Berkas")
b.p("Pembersihan dilakukan dalam dua tahap supaya tidak ada file yang terhapus tanpa sengaja.")
b.langkah(
    "Di Berkas Tertutup, buka berkasnya dan klik **Ekspor ZIP** bila filenya masih perlu disimpan di tempat lain.",
    "Klik **Usulkan Pembersihan**.",
    "Pastikan usulan sesuai aturan retensi arsip dan sudah disetujui pihak yang berwenang.",
    "Di Pembersihan Berkas, klik **Bersihkan File**, ketik `BERSIHKAN FILE BERKAS`, lalu klik **Konfirmasi Bersihkan File**.",
)
b.gambar("kasubag/pembersihan", "Pembersihan Berkas", [
    "Membatalkan usulan. Berkas kembali seperti semula.",
    "Menghapus file berkas.",
])
b.gambar("kasubag/bersihkan-konfirmasi", "Konfirmasi pembersihan file", lebar=8.5)
b.kotak("jangan", "Jangan membersihkan berkas yang masih diperiksa atau masih dipakai sebagai bukti. File hilang permanen dari server dan Google Drive. Yang tersisa hanya data berkasnya, dan nominalnya keluar dari realisasi.")

b.h2("Master Klasifikasi Dokumen")
b.gambar("kasubag/master-klasifikasi", "Master Klasifikasi Dokumen")
b.poin(
    "**Induk** adalah kelompok, misalnya GUP. **Pilihan Akhir** adalah cara pembayaran yang bisa dipilih, misalnya GUP 2.",
    "**Tambah Induk** membuat kelompok baru. **Tambah Anak** menambah cara pembayaran di dalam kelompok yang dipilih.",
    "Cara pembayaran yang tidak dipakai lagi cukup **dinonaktifkan**. Berkas lamanya tidak berubah.",
)

# ------------------------------------------------------------------ 9
b.h1("Penanggung Jawab Kinerja dan Laporan Kinerja")
b.p("Laporan Kinerja memuat semua dokumen Selesai dan Tersimpan, termasuk dokumen tambahan Kepala Sub Bagian Umum. Halaman ini hanya untuk dibaca. Yang bisa membukanya:", rapat=True)
b.poin(
    "Penanggung Jawab Kinerja, di menu **Laporan Kinerja**.",
    "PJ Kegiatan dan Kepala Sub Bagian Umum, di menu **Laporan Kinerja** pada role Pegawai.",
)
b.gambar("pj-kinerja/dashboard", "Dashboard Penanggung Jawab Kinerja")

b.h2("Menelusuri laporan")
b.gambar("pj-kinerja/laporan-fungsi", "Laporan Kinerja: daftar fungsi", [
    "Periode laporan.",
    "Pengelompokan menurut fungsi atau pegawai.",
    "Membagikan dokumen yang tampil.",
    "Mengunduh file dokumen yang tampil.",
])
b.p("Klik panah pada baris fungsi untuk melihat kegiatannya.")
b.gambar("pj-kinerja/laporan-kegiatan", "Laporan Kinerja: daftar kegiatan")
b.p("Klik panah pada baris kegiatan untuk melihat dokumennya.")
b.gambar("pj-kinerja/laporan-dokumen", "Laporan Kinerja: daftar dokumen")

b.h2("Menyiapkan bukti dukung")
b.langkah(
    "Pilih periode laporan, misalnya Triwulan 4 2026.",
    "Masuk ke fungsi atau kegiatan yang diminta, lalu saring bila perlu.",
    "Klik **Unduh ZIP** bila diminta file, atau **Bagikan Tautan** bila cukup link.",
    "Untuk pemeriksa di luar kantor, pilih **Google Drive** dan tambahkan emailnya.",
    "Setelah pemeriksaan selesai, cabut tautannya di **Riwayat Tautan**.",
)
b.h2("Log aktivitas semua pengguna")
b.p("Penanggung Jawab Kinerja dapat melihat aktivitas dokumen semua pengguna di **Log Aktivitas**, dan menyaringnya menurut pengguna dan role.")

# ------------------------------------------------------------------ 10
b.h1("Bila ada masalah")
b.tabel(["Yang terjadi", "Yang perlu dilakukan"], [
    ["Halaman DMS tidak bisa dibuka", "Pastikan Anda memakai jaringan kantor, bukan paket data, dan alamatnya benar. Tanya rekan lain: bila semua mengalaminya, hubungi admin."],
    ["Password salah atau lupa", "Minta admin meresetnya. Jangan terus mencoba, karena login akan tertahan 15 menit."],
    ["\"Akun Anda tidak aktif\"", "Akun dinonaktifkan admin. Hubungi admin."],
    ["Menu yang dicari tidak ada", "Periksa Role Aktif di kanan atas. Bila rolenya memang belum ada, minta ke admin."],
    ["Tiba-tiba diminta masuk lagi", "Sesi berakhir setelah 8 jam, atau admin mengubah tampilan aplikasi atau akun Anda. Masuk lagi seperti biasa."],
    ["Kegiatan atau jenis permintaan tidak ada di pilihan", "Minta admin menambahkannya. Jangan memilih kegiatan lain sebagai pengganti."],
    ["File tidak bisa diunggah", "Periksa ukurannya (paling besar 5 MB) dan jenisnya (PDF, Word, Excel, JPG, PNG). Bila PDF hasil pindai terlalu besar, pindai ulang dengan resolusi lebih rendah, misalnya 150-200 dpi."],
    ["Tombol Lanjut tidak bisa diklik", "Masih ada isian atau lampiran wajib yang kosong."],
    ["Lampiran tidak bisa dibuka atau \"File tidak ditemukan\"", "Catat judul dokumen dan nama lampirannya, lalu laporkan ke admin. Jangan mengajukan ulang dulu."],
    ["Arsip di Google Drive meminta izin akses", "Anda sedang memakai akun Google lain. Pindah ke akun yang emailnya Anda isi di Profil."],
    ["Email Google ditolak", "Email itu bukan akun Google. Isi email yang bisa dipakai masuk ke Google Drive."],
    ["Link folder arsip yang disimpan tidak bisa dibuka lagi", "Foldernya mungkin sudah dibuat ulang. Buka arsip lewat tombol di Dashboard, atau salin link baru dari Riwayat Tautan."],
    ["Salah mengirim tautan", "Buka Riwayat Tautan dan cabut sekarang juga. Bila tautannya sudah dibuka orang lain, beri tahu admin."],
    ["Dokumen baru selesai belum ada di Google Drive", "Penyalinan berjalan bertahap. Bila keesokan harinya belum ada juga, beri tahu admin."],
], [5.5, 10.5])
b.p("Saat melapor ke admin, sertakan nama Anda, jam kejadian, halaman yang dibuka, pesan yang muncul, dan tangkapan layarnya. Jangan menyertakan password.")

b.h1("Yang boleh dan tidak boleh dilakukan")
b.tabel(["Lakukan", "Jangan lakukan"], [
    ["Pakai akun sendiri dan ganti password yang diberikan admin", "Meminjamkan akun atau memberi tahu password, termasuk kepada admin"],
    ["Klik Sign Out di komputer bersama", "Menyimpan password di peramban komputer bersama"],
    ["Periksa Role Aktif sebelum bekerja", "Memvalidasi atau menyetujui dokumen tanpa membuka lampirannya"],
    ["Tulis catatan penolakan yang jelas", "Menulis catatan seperti \"salah\" atau \"perbaiki\" saja"],
    ["Bagikan dokumen hanya kepada yang berkepentingan, lalu cabut setelah selesai", "Menyebarkan tautan di grup umum atau media sosial"],
    ["Simpan dokumen asli di atas kertas sesuai aturan arsip", "Menganggap pemeriksaan di DMS menggantikan tanda tangan atau alur fisik"],
    ["Ubah dokumen hanya lewat DMS", "Mengganti nama, memindahkan, atau menghapus file di Google Drive kantor"],
    ["Laporkan ke admin bila ada dokumen atau file yang hilang", "Mengajukan dokumen yang sama dua kali"],
], [8, 8])

b.h1("Daftar istilah")
b.tabel(["Istilah", "Arti"], [
    ["Arsip Kantor", "Folder di Google Drive kantor yang berisi salinan semua dokumen selesai"],
    ["Berkas", "Kumpulan dokumen dengan cara pembayaran dan tahun anggaran yang sama"],
    ["Cara pembayaran", "Klasifikasi berkas, misalnya GUP, TUP, dan LS"],
    ["Dokumen material", "Dokumen yang memiliki nominal realisasi"],
    ["Dokumen non-material", "Dokumen tanpa nominal, misalnya notulen"],
    ["Klasifikasi", "Memasukkan dokumen ke berkas menurut cara pembayarannya"],
    ["Masa simpan", "Lama minimal berkas disimpan sebelum boleh dibersihkan"],
    ["Metadata", "Data tentang dokumen, misalnya judul, tanggal, dan nominal, bukan filenya"],
    ["PJ Kegiatan", "Pegawai yang ditugaskan memimpin sebuah kegiatan"],
    ["PPK", "Pejabat Pembuat Komitmen"],
    ["PPSPM", "Pejabat Penandatangan Surat Perintah Membayar"],
    ["SPM", "Surat Perintah Membayar"],
    ["Tautan", "Link untuk membuka sekumpulan dokumen"],
    ["ZIP", "Satu file yang berisi banyak file. Klik kanan, lalu pilih Extract All untuk membukanya"],
], [4.5, 11.5])

b.simpan("Buku Panduan Pengguna DMS Kepser.docx")
