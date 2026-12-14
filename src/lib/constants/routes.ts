import { ROLE_NAMES, type RoleName } from './roles'

export const ROUTES = {
  HOME: '/',
  LOGIN: '/login',
  FORBIDDEN: '/forbidden',
  PROFILE: '/profile',
  HELP: '/bantuan',
  API_PREFIX: '/api/',
  PEGAWAI: {
    ROOT: '/pegawai',
    DOKUMEN: '/pegawai/dokumen',
    AJU_DOKUMEN: '/pegawai/dokumen/aju',
    REVISI: '/pegawai/revisi',
    LAPORAN_SAYA: '/pegawai/laporan/saya',
    LAPORAN_KINERJA: '/pegawai/laporan/kinerja',
    PENAMBAHAN_DOKUMEN: '/pegawai/penambahan-dokumen',
    MONITORING_DOKUMEN_TIM: '/pegawai/monitoring-dokumen-tim',
    PEMBERSIHAN_DOKUMEN: '/pegawai/pembersihan-dokumen',
    ACTIVITY_LOG: '/pegawai/activity-log',
  },
  PPK: {
    ROOT: '/ppk',
    INBOX: '/ppk/inbox',
    TERVALIDASI: '/ppk/tervalidasi',
    DITOLAK: '/ppk/ditolak',
    REVISI: '/ppk/revisi',
    DOKUMEN_KETUA_TIM: '/ppk/dokumen-ketua-tim',
    MONITORING_REALISASI: '/ppk/monitoring-realisasi',
    ACTIVITY_LOG: '/ppk/activity-log',
  },
  PPSPM: {
    ROOT: '/ppspm',
    INBOX: '/ppspm/inbox',
    DITOLAK: '/ppspm/ditolak',
    SELESAI: '/ppspm/selesai',
    DOKUMEN_KETUA_TIM: '/ppspm/dokumen-ketua-tim',
    MONITORING_REALISASI: '/ppspm/monitoring-realisasi',
    ACTIVITY_LOG: '/ppspm/activity-log',
  },
  KEPALA_SUB_BAGIAN_UMUM: {
    ROOT: '/kasubag',
    INBOX: '/kasubag/inbox',
    BERKAS_AKTIF: '/kasubag/berkas',
    BERKAS_TERTUTUP: '/kasubag/berkas/tertutup',
    PEMBERSIHAN: '/kasubag/pembersihan',
    PENAMBAHAN_ARSIP: '/kasubag/penambahan-arsip',
    KLASIFIKASI: '/kasubag/klasifikasi',
    ACTIVITY_LOG: '/kasubag/activity-log',
  },
  PENANGGUNG_JAWAB_KINERJA: {
    ROOT: '/penanggung-jawab-kinerja',
    LAPORAN_KINERJA: '/penanggung-jawab-kinerja/laporan-kinerja',
    ACTIVITY_LOG: '/penanggung-jawab-kinerja/activity-log',
  },
  ADMIN: {
    ROOT: '/admin',
    MASTER_USER: '/admin/master-data/user',
    MASTER_FUNGSI: '/admin/master-data/fungsi',
    MASTER_KEGIATAN: '/admin/master-data/kegiatan',
    MASTER_KOMPONEN: '/admin/master-data/komponen',
    MASTER_JENIS: '/admin/master-data/jenis',
    MASTER_KATEGORI: '/admin/master-data/kategori',
    MASTER_DETAIL: '/admin/master-data/detail',
    MASTER_KELENGKAPAN: '/admin/master-data/kelengkapan',
    TAUTAN: '/admin/tautan',
    SETTINGS: '/admin/settings',
    ACTIVITY_LOG: '/admin/activity-log',
  },
} as const

// Endpoint Google Drive (SPEC 7.3). Path rute file-based tetap ditulis literal
// di createFileRoute; konstanta ini dipakai klien dan tes.
export const GOOGLE_DRIVE_API = {
  STATUS: '/api/google-drive/status',
  ARSIP_PEGAWAI: '/api/google-drive/arsip',
  ARSIP_EMAIL: '/api/google-drive/arsip/email',
  ARSIP_BISA_DIBUKA: '/api/google-drive/arsip/bisa-dibuka',
  ADMIN: '/api/admin/google-drive',
  MULAI_HUBUNG: '/api/admin/google-drive/mulai-hubung',
  HUBUNGKAN: '/api/admin/google-drive/hubungkan',
  putuskan: (id: string) => `/api/admin/google-drive/${encodeURIComponent(id)}/putuskan`,
  COBA_LAGI_PENGHAPUSAN: '/api/admin/google-drive/coba-lagi-penghapusan',
  ARSIP: '/api/admin/google-drive/arsip',
} as const

/** Segmen rute peran yang boleh mengembalikan dokumen dari PJ Kegiatan. */
export type PengembaliKetuaTim = 'ppk' | 'ppspm' | 'kasubag'

export const DOKUMEN_API = {
  penambahanKetuaTim: '/api/pegawai/penambahan-dokumen',
  batalkan: (id: string) => `/api/dokumen/${encodeURIComponent(id)}/batalkan`,
  kirimUlang: (id: string) => `/api/dokumen/${encodeURIComponent(id)}/submit`,
  kembalikanKetuaTim: (peran: PengembaliKetuaTim, id: string) =>
    `/api/${peran}/dokumen/${encodeURIComponent(id)}/kembalikan-ketua-tim`,
} as const

export const TAUTAN_API = {
  riwayat: (sumber: string) => `/api/laporan/tautan?sumber=${encodeURIComponent(sumber)}`,
  /** Tautan satu berkas arsip, untuk Kepala Sub Bagian Umum. */
  berkas: (berkasId: string) => `/api/kasubag/berkas/${encodeURIComponent(berkasId)}/tautan`,
  cabut: (id: string) => `/api/laporan/tautan/${encodeURIComponent(id)}/revoke`,
  ADMIN: '/api/admin/tautan',
  cabutOlehAdmin: (id: string) => `/api/admin/tautan/${encodeURIComponent(id)}/cabut`,
  rincian: (id: string, halaman = 1) => `/api/laporan/tautan/${encodeURIComponent(id)}?halaman=${halaman}`,
  tambahEmail: (id: string) => `/api/laporan/tautan/${encodeURIComponent(id)}/email`,
  cabutEmail: (id: string, emailId: string) => `/api/laporan/tautan/${encodeURIComponent(id)}/email/${encodeURIComponent(emailId)}/cabut`,
  cobaLagi: (id: string) => `/api/laporan/tautan/${encodeURIComponent(id)}/coba-lagi`,
} as const

export const PUBLIC_PATHS = [ROUTES.LOGIN, ROUTES.API_PREFIX] as const

export const ROLE_DEFAULT_ROUTE: Record<RoleName, string> = {
  PEGAWAI: ROUTES.PEGAWAI.ROOT,
  PPK: ROUTES.PPK.ROOT,
  PPSPM: ROUTES.PPSPM.ROOT,
  KEPALA_SUB_BAGIAN_UMUM: ROUTES.KEPALA_SUB_BAGIAN_UMUM.ROOT,
  PENANGGUNG_JAWAB_KINERJA: ROUTES.PENANGGUNG_JAWAB_KINERJA.ROOT,
  ADMIN: ROUTES.ADMIN.ROOT,
}

export function getDefaultRouteForRoles(
  assignedRoles: readonly RoleName[],
  activeUxRole?: RoleName | null,
): string {
  if (activeUxRole && assignedRoles.includes(activeUxRole)) {
    return ROLE_DEFAULT_ROUTE[activeUxRole]
  }

  const firstAssignedRole = ROLE_NAMES.find((role) => assignedRoles.includes(role))
  return firstAssignedRole ? ROLE_DEFAULT_ROUTE[firstAssignedRole] : ROUTES.LOGIN
}

export const MESH_ROUTES = [
  ROUTES.HOME,
  ROUTES.PEGAWAI.ROOT,
  ROUTES.PPK.ROOT,
  ROUTES.PPSPM.ROOT,
  ROUTES.KEPALA_SUB_BAGIAN_UMUM.ROOT,
  ROUTES.PENANGGUNG_JAWAB_KINERJA.ROOT,
  ROUTES.ADMIN.ROOT,
] as const

