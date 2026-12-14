// Kunci baris app.drive_folder: pengenal tetap satu folder walau namanya berganti. Murni, tanpa I/O.
import type { DriveArsipSumber } from '#/db/schema/app/drive-arsip-dokumen'

export const KUNCI_FOLDER_ARSIP = 'ARSIP'
export const KUNCI_FOLDER_KUMPULAN = 'KUMPULAN'

export function kunciFolderDokumen(sumber: DriveArsipSumber, sumberId: string): string {
  return `${sumber === 'DOKUMEN' ? 'DOKUMEN' : 'MANUAL'}:${sumberId}`
}

/** Kebalikan `kunciFolderDokumen`; null untuk folder lain. */
export function dokumenDariKunci(kunci: string): { sumber: DriveArsipSumber; sumberId: string } | null {
  const [jenis, sumberId] = kunci.split(':')
  if (jenis === 'DOKUMEN') return { sumber: 'DOKUMEN', sumberId }
  if (jenis === 'MANUAL') return { sumber: 'MANUAL_ARSIP', sumberId }
  return null
}

/** Folder tautan, atau subfolder fungsi dan kegiatan di dalamnya. */
export const kunciFolderTautan = (tautanId: string, ...bagian: string[]): string => ['TAUTAN', tautanId, ...bagian].join(':')

/** ID tautan bila ini folder tautannya sendiri (bukan subfoldernya). */
export function tautanDariKunci(kunci: string): string | null {
  const [jenis, tautanId, ...sisa] = kunci.split(':')
  return jenis === 'TAUTAN' && sisa.length === 0 ? tautanId : null
}
