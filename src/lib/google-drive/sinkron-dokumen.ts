// Server-only module. Do not import from client components.
//
// Handler SINKRON_DOKUMEN: menyamakan folder dan file satu dokumen di Drive dengan keadaan
// TERKINI di database. Bekerja selangkah demi selangkah: baca keadaan, kerjakan satu
// perubahan di Drive, ulangi. Karena keadaan dibaca ulang sebelum tiap file, dokumen yang
// dikembalikan atau dibersihkan di tengah unggahan tidak tertinggal di Drive.
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { and, asc, eq, ne } from 'drizzle-orm'
import { driveArsipDokumen, type DriveArsipDokumen, type DriveArsipDokumenStatus } from '#/db/schema/app/drive-arsip-dokumen'
import { driveArsipFile, type DriveArsipFile } from '#/db/schema/app/drive-arsip-file'
import { driveFolder, type DriveFolder } from '#/db/schema/app/drive-folder'
import { laporanTautanItem } from '#/db/schema/app/laporan-tautan-item'
import { auditLog } from '#/db/schema/audit/audit-log'
import { bacaLampiran } from '#/lib/google-drive/baca-lampiran'
import type { DriveClient } from '#/lib/google-drive/drive-client'
import { DriveApiError, isDriveNotFound } from '#/lib/google-drive/drive-errors'
import {
  CATATAN_FILE_HILANG,
  FolderSedangDibuat,
  cariFolder,
  cariFolderTertinggal,
  catatanFolderHilang,
  langkahFolderBersama,
  langkahFolderDokumen,
  type Langkah,
} from '#/lib/google-drive/folder-arsip'
import { lanjutkanDriveJob } from '#/lib/google-drive/jobs'
import { kunciFolderDokumen } from '#/lib/google-drive/kunci-folder'
import {
  keadaanArsipSeharusnya,
  type AlasanTidakAda,
  type FileSeharusnya,
  type KeadaanArsip,
} from '#/lib/google-drive/keadaan-arsip'
import type { DriveJobHandler } from '#/lib/google-drive/runner'
import {
  DRIVE_IRISAN_MS,
  bukaSambungan,
  type DriveExecutor,
  type KonteksDrive,
  type SambunganDrive,
} from '#/lib/google-drive/sambungan'
import { majukanTautan } from '#/lib/google-drive/sinkron-tautan'

type Konteks = KonteksDrive & {
  arsip: DriveArsipDokumen
  now: () => Date
  /** File yang sudah dicek di server pada putaran ini dan tidak bisa diunggah. */
  tidakTersedia: Set<string>
  /** Unggahan yang ditolak karena foldernya tidak ditemukan hanya boleh memeriksa folder sekali. */
  folderDiperiksa: boolean
}

type Rencana = { langkah: Langkah } | { status: DriveArsipDokumenStatus; alasan?: AlasanTidakAda }

export function buatHandlerSinkronDokumen(sambungan: SambunganDrive = {}): DriveJobHandler {
  return async ({ job, now }) => {
    const konteksDrive = await bukaSambungan(job.akunId, sambungan)
    const { db } = konteksDrive
    const [arsip] = await db.select().from(driveArsipDokumen).where(eq(driveArsipDokumen.id, job.targetId))
    if (!arsip) return { hasil: 'DIBATALKAN' }

    const ctx: Konteks = { ...konteksDrive, arsip, now, tidakTersedia: new Set(), folderDiperiksa: false }
    const mulai = now().getTime()
    try {
      for (;;) {
        const rencana = await rencanakan(ctx, await keadaanArsipSeharusnya(db, arsip.sumber, arsip.sumberId))
        if (!('langkah' in rencana)) {
          await db
            .update(driveArsipDokumen)
            .set({ status: rencana.status, alasanHapus: rencana.alasan ?? null, diperbaruiPada: now() })
            .where(eq(driveArsipDokumen.id, arsip.id))
          await majukanTautan(db, { arsipDokumenId: arsip.id, now: now() })
          return { hasil: 'SELESAI' }
        }
        if (now().getTime() - mulai >= DRIVE_IRISAN_MS) {
          await lanjutkanDriveJob(job.id, { now: now(), executor: db })
          return { hasil: 'DITUNDA' }
        }
        await rencana.langkah()
      }
    } catch (error) {
      if (!(error instanceof FolderSedangDibuat)) throw error
      await lanjutkanDriveJob(job.id, { now: now(), ms: error.tungguMs, executor: db })
      return { hasil: 'DITUNDA' }
    }
  }
}

/** Job dokumen ini berhenti GAGAL. Dipanggil runner; pemeriksaan harian mengantrekannya lagi. */
export async function tandaiArsipGagal(arsipDokumenId: string, executor?: DriveExecutor): Promise<void> {
  const db = executor ?? (await import('#/db/client')).db
  await db
    .update(driveArsipDokumen)
    .set({ status: 'GAGAL' })
    .where(and(eq(driveArsipDokumen.id, arsipDokumenId), ne(driveArsipDokumen.status, 'DIHAPUS')))
}

async function rencanakan(ctx: Konteks, keadaan: KeadaanArsip): Promise<Rencana> {
  if (keadaan.keadaan === 'TIDAK_ADA') return rencanaHapus(ctx, keadaan.alasan)

  const kunci = kunciFolderDokumen(ctx.arsip.sumber, ctx.arsip.sumberId)
  const files = await ctx.db
    .select()
    .from(driveArsipFile)
    .where(eq(driveArsipFile.arsipDokumenId, ctx.arsip.id))
    .orderBy(asc(driveArsipFile.id))

  // Menghapus lebih dulu: file yang tidak berlaku lagi tidak menunggu unggahan.
  const berlaku = new Set(keadaan.keadaan === 'BERISI' ? keadaan.files.map(file => file.sumberKunci) : [])
  const usang = files.find(file => !berlaku.has(file.sumberKunci))
  if (usang) return { langkah: async () => hapusFile(ctx, usang, await cariFolder(ctx.db, ctx.akun.id, kunci)) }
  if (keadaan.keadaan === 'KOSONG') return { status: 'KOSONG' }

  // Akun lama (setelah ganti akun) tidak menerima unggahan atau perubahan nama.
  if (ctx.akun.status !== 'AKTIF') {
    const lengkap = keadaan.files.every(file => files.some(row => row.sumberKunci === file.sumberKunci && row.status !== 'MENUNGGU'))
    return { status: lengkap ? 'LENGKAP' : 'MENUNGGU' }
  }

  const bersama = await langkahFolderBersama(ctx, keadaan.lokasi, ctx.now)
  if ('langkah' in bersama) return bersama
  const milikDokumen = await langkahFolderDokumen(ctx, {
    kunci,
    periode: bersama.periode,
    namaDokumen: keadaan.lokasi.namaDokumen,
    now: ctx.now,
    saatHilang: folder => kosongkanCatatanFolder(ctx, folder),
  })
  if ('langkah' in milikDokumen) return milikDokumen
  const { folder } = milikDokumen
  if (ctx.arsip.folderId !== folder.id) {
    await ctx.db.update(driveArsipDokumen).set({ folderId: folder.id }).where(eq(driveArsipDokumen.id, ctx.arsip.id))
    ctx.arsip = { ...ctx.arsip, folderId: folder.id }
  }

  for (const file of keadaan.files) {
    const row = files.find(item => item.sumberKunci === file.sumberKunci)
    if (row?.status === 'TERUNGGAH') {
      if (row.namaFile !== file.namaFile || !row.selaras) return { langkah: () => samakanFile(ctx, row, file, folder) }
    } else if (!row || !ctx.tidakTersedia.has(row.id)) {
      return { langkah: () => unggahFile(ctx, row, file, folder) }
    }
  }
  return { status: 'LENGKAP' }
}

async function hapusDiDrive(drive: DriveClient, fileId: string): Promise<void> {
  try {
    await drive.deleteFile(fileId)
  } catch (error) {
    // Sudah tidak ada: memang itu tujuannya.
    if (!isDriveNotFound(error)) throw error
  }
}

async function cariFileTertinggal({ drive }: Konteks, row: DriveArsipFile, folder: DriveFolder | null): Promise<string | null> {
  if (!row.dicobaPada || !folder?.driveId) return null
  return drive.findChildByAppProperty({ parentId: folder.driveId, key: 'dmsId', value: row.id })
}

async function hapusFile(ctx: Konteks, row: DriveArsipFile, folder: DriveFolder | null): Promise<void> {
  const fileId = row.driveFileId ?? await cariFileTertinggal(ctx, row, folder)
  if (fileId) await hapusDiDrive(ctx.drive, fileId)
  await ctx.db.delete(driveArsipFile).where(eq(driveArsipFile.id, row.id))
}

async function samakanFile(ctx: Konteks, row: DriveArsipFile, file: FileSeharusnya, folder: DriveFolder): Promise<void> {
  const fileId = row.driveFileId!
  // md5 dikosongkan pemeriksaan: isinya di Drive berbeda dengan file server. Bila file servernya
  // tidak bisa dibaca, isi di Drive dibiarkan dan pemeriksaan berikutnya mencoba lagi.
  const isi = row.md5 === null ? await bacaLampiran(file.logicalPath) : null
  try {
    await ctx.drive.updateItem({
      fileId,
      name: file.namaFile,
      ...(row.selaras ? {} : { parentId: folder.driveId!, trashed: false as const }),
    })
    if (isi) await ctx.drive.updateFileContent({ fileId, mimeType: file.contentType, body: Readable.from([isi]) })
  } catch (error) {
    if (!isDriveNotFound(error)) throw error
    await ctx.db.update(driveArsipFile).set(CATATAN_FILE_HILANG).where(eq(driveArsipFile.id, row.id))
    return
  }
  await ctx.db
    .update(driveArsipFile)
    .set({ namaFile: file.namaFile, selaras: true, ...(isi ? sidikIsi(isi) : {}) })
    .where(eq(driveArsipFile.id, row.id))
}

const sidikIsi = (isi: Buffer) => ({ ukuran: isi.length, md5: createHash('md5').update(isi).digest('hex') })

async function unggahFile(ctx: Konteks, lama: DriveArsipFile | undefined, file: FileSeharusnya, folder: DriveFolder): Promise<void> {
  const { db, drive } = ctx
  const row = lama ?? (await db
    .insert(driveArsipFile)
    .values({
      arsipDokumenId: ctx.arsip.id, sumberKunci: file.sumberKunci, namaFile: file.namaFile, contentType: file.contentType,
    })
    .returning())[0]

  const isi = await bacaLampiran(file.logicalPath)
  if (!isi) {
    ctx.tidakTersedia.add(row.id)
    await db
      .update(driveArsipFile)
      .set({ status: 'TIDAK_TERSEDIA', namaFile: file.namaFile })
      .where(eq(driveArsipFile.id, row.id))
    return
  }

  const tertinggal = await cariFileTertinggal(ctx, row, folder)
  let driveFileId = tertinggal
  if (tertinggal) {
    await drive.updateItem({ fileId: tertinggal, name: file.namaFile })
  } else {
    await db.update(driveArsipFile).set({ dicobaPada: ctx.now() }).where(eq(driveArsipFile.id, row.id))
    try {
      driveFileId = (await drive.uploadFile({
        parentId: folder.driveId!,
        name: file.namaFile,
        mimeType: file.contentType,
        body: Readable.from([isi]),
        appProperties: { dmsId: row.id },
      })).id
    } catch (error) {
      if (!isDriveNotFound(error) || ctx.folderDiperiksa) throw error
      // Foldernya di Sampah atau hilang: langkah berikutnya memulihkan atau membuatnya ulang.
      ctx.folderDiperiksa = true
      await db.update(driveFolder).set({ selaras: false }).where(eq(driveFolder.id, folder.id))
      return
    }
  }
  await db
    .update(driveArsipFile)
    .set({
      status: 'TERUNGGAH',
      driveFileId,
      namaFile: file.namaFile,
      contentType: file.contentType,
      ...sidikIsi(isi),
      selaras: true,
      dicobaPada: null,
      diunggahPada: ctx.now(),
    })
    .where(eq(driveArsipFile.id, row.id))
}

/** Folder dokumen hilang permanen, jadi isinya juga: semuanya dibuat ulang dengan link baru. */
async function kosongkanCatatanFolder(ctx: Konteks, folder: DriveFolder): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    await tx
      .update(driveFolder)
      .set(catatanFolderHilang(ctx.now()))
      .where(eq(driveFolder.id, folder.id))
    await tx
      .update(driveArsipFile)
      .set(CATATAN_FILE_HILANG)
      .where(eq(driveArsipFile.arsipDokumenId, ctx.arsip.id))
  })
}

async function rencanaHapus(ctx: Konteks, alasan: AlasanTidakAda): Promise<Rencana> {
  const { db, drive, arsip } = ctx
  const [item] = await db
    .select({ id: laporanTautanItem.id, shortcutDriveId: laporanTautanItem.shortcutDriveId })
    .from(laporanTautanItem)
    .where(and(eq(laporanTautanItem.arsipDokumenId, arsip.id), ne(laporanTautanItem.status, 'DILEWATI')))
    .limit(1)
  if (item) {
    return {
      langkah: async () => {
        if (item.shortcutDriveId) await hapusDiDrive(drive, item.shortcutDriveId)
        await db
          .update(laporanTautanItem)
          .set({ status: 'DILEWATI', alasan, shortcutDriveId: null })
          .where(eq(laporanTautanItem.id, item.id))
      },
    }
  }

  const folder = await cariFolder(db, ctx.akun.id, kunciFolderDokumen(arsip.sumber, arsip.sumberId))
  if (folder) return { langkah: () => hapusFolderDokumen(ctx, folder, alasan) }
  await db.delete(driveArsipFile).where(eq(driveArsipFile.arsipDokumenId, arsip.id))
  return { status: 'DIHAPUS', alasan }
}

async function hapusFolderDokumen(ctx: Konteks, folder: DriveFolder, alasan: AlasanTidakAda): Promise<void> {
  const { db, arsip } = ctx
  const driveId = folder.driveId ?? await cariFolderTertinggal(ctx, folder)
  if (driveId) await hapusDiDrive(ctx.drive, driveId)

  await db.transaction(async (tx) => {
    const files = await tx
      .delete(driveArsipFile)
      .where(eq(driveArsipFile.arsipDokumenId, arsip.id))
      .returning({ id: driveArsipFile.id })
    await tx.delete(driveFolder).where(eq(driveFolder.id, folder.id))
    if (!driveId) return
    // Tanpa nama dokumen atau link: jejaknya cukup ID dokumen dan alasannya.
    await tx.insert(auditLog).values({
      entityType: 'DOKUMEN',
      entityId: arsip.sumberId,
      aksi: 'DRIVE_ARSIP_DIHAPUS',
      actorUserId: null,
      metadataSnapshot: { sumber: arsip.sumber, alasan, email_akun: ctx.akun.email, jumlah_file: files.length },
      createdAt: ctx.now(),
    })
  })
  ctx.arsip = { ...arsip, folderId: null }
}
