// Server-only module. Do not import from client components.
//
// Handler SINKRON_TAUTAN: folder satu tautan di `Kumpulan Tautan`, berisi satu shortcut per dokumen
// yang menunjuk folder arsipnya. Keadaan tiap dokumen dibaca ulang, jadi job yang diulang, dimajukan,
// atau terlambat selalu berakhir sama.
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { driveArsipDokumen, type DriveArsipDokumenStatus } from '#/db/schema/app/drive-arsip-dokumen'
import { KUNCI_FOLDER_AKAR, driveFolder, type DriveFolder } from '#/db/schema/app/drive-folder'
import { laporanTautan, type LaporanTautan } from '#/db/schema/app/laporan-tautan'
import { laporanTautanItem, type LaporanTautanItemStatus } from '#/db/schema/app/laporan-tautan-item'
import { auditLog } from '#/db/schema/audit/audit-log'
import { DriveApiError, isDriveNotFound } from '#/lib/google-drive/drive-errors'
import { folderDokumenKurangIzin } from '#/lib/google-drive/email-akses'
import { FolderSedangDibuat, cariFolder, pastikanFolderBersama, siapkanBaris } from '#/lib/google-drive/folder-arsip'
import { enqueueDriveJob, lanjutkanDriveJob } from '#/lib/google-drive/jobs'
import { KUNCI_FOLDER_KUMPULAN, kunciFolderTautan } from '#/lib/google-drive/kunci-folder'
import type { DriveJobHandler } from '#/lib/google-drive/runner'
import { DRIVE_IRISAN_MS, bukaSambungan, type DriveExecutor, type KonteksDrive, type SambunganDrive } from '#/lib/google-drive/sambungan'
import { buildDriveFolderName, type AlasanDilewati } from '#/lib/google-drive/shared'
import { samakanItemBerkas } from '#/lib/google-drive/tautan-berkas'
import { BATAS_NAMA } from '#/lib/susunan/nama-arsip'

export const NAMA_FOLDER_KUMPULAN = 'Kumpulan Tautan'
/** Dokumen yang belum ada di arsip ditunggu selama ini; begitu selesai, job ini dimajukan. */
export const TUNGGU_DOKUMEN_MS = 5 * 60_000
/** Dilewati untuk sementara: diperiksa lagi begitu dokumennya lengkap di arsip. */
const ALASAN_BISA_PULIH = ['GAGAL', 'TANPA_FILE', 'DIKEMBALIKAN'] as const satisfies readonly AlasanDilewati[]
const NAMA_TAUTAN_MAKS = 180

type ItemTautan = {
  id: string
  status: LaporanTautanItemStatus
  alasan: string | null
  shortcutDriveId: string | null
  targetDriveId: string | null
  arsipStatus: DriveArsipDokumenStatus
  alasanHapus: string | null
  folderDriveId: string | null
  namaFolder: string | null
  kunciPeriode: string | null
  adaFile: boolean
}

type Tindakan = { aksi: 'BERES' | 'TUNGGU' | 'BUAT' } | { aksi: 'LEWATI'; alasan: string }

/** Yang perlu dilakukan untuk satu dokumen di tautan, dari keadaan arsipnya saat ini. */
export function tindakanItem(item: ItemTautan): Tindakan {
  const lewati = (alasan: string): Tindakan =>
    item.status === 'DILEWATI' && item.alasan === alasan && !item.shortcutDriveId ? { aksi: 'BERES' } : { aksi: 'LEWATI', alasan }

  if (item.arsipStatus === 'DIHAPUS') return lewati(item.alasanHapus ?? 'DIHAPUS')
  // Dokumen yang sedang diperbaiki tetap di tautan: foldernya sama, isinya menyusul.
  if (item.status === 'SIAP' && item.shortcutDriveId && item.targetDriveId === item.folderDriveId) return { aksi: 'BERES' }
  if (item.folderDriveId && item.adaFile) return { aksi: 'BUAT' }
  switch (item.arsipStatus) {
    case 'KOSONG': return lewati('DIKEMBALIKAN')
    case 'GAGAL': return lewati('GAGAL')
    case 'LENGKAP': return lewati('TANPA_FILE')
    // Yang sudah dilewati tidak ditunggu; bila dokumennya lengkap, tautan ini dimajukan lagi.
    default: return { aksi: item.status === 'DILEWATI' ? 'BERES' : 'TUNGGU' }
  }
}

export function buatHandlerSinkronTautan(sambungan: SambunganDrive = {}): DriveJobHandler {
  return async ({ job, now }) => {
    const konteks = await bukaSambungan(job.akunId, sambungan)
    const { db } = konteks
    const [tautan] = await db.select().from(laporanTautan).where(eq(laporanTautan.id, job.targetId))
    if (!tautan || tautan.akses !== 'DRIVE' || tautan.revokedAt) return { hasil: 'DIBATALKAN' }
    // Akun lama (setelah ganti akun) tidak menerima isi baru.
    if (konteks.akun.status !== 'AKTIF') {
      throw new DriveApiError('PERMANEN', 'Akun Google Drive kantor sudah diganti — cabut lalu buat tautan baru')
    }
    await db
      .update(laporanTautan)
      .set({ driveStatus: 'MENGUNGGAH' })
      .where(and(eq(laporanTautan.id, tautan.id), isNull(laporanTautan.revokedAt), inArray(laporanTautan.driveStatus, ['MENUNGGU', 'GAGAL'])))

    // Isi berkas yang pemicunya terlewat ikut dimasukkan sekarang.
    if (tautan.berkasId) await samakanItemBerkas(db, { tautanId: tautan.id, now: now() })

    const tunda = async (ms: number) => {
      await lanjutkanDriveJob(job.id, { now: now(), ms, executor: db })
      return { hasil: 'DITUNDA' } as const
    }
    const mulai = now().getTime()
    const waktuHabis = () => now().getTime() - mulai >= DRIVE_IRISAN_MS
    try {
      const folder = await pastikanFolderTautan(konteks, tautan, now)
      let menunggu: boolean
      for (;;) {
        const items = await muatItem(db, tautan.id)
        let adaPerubahan = false
        menunggu = false
        for (const item of items) {
          const tindakan = tindakanItem(item)
          if (tindakan.aksi === 'TUNGGU') menunggu = true
          if (tindakan.aksi === 'BERES' || tindakan.aksi === 'TUNGGU') continue
          if (waktuHabis()) return await tunda(0)
          if (tindakan.aksi === 'LEWATI') await lewatiItem(konteks, item, tindakan.alasan)
          else await buatShortcut(konteks, item, folder, now)
          adaPerubahan = true
        }
        // Dibaca sekali lagi setelah perubahan: dokumennya bisa saja berubah selagi dikerjakan.
        if (!adaPerubahan) break
      }
      // Dokumen yang baru masuk bisa saja sudah lama ada di arsip, jadi izin email luarnya diantrekan di sini.
      if (tautan.berkasId) {
        for (const targetId of await folderDokumenKurangIzin(db, tautan.id)) {
          await enqueueDriveJob(db, { jenis: 'SINKRON_IZIN', akunId: konteks.akun.id, targetId, now: now() })
        }
      }
      await catatSelesai(db, tautan.id, { url: folder.url!, siap: !menunggu, now: now() })
      return menunggu ? await tunda(TUNGGU_DOKUMEN_MS) : { hasil: 'SELESAI' }
    } catch (error) {
      if (!(error instanceof FolderSedangDibuat)) throw error
      return tunda(error.tungguMs)
    }
  }
}

/** Satu dokumen selesai disamakan: tautan yang menunggunya, atau menunjuk folder lamanya, dikerjakan sekarang. */
export async function majukanTautan(db: DriveExecutor, { arsipDokumenId, now }: { arsipDokumenId: string; now: Date }): Promise<void> {
  const bisaPulih = sql.join(ALASAN_BISA_PULIH.map(alasan => sql`${alasan}`), sql`, `)
  const { rows } = await db.execute<{ id: string; akun_id: string }>(sql`
    SELECT t.id, t.drive_akun_id AS akun_id
      FROM app.laporan_tautan_item i
      JOIN app.laporan_tautan t ON t.id = i.tautan_id
      JOIN app.google_drive_akun k ON k.id = t.drive_akun_id AND k.status = 'AKTIF'
      JOIN app.drive_arsip_dokumen a ON a.id = i.arsip_dokumen_id
      LEFT JOIN app.drive_folder f ON f.id = a.folder_id
     WHERE i.arsip_dokumen_id = ${arsipDokumenId}
       AND t.revoked_at IS NULL AND t.drive_status IN ('MENUNGGU', 'MENGUNGGAH', 'SIAP')
       AND (i.status = 'MENUNGGU'
         OR (i.status = 'DILEWATI' AND a.status = 'LENGKAP' AND i.alasan IN (${bisaPulih}))
         OR (i.status = 'SIAP' AND i.target_drive_id IS DISTINCT FROM f.drive_id))
     ORDER BY t.id
  `)
  for (const { id, akun_id: akunId } of rows) {
    await enqueueDriveJob(db, { jenis: 'SINKRON_TAUTAN', akunId, targetId: id, now })
  }
}

async function pastikanFolderTautan(ctx: KonteksDrive, tautan: LaporanTautan, now: () => Date): Promise<DriveFolder> {
  const { db, drive, akun } = ctx
  const akar = await cariFolder(db, akun.id, KUNCI_FOLDER_AKAR)
  if (!akar) throw new DriveApiError('TIDAK_DITEMUKAN')
  const kumpulan = await siapkanBaris(db, {
    akunId: akun.id, kunci: KUNCI_FOLDER_KUMPULAN, indukId: akar.id, nama: NAMA_FOLDER_KUMPULAN, maks: NAMA_TAUTAN_MAKS,
  })
  const baris = await siapkanBaris(db, {
    akunId: akun.id, kunci: kunciFolderTautan(tautan.id), indukId: kumpulan.id,
    nama: buildDriveFolderName(tautan.judul, tautan.createdAt, tautan.sumber), maks: NAMA_TAUTAN_MAKS,
  })
  const folder = await pastikanFolderBersama(ctx, baris, now)
  if (folder.url) return folder
  const url = await drive.getWebViewLink(folder.driveId!)
  await db.update(driveFolder).set({ url }).where(eq(driveFolder.id, folder.id))
  return { ...folder, url }
}

/** Subfolder `<fungsi>/<kegiatan>`, dengan nama yang sama seperti di arsip. */
async function pastikanSubfolder(ctx: KonteksDrive, tautanFolder: DriveFolder, kunciPeriode: string, now: () => Date): Promise<DriveFolder> {
  const { db, akun } = ctx
  const [, fungsiId, kegiatanId] = kunciPeriode.split(':')
  const fungsi = await cariFolder(db, akun.id, `FUNGSI:${fungsiId}`)
  const kegiatan = await cariFolder(db, akun.id, `KEGIATAN:${fungsiId}:${kegiatanId}`)
  if (!fungsi || !kegiatan) throw new DriveApiError('TIDAK_DITEMUKAN')
  const pertama = await siapkanBaris(db, {
    akunId: akun.id, kunci: `${tautanFolder.kunci}:${fungsiId}`, indukId: tautanFolder.id, nama: fungsi.nama, maks: BATAS_NAMA.fungsi,
  })
  const kedua = await siapkanBaris(db, {
    akunId: akun.id, kunci: `${tautanFolder.kunci}:${fungsiId}:${kegiatanId}`, indukId: pertama.id, nama: kegiatan.nama, maks: BATAS_NAMA.kegiatan,
  })
  return pastikanFolderBersama(ctx, kedua, now)
}

async function muatItem(db: DriveExecutor, tautanId: string): Promise<ItemTautan[]> {
  const periode = alias(driveFolder, 'periode')
  return db
    .select({
      id: laporanTautanItem.id,
      status: laporanTautanItem.status,
      alasan: laporanTautanItem.alasan,
      shortcutDriveId: laporanTautanItem.shortcutDriveId,
      targetDriveId: laporanTautanItem.targetDriveId,
      arsipStatus: driveArsipDokumen.status,
      alasanHapus: driveArsipDokumen.alasanHapus,
      folderDriveId: driveFolder.driveId,
      namaFolder: driveFolder.nama,
      kunciPeriode: periode.kunci,
      adaFile: sql<boolean>`EXISTS (
        SELECT 1 FROM app.drive_arsip_file f WHERE f.arsip_dokumen_id = ${driveArsipDokumen.id} AND f.status = 'TERUNGGAH'
      )`,
    })
    .from(laporanTautanItem)
    .innerJoin(driveArsipDokumen, eq(driveArsipDokumen.id, laporanTautanItem.arsipDokumenId))
    .leftJoin(driveFolder, eq(driveFolder.id, driveArsipDokumen.folderId))
    .leftJoin(periode, eq(periode.id, driveFolder.indukId))
    .where(eq(laporanTautanItem.tautanId, tautanId))
    .orderBy(asc(laporanTautanItem.urutan))
}

async function hapusDiDrive({ drive }: KonteksDrive, fileId: string): Promise<void> {
  try {
    await drive.deleteFile(fileId)
  } catch (error) {
    if (!isDriveNotFound(error)) throw error
  }
}

async function lewatiItem(ctx: KonteksDrive, item: ItemTautan, alasan: string): Promise<void> {
  if (item.shortcutDriveId) await hapusDiDrive(ctx, item.shortcutDriveId)
  await ctx.db
    .update(laporanTautanItem)
    .set({ status: 'DILEWATI', alasan, shortcutDriveId: null, targetDriveId: null })
    .where(eq(laporanTautanItem.id, item.id))
}

/**
 * `target_drive_id` ditulis SEBELUM shortcut dibuat. Bila responsnya hilang, percobaan berikutnya
 * melihat target tanpa shortcut, lalu mencarinya dulu di Drive.
 */
async function buatShortcut(ctx: KonteksDrive, item: ItemTautan, tautanFolder: DriveFolder, now: () => Date): Promise<void> {
  const { db, drive } = ctx
  const targetId = item.folderDriveId!
  const induk = await pastikanSubfolder(ctx, tautanFolder, item.kunciPeriode!, now)
  const parentId = induk.driveId!

  let tertinggal: string | null = null
  if (item.shortcutDriveId) await hapusDiDrive(ctx, item.shortcutDriveId)
  else if (item.targetDriveId) tertinggal = await drive.findChildByAppProperty({ parentId, key: 'dmsId', value: item.id })
  if (tertinggal && item.targetDriveId !== targetId) {
    await hapusDiDrive(ctx, tertinggal)
    tertinggal = null
  }
  if (!tertinggal) {
    await db
      .update(laporanTautanItem)
      .set({ shortcutDriveId: null, targetDriveId: targetId, folderId: induk.id })
      .where(eq(laporanTautanItem.id, item.id))
  }
  const shortcutDriveId = tertinggal
    ?? (await drive.createShortcut({ name: item.namaFolder!, parentId, targetId, appProperties: { dmsId: item.id } })).id

  const tersimpan = await db
    .update(laporanTautanItem)
    .set({ status: 'SIAP', alasan: null, shortcutDriveId, targetDriveId: targetId, folderId: induk.id })
    // Dokumennya bisa dihapus proses lain selagi shortcut dibuat.
    .where(and(eq(laporanTautanItem.id, item.id), eq(laporanTautanItem.status, item.status)))
    .returning({ id: laporanTautanItem.id })
  if (tersimpan.length === 0) await hapusDiDrive(ctx, shortcutDriveId)
}

async function catatSelesai(db: DriveExecutor, tautanId: string, { url, siap, now }: { url: string; siap: boolean; now: Date }): Promise<void> {
  const aktif = and(eq(laporanTautan.id, tautanId), isNull(laporanTautan.revokedAt))
  await db.update(laporanTautan).set({ driveFolderUrl: url }).where(aktif)
  if (!siap) return
  await db.transaction(async (tx) => {
    const [baruSiap] = await tx
      .update(laporanTautan)
      .set({ driveStatus: 'SIAP' })
      .where(and(aktif, eq(laporanTautan.driveStatus, 'MENGUNGGAH')))
      .returning({ id: laporanTautan.id })
    if (!baruSiap) return
    const items = await tx.select({ status: laporanTautanItem.status }).from(laporanTautanItem).where(eq(laporanTautanItem.tautanId, tautanId))
    await tx.insert(auditLog).values({
      entityType: 'LAPORAN_TAUTAN', entityId: tautanId, aksi: 'DRIVE_TAUTAN_SIAP', actorUserId: null,
      metadataSnapshot: { jumlah_dokumen: items.length, dilewati: items.filter(item => item.status === 'DILEWATI').length },
      createdAt: now,
    })
  })
}
