// Server-only module. Do not import from client components.
//
// Folder buatan DMS di Drive, dikenali lewat `kunci` di app.drive_folder walau namanya
// berganti. Setiap fungsi "langkah" mengembalikan satu pekerjaan berikutnya (atau null bila
// sudah beres), supaya handler bisa membaca ulang keadaan dokumen di antara langkah.
import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import type { DriveArsipSumber } from '#/db/schema/app/drive-arsip-dokumen'
import { KUNCI_FOLDER_AKAR, driveFolder, type DriveFolder } from '#/db/schema/app/drive-folder'
import { DRIVE_HTTP_TIMEOUT_MS, DRIVE_MY_DRIVE_ID } from '#/lib/google-drive/config'
import { DriveApiError, isDriveNotFound } from '#/lib/google-drive/drive-errors'
import { enqueueDriveJob } from '#/lib/google-drive/jobs'
import type { LokasiArsip } from '#/lib/google-drive/keadaan-arsip'
import type { DriveExecutor, KonteksDrive } from '#/lib/google-drive/sambungan'
import { BATAS_NAMA, NAMA_CADANGAN, bersihkanNama, buatPenamaUnik } from '#/lib/susunan/nama-arsip'

export type Langkah = () => Promise<void>

export const KUNCI_FOLDER_ARSIP = 'ARSIP'
export const NAMA_FOLDER_ARSIP = 'Arsip'

/**
 * Selama ini setelah `dicoba_pada`, folder bersama dianggap masih dibuat proses lain: satu
 * pencarian dan satu pembuatan, masing-masing dibatasi DRIVE_HTTP_TIMEOUT_MS.
 */
const MASIH_DIBUAT_MS = 2 * DRIVE_HTTP_TIMEOUT_MS

/** Folder bersama sedang dibuat proses lain; job dijadwalkan ulang tanpa menambah percobaan. */
export class FolderSedangDibuat extends Error {
  constructor(readonly tungguMs: number) {
    super('Folder arsip sedang dibuat proses lain')
    this.name = 'FolderSedangDibuat'
  }
}

export function kunciFolderDokumen(sumber: DriveArsipSumber, sumberId: string): string {
  return `${sumber === 'DOKUMEN' ? 'DOKUMEN' : 'MANUAL'}:${sumberId}`
}

/** Kebalikan `kunciFolderDokumen`; null untuk folder bersama. */
export function dokumenDariKunci(kunci: string): { sumber: DriveArsipSumber; sumberId: string } | null {
  const [jenis, sumberId] = kunci.split(':')
  if (jenis === 'DOKUMEN') return { sumber: 'DOKUMEN', sumberId }
  if (jenis === 'MANUAL') return { sumber: 'MANUAL_ARSIP', sumberId }
  return null
}

/** Isian baris folder yang hilang permanen di Drive: perlu dibuat ulang dengan link baru. */
export const catatanFolderHilang = (now: Date) =>
  ({ driveId: null, url: null, dicobaPada: null, selaras: true, dibuatUlangPada: now })

/** Isian baris file yang hilang permanen di Drive: perlu diunggah ulang. */
export const CATATAN_FILE_HILANG = {
  status: 'MENUNGGU', driveFileId: null, md5: null, dicobaPada: null, diunggahPada: null, selaras: true,
} as const

export const namaFolderFungsi = (nama: string) => bersihkanNama(nama, NAMA_CADANGAN.fungsi)
export const namaFolderKegiatan = (nama: string) => bersihkanNama(nama, NAMA_CADANGAN.kegiatan)

export async function cariFolder(db: DriveExecutor, akunId: string, kunci: string): Promise<DriveFolder | null> {
  const [row] = await db
    .select()
    .from(driveFolder)
    .where(and(eq(driveFolder.akunId, akunId), eq(driveFolder.kunci, kunci)))
  return row ?? null
}

export async function muatFolder(db: DriveExecutor, id: string | null): Promise<DriveFolder | null> {
  if (!id) return null
  const [row] = await db.select().from(driveFolder).where(eq(driveFolder.id, id))
  return row ?? null
}

/** Nama yang belum dipakai folder lain di induk yang sama. */
export async function namaUnikDiInduk(
  db: DriveExecutor,
  { indukId, kecualiId, nama, maks }: { indukId: string; kecualiId?: string; nama: string; maks: number },
): Promise<string> {
  const lain = await db
    .select({ nama: driveFolder.nama })
    .from(driveFolder)
    .where(and(eq(driveFolder.indukId, indukId), ...(kecualiId ? [ne(driveFolder.id, kecualiId)] : [])))
  return buatPenamaUnik(lain.map(row => row.nama))({ nama, maks })
}

async function siapkanBaris(
  db: DriveExecutor,
  { akunId, kunci, indukId, nama, maks }: { akunId: string; kunci: string; indukId: string; nama: string; maks: number },
): Promise<DriveFolder> {
  await db
    .insert(driveFolder)
    .values({ akunId, kunci, indukId, nama: await namaUnikDiInduk(db, { indukId, nama, maks }) })
    .onConflictDoNothing({ target: [driveFolder.akunId, driveFolder.kunci] })
  return (await cariFolder(db, akunId, kunci))!
}

/**
 * Folder yang dulu sempat diminta tetapi responsnya hilang. Dicari di induk saat percobaan itu,
 * yang masih tercatat di barisnya. null bila belum pernah dicoba atau memang tidak terbuat.
 */
export async function cariFolderTertinggal({ db, drive }: KonteksDrive, folder: DriveFolder): Promise<string | null> {
  if (!folder.dicobaPada) return null
  const parentId = folder.indukId ? (await muatFolder(db, folder.indukId))?.driveId : DRIVE_MY_DRIVE_ID
  if (!parentId) return null
  return drive.findChildByAppProperty({ parentId, key: 'dmsId', value: folder.id })
}

/** Buat folder di Drive untuk baris yang belum punya drive_id. `induk` null hanya untuk folder akar. */
async function buatFolder(
  ctx: KonteksDrive,
  folder: DriveFolder,
  { induk, nama, bersama, now }: { induk: DriveFolder | null; nama: string; bersama: boolean; now: () => Date },
): Promise<void> {
  const { db, drive } = ctx
  const mulai = now()
  if (bersama && folder.dicobaPada) {
    const sisa = folder.dicobaPada.getTime() + MASIH_DIBUAT_MS - mulai.getTime()
    if (sisa > 0) throw new FolderSedangDibuat(sisa)
  }
  // Bersyarat pada nilai lama: bila dua proses sampai di sini bersamaan, hanya satu yang membuat.
  const dapat = await db
    .update(driveFolder)
    .set({ dicobaPada: mulai })
    .where(and(
      eq(driveFolder.id, folder.id),
      isNull(driveFolder.driveId),
      sql`${driveFolder.dicobaPada} IS NOT DISTINCT FROM ${folder.dicobaPada}::timestamptz`,
    ))
    .returning({ id: driveFolder.id })
  if (dapat.length === 0) throw new FolderSedangDibuat(0)

  const parentId = induk?.driveId ?? undefined
  const tertinggal = await cariFolderTertinggal(ctx, folder)
  if (tertinggal) {
    // Nama atau lokasinya bisa sudah berubah sejak percobaan itu, jadi disamakan sekalian.
    await drive.updateItem({ fileId: tertinggal, name: nama, parentId })
  }
  const driveId = tertinggal
    ?? (await drive.createFolder({ name: nama, parentId, appProperties: { dmsId: folder.id } })).id
  await db
    .update(driveFolder)
    .set({ driveId, url: null, nama, indukId: induk?.id ?? null, dicobaPada: null, selaras: true })
    .where(eq(driveFolder.id, folder.id))
  // Folder akar yang baru belum bisa dibuka siapa pun.
  if (folder.kunci === KUNCI_FOLDER_AKAR) {
    await enqueueDriveJob(db, { jenis: 'SINKRON_IZIN', akunId: folder.akunId, targetId: folder.id, now: now() })
  }
}

/** Folder bersama yang belum ada di Drive dibuat, mulai dari induknya yang paling atas. */
export async function pastikanFolderBersama(ctx: KonteksDrive, folder: DriveFolder, now: () => Date): Promise<DriveFolder> {
  if (folder.driveId) return folder
  const barisInduk = await muatFolder(ctx.db, folder.indukId)
  const induk = barisInduk && await pastikanFolderBersama(ctx, barisInduk, now)
  await buatFolder(ctx, folder, { induk, nama: folder.nama, bersama: true, now })
  return (await muatFolder(ctx.db, folder.id))!
}

/**
 * Pastikan ARSIP -> fungsi -> kegiatan -> periode ada. Mengembalikan langkah pembuatan
 * berikutnya, atau folder periodenya bila semuanya sudah ada. Nama folder bersama tidak
 * disamakan di sini; itu tugas SINKRON_FOLDER.
 */
export async function langkahFolderBersama(
  ctx: KonteksDrive,
  lokasi: LokasiArsip,
  now: () => Date,
): Promise<{ langkah: Langkah } | { periode: DriveFolder }> {
  const { db, akun } = ctx
  const { fungsiId, kegiatanId } = lokasi
  const susunan = [
    { kunci: KUNCI_FOLDER_ARSIP, nama: NAMA_FOLDER_ARSIP, maks: BATAS_NAMA.fungsi },
    { kunci: `FUNGSI:${fungsiId}`, nama: namaFolderFungsi(lokasi.namaFungsi), maks: BATAS_NAMA.fungsi },
    { kunci: `KEGIATAN:${fungsiId}:${kegiatanId}`, nama: namaFolderKegiatan(lokasi.namaKegiatan), maks: BATAS_NAMA.kegiatan },
    { kunci: `PERIODE:${fungsiId}:${kegiatanId}:${lokasi.kunciPeriode}`, nama: lokasi.namaPeriode, maks: BATAS_NAMA.periode },
  ]

  const akar = await cariFolder(db, akun.id, KUNCI_FOLDER_AKAR)
  if (!akar) throw new DriveApiError('TIDAK_DITEMUKAN')
  const buat = (folder: DriveFolder) => ({ langkah: async () => { await pastikanFolderBersama(ctx, folder, now) } })
  // Hanya kosong setelah pemeriksaan memastikan folder akarnya hilang permanen.
  if (!akar.driveId) return buat(akar)
  let induk = akar
  for (const bagian of susunan) {
    const folder = await cariFolder(db, akun.id, bagian.kunci)
      ?? await siapkanBaris(db, { akunId: akun.id, indukId: induk.id, ...bagian })
    if (!folder.driveId) return buat(folder)
    induk = folder
  }
  return { periode: induk }
}

/** Folder satu dokumen: dibuat, dipindah, dinamai ulang, atau diambil linknya. null bila sudah beres. */
export async function langkahFolderDokumen(
  ctx: KonteksDrive,
  { kunci, periode, namaDokumen, now, saatHilang }: {
    kunci: string
    periode: DriveFolder
    namaDokumen: string
    now: () => Date
    /** Folder ini sudah hilang permanen di Drive, sedangkan induknya masih ada. */
    saatHilang: (folder: DriveFolder) => Promise<void>
  },
): Promise<{ langkah: Langkah } | { folder: DriveFolder }> {
  const { db, drive, akun } = ctx
  const maks = BATAS_NAMA.dokumen
  const folder = await cariFolder(db, akun.id, kunci)
    ?? await siapkanBaris(db, { akunId: akun.id, kunci, indukId: periode.id, nama: namaDokumen, maks })
  const nama = await namaUnikDiInduk(db, { indukId: periode.id, kecualiId: folder.id, nama: namaDokumen, maks })
  const driveId = folder.driveId
  if (!driveId) return { langkah: () => buatFolder(ctx, folder, { induk: periode, nama, bersama: false, now }) }

  if (folder.nama !== nama || folder.indukId !== periode.id || !folder.selaras) {
    return {
      langkah: async () => {
        try {
          await drive.updateItem({ fileId: driveId, name: nama, parentId: periode.driveId!, trashed: false })
        } catch (error) {
          // Yang hilang bisa juga induknya. Folder bersama yang hilang berarti kerusakan besar (mis.
          // Client ID diganti): tidak dibuat ulang di sini, menunggu pemeriksaan dan rem pengamannya.
          if (!isDriveNotFound(error) || !await drive.fileExists(periode.driveId!)) throw error
          await saatHilang(folder)
          return
        }
        await db.update(driveFolder).set({ nama, indukId: periode.id, selaras: true }).where(eq(driveFolder.id, folder.id))
      },
    }
  }
  if (!folder.url) {
    return {
      langkah: async () => {
        const url = await drive.getWebViewLink(driveId)
        await db.update(driveFolder).set({ url }).where(eq(driveFolder.id, folder.id))
      },
    }
  }
  return { folder }
}
