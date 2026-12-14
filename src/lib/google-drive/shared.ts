// Dipakai server dan klien -- jangan impor modul server di sini.
import type { DriveGalatKategori } from '#/db/schema/app/drive-job'
import type { GoogleDriveAkunStatus } from '#/db/schema/app/google-drive-akun'
import type { LaporanTautanDriveStatus, LaporanTautanSumber } from '#/db/schema/app/laporan-tautan'

export type { DriveGalatKategori, GoogleDriveAkunStatus }

/** Alasan kartu "Google Drive" di dialog Bagikan Tautan nonaktif (SPEC 10.1). */
export const DRIVE_ALASAN_TIDAK_TERSEDIA = {
  BELUM_DIKONFIGURASI: 'Fitur Google Drive belum dikonfigurasi',
  BELUM_ADA_AKUN: 'Belum ada akun Google Drive terhubung — hubungi Admin',
  PERLU_HUBUNG_ULANG: 'Akun Google Drive perlu dihubungkan ulang — hubungi Admin',
} as const

export type DriveAlasan = keyof typeof DRIVE_ALASAN_TIDAK_TERSEDIA

/** Email luar (bukan pegawai) paling banyak per tautan Google Drive. */
export const TAUTAN_EMAIL_LUAR_MAKS = 10

/** Penyebab satu dokumen tidak ikut, atau sementara kosong, di tautan Google Drive. */
export const ALASAN_DILEWATI_LABEL = {
  DIBATALKAN: 'Dokumen dibatalkan',
  DIMUSNAHKAN: 'Berkas sudah dimusnahkan',
  DIBERSIHKAN: 'Lampiran sudah dibersihkan',
  DIHAPUS: 'Dokumen sudah dihapus',
  DIKEMBALIKAN: 'Sedang diperbaiki pembuatnya',
  TANPA_FILE: 'Tidak ada lampiran yang bisa diunggah',
  GAGAL: 'Gagal diunggah ke arsip',
} as const

export type AlasanDilewati = keyof typeof ALASAN_DILEWATI_LABEL

export type TautanEmailLuar = { id: string; email: string; status: 'MENUNGGU' | 'AKTIF' | 'DITOLAK' }

export type TautanDriveDokumen = {
  id: string
  /** null: dokumennya sudah dihapus dari DMS. */
  nama: string | null
  /** Link folder dokumen di arsip; null selama belum siap atau dilewati. */
  url: string | null
  status: 'MENUNGGU' | 'SIAP' | 'DILEWATI'
  alasan: AlasanDilewati | null
  /** Foldernya pernah dibuat ulang, jadi link yang dulu disalin sudah mati. */
  link_berubah_sejak: string | null
}

/** Respons GET /api/laporan/tautan/$id; hanya untuk pembuat tautan Google Drive. */
export type TautanDriveRincianResponse = {
  id: string
  judul: string
  drive_status: LaporanTautanDriveStatus
  drive_url: string | null
  drive_galat: string | null
  drive_tertunda_akun: boolean
  link_berubah_sejak: string | null
  jumlah_dokumen: number
  jumlah_siap: number
  jumlah_dilewati: number
  /** Akun tautan ini masih dipakai, jadi email luar masih bisa ditambahkan. */
  bisa_tambah_email: boolean
  email_luar: TautanEmailLuar[]
  halaman: number
  jumlah_halaman: number
  dokumen: TautanDriveDokumen[]
}

/** Pesan pendek per kategori galat; disimpan di drive_job.galat_pesan dan ditampilkan ke pengguna. */
export const DRIVE_PESAN_GALAT: Record<DriveGalatKategori, string> = {
  SEMENTARA: 'Gangguan sementara saat menghubungi Google Drive',
  TOKEN_TIDAK_VALID: 'Akun Google Drive perlu dihubungkan ulang',
  KUOTA_PENUH: 'Kuota Google Drive penuh',
  TIDAK_DITEMUKAN: 'Folder di Drive tidak ditemukan — cabut lalu buat tautan baru',
  EMAIL_DITOLAK: 'Google menolak email ini — pastikan emailnya akun Google',
  PERMANEN: 'Google Drive menolak permintaan',
  AKUN_DIPUTUS: 'Akun Google Drive diputus — hapus manual di Drive',
}

/**
 * Penyebab akun robot belum bisa mengatur siapa yang boleh membuka arsip. Pesannya ikut tersimpan di
 * drive_job.galat_pesan, jadi dipakai juga untuk mengenali penyebabnya.
 */
export const ROBOT_PESAN = {
  BELUM_DIPASANG: 'Akun robot Google Drive belum dipasang di server',
  TIDAK_TERBACA: 'File kunci akun robot Google Drive tidak terbaca',
  KUNCI_DITOLAK: 'Google menolak kunci akun robot',
  BELUM_DIBAGIKAN: 'Folder arsip belum dibagikan ke akun robot',
} as const

export type MasalahRobot = keyof typeof ROBOT_PESAN

export type KeadaanArsipPegawai = 'BELUM_DIISI' | 'DIPROSES' | 'SIAP' | 'DITOLAK' | 'BELUM_TERSEDIA'

/** Respons GET /api/google-drive/arsip: kartu Beranda dan bagian email di Profil. */
export type ArsipPegawaiResponse = {
  keadaan: KeadaanArsipPegawai
  /** Email yang sudah dikonfirmasi pegawai. */
  email: string | null
  /** Isian awal formulir; bisa berasal dari ketikan ADMIN yang belum dikonfirmasi. */
  email_awal: string | null
  /** Link folder `DMS Kepser`; null bila pegawai belum bisa membukanya. */
  url: string | null
  bisa_dibuka: boolean
  boleh_kosong: boolean
}

/** Respons GET /api/google-drive/status. */
export type GoogleDriveStatusResponse = {
  tersedia: boolean
  alasan: DriveAlasan | null
}

export type GoogleDriveAkunSummary = {
  id: string
  email: string
  status: GoogleDriveAkunStatus
  perlu_hubung_ulang: boolean
  jumlah_tautan_aktif: number
  jumlah_job_gagal: number
}

/** Job hapus yang GAGAL; ADMIN menghapus foldernya sendiri di Drive. */
export type PerluHapusManualItem = {
  job_id: string
  judul_tautan: string
  nama_folder: string
  email_akun: string
  kategori: DriveGalatKategori | null
}

/** Kartu arsip di Pengaturan ADMIN. Hanya angka dan waktu; nama dokumen tidak pernah dikirim. */
export type RingkasanArsip = {
  terunggah: number
  menunggu: number
  gagal: number
  file_tidak_tersedia: number
  /** Rem pengaman aktif sejak: terlalu banyak isi arsip hilang, menunggu keputusan ADMIN. */
  perlu_tinjauan_sejak: string | null
  /** Email akun robot (null bila kuncinya belum terbaca) dan yang menghalanginya mengatur akses arsip. */
  robot: { email: string | null; masalah: MasalahRobot | null }
  pemeriksaan: {
    berjalan: boolean
    terakhir_pada: string | null
    berikutnya_pada: string | null
    /** Penyebab percobaan terakhir gagal; null bila yang terakhir berhasil. */
    galat: DriveGalatKategori | null
    hasil: { item_diperiksa: number; dokumen_diantrekan: number; diperbaiki: number; hilang: number } | null
  }
}

/** Dokumen yang sudah tidak ada di DMS tetapi salinannya masih tertinggal di akun itu. */
export type DokumenPerluHapus = { email_akun: string; jumlah: number }

export type AksiArsip = 'PERIKSA_SEKARANG' | 'COBA_LAGI' | 'BUAT_ULANG'

/** Respons GET /api/admin/google-drive. */
export type GoogleDriveAdminResponse = {
  dikonfigurasi: boolean
  akun_aktif: GoogleDriveAkunSummary | null
  akun_lain: GoogleDriveAkunSummary[]
  perlu_hapus_manual: PerluHapusManualItem[]
  arsip: RingkasanArsip | null
  dokumen_perlu_hapus: DokumenPerluHapus[]
}

export type MulaiHubungMode = 'HUBUNGKAN' | 'GANTI' | 'HUBUNGKAN_ULANG'

const FOLDER_JUDUL_MAX_LENGTH = 150
const FOLDER_JUDUL_BAWAAN = 'Tautan Laporan'
// Karakter yang bermasalah di nama folder saat diunduh/disinkron ke Windows.
const FOLDER_KARAKTER_TERLARANG = /[/\\:*?"<>|\u0000-\u001f\u007f]/g

const tanggalJakarta = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/**
 * Nama folder tautan di Drive: `<judul> (<YYYY-MM-DD>)`, tanggal zona Asia/Jakarta. Tautan berkas tanpa
 * tanggal, karena isinya terus mengikuti berkasnya.
 */
export function buildDriveFolderName(judul: string, createdAt: Date, sumber?: LaporanTautanSumber): string {
  const bersih = judul.replace(FOLDER_KARAKTER_TERLARANG, '-').replace(/\s+/g, ' ').trim()
  // Array.from memotong per code point supaya tidak membelah emoji/surrogate.
  const dipotong = Array.from(bersih).slice(0, FOLDER_JUDUL_MAX_LENGTH).join('').trim()
  const nama = dipotong || FOLDER_JUDUL_BAWAAN
  return sumber === 'BERKAS' ? nama : `${nama} (${tanggalJakarta.format(createdAt)})`
}
