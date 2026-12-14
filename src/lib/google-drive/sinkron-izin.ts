// Server-only module. Do not import from client components.
//
// Handler SINKRON_IZIN: daftar Pelihat satu folder di Drive disamakan dengan yang seharusnya.
// Semua izin lain dicabut, termasuk "siapa saja yang punya link" dan Editor. Targetnya baris
// drive_folder, atau baris drive_arsip_file bila izin asingnya dipasang langsung di satu file.
// Bila keadaan pegawai berubah saat job ini berjalan, perubahan itu membuat job baru.
import { and, eq } from 'drizzle-orm'
import { driveArsipDokumen } from '#/db/schema/app/drive-arsip-dokumen'
import { driveArsipFile } from '#/db/schema/app/drive-arsip-file'
import { KUNCI_FOLDER_AKAR, driveFolder, type DriveFolder } from '#/db/schema/app/drive-folder'
import { driveIzin, type DriveIzin } from '#/db/schema/app/drive-izin'
import type { DriveClient, DrivePermission } from '#/lib/google-drive/drive-client'
import { classifyDriveError, isDriveNotFound, type DriveApiError } from '#/lib/google-drive/drive-errors'
import { emailSeharusnya, folderDokumenKurangIzin } from '#/lib/google-drive/email-akses'
import { muatFolder } from '#/lib/google-drive/folder-arsip'
import { enqueueDriveJob, lanjutkanDriveJob } from '#/lib/google-drive/jobs'
import { tautanDariKunci } from '#/lib/google-drive/kunci-folder'
import type { DriveJobHandler } from '#/lib/google-drive/runner'
import { DRIVE_IRISAN_MS, bukaSambungan, type DriveExecutor, type SambunganDrive } from '#/lib/google-drive/sambungan'

export function buatHandlerSinkronIzin(sambungan: SambunganDrive = {}): DriveJobHandler {
  return async ({ job, now }) => {
    const { db, drive, akun } = await bukaSambungan(job.akunId, sambungan)
    const target = await muatTarget(db, job.targetId)
    // Folder yang belum ada di Drive tidak punya izin untuk disamakan.
    if (!target?.driveId) return { hasil: 'DIBATALKAN' }
    const { folder, driveId, indukDriveId } = target

    const mulai = now().getTime()
    const waktuHabis = () => now().getTime() - mulai >= DRIVE_IRISAN_MS
    const lanjutNanti = async () => {
      await lanjutkanDriveJob(job.id, { now: now(), executor: db })
      return { hasil: 'DITUNDA' } as const
    }

    const seharusnya = await emailSeharusnya(db, { folder, emailAkun: akun.email })
    const catatan = folder ? await db.select().from(driveIzin).where(eq(driveIzin.folderId, folder.id)) : []
    const diDrive = await bacaIzin(drive, driveId)
    // Hilang dari Drive: ditangani pemeriksaan harian dan rem pengamannya, lalu izinnya diantrekan lagi.
    if (!diDrive) return { hasil: 'DIBATALKAN' }

    // Dicocokkan lewat ID yang tercatat dulu: Google bisa menulis alamat yang sama dengan bentuk lain.
    const pelihat = diDrive.filter(izin => izin.type === 'user' && izin.role === 'reader')
    const idMilik = new Map<string, string>()
    for (const { email } of seharusnya) {
      const tercatat = catatan.find(row => row.email === email)?.permissionId
      const izin = pelihat.find(item => item.id === tercatat) ?? pelihat.find(item => item.email === email)
      if (izin) idMilik.set(email, izin.id)
    }

    const sah = new Set(idMilik.values())
    let asing = diDrive.filter(izin => izin.role !== 'owner' && !sah.has(izin.id))
    if (asing.length > 0 && indukDriveId) {
      // Izin warisan tidak bisa dicabut di sini; itu urusan folder induknya.
      const warisan = new Set((await bacaIzin(drive, indukDriveId))?.map(izin => izin.id))
      asing = asing.filter(izin => !warisan.has(izin.id))
    }
    for (const { id } of asing) {
      if (waktuHabis()) return lanjutNanti()
      await cabut(drive, driveId, id)
    }
    if (!folder) return { hasil: 'SELESAI' }

    const emailSah = new Set(seharusnya.map(item => item.email))
    for (const row of catatan) {
      if (!emailSah.has(row.email)) await db.delete(driveIzin).where(eq(driveIzin.id, row.id))
    }
    if (folder.kunci === KUNCI_FOLDER_AKAR && !folder.url) {
      const url = await drive.getWebViewLink(driveId)
      await db.update(driveFolder).set({ url }).where(and(eq(driveFolder.id, folder.id), eq(driveFolder.driveId, driveId)))
    }

    let galat: DriveApiError | null = null
    for (const { email, userId } of seharusnya) {
      const row = catatan.find(item => item.email === email)
      const catat = (nilai: Pick<DriveIzin, 'permissionId' | 'status' | 'diberikanPada'>) => db
        .insert(driveIzin)
        .values({ folderId: folder.id, email, userId, ...nilai })
        .onConflictDoUpdate({ target: [driveIzin.folderId, driveIzin.email], set: { userId, ...nilai } })

      const ada = idMilik.get(email)
      if (ada) {
        if (row?.status !== 'AKTIF' || row.permissionId !== ada || row.userId !== userId) {
          await catat({ permissionId: ada, status: 'AKTIF', diberikanPada: row?.diberikanPada ?? now() })
        }
        continue
      }
      // Akun lama (setelah ganti akun) tidak menerima izin baru. Email yang ditolak menunggu pemiliknya.
      if (akun.status !== 'AKTIF' || row?.status === 'DITOLAK') continue
      if (waktuHabis()) return lanjutNanti()
      try {
        const { id } = await drive.createPermission({ fileId: driveId, email })
        await catat({ permissionId: id, status: 'AKTIF', diberikanPada: now() })
      } catch (error) {
        const terklasifikasi = classifyDriveError(error)
        if (terklasifikasi.kategori === 'EMAIL_DITOLAK') {
          await catat({ permissionId: null, status: 'DITOLAK', diberikanPada: null })
        } else if (terklasifikasi.kategori === 'PERMANEN') {
          // Satu email yang bermasalah tidak boleh menghalangi pegawai lain; galatnya dilaporkan di akhir.
          galat = terklasifikasi
        } else {
          throw error
        }
      }
    }
    // Email luar dicoba di folder tautannya dulu; folder dokumennya menyusul hanya untuk yang diterima Google.
    const tautanId = tautanDariKunci(folder.kunci)
    if (tautanId && akun.status === 'AKTIF') {
      for (const targetId of await folderDokumenKurangIzin(db, tautanId)) {
        await enqueueDriveJob(db, { jenis: 'SINKRON_IZIN', akunId: akun.id, targetId, now: now() })
      }
    }
    if (galat) throw galat
    return { hasil: 'SELESAI' }
  }
}

type Target = { folder: DriveFolder | null; driveId: string | null; indukDriveId: string | null }

async function muatTarget(db: DriveExecutor, id: string): Promise<Target | null> {
  const folder = await muatFolder(db, id)
  if (folder) {
    return { folder, driveId: folder.driveId, indukDriveId: (await muatFolder(db, folder.indukId))?.driveId ?? null }
  }
  const [file] = await db
    .select({ driveId: driveArsipFile.driveFileId, indukDriveId: driveFolder.driveId })
    .from(driveArsipFile)
    .innerJoin(driveArsipDokumen, eq(driveArsipDokumen.id, driveArsipFile.arsipDokumenId))
    .leftJoin(driveFolder, eq(driveFolder.id, driveArsipDokumen.folderId))
    .where(eq(driveArsipFile.id, id))
  return file ? { folder: null, ...file } : null
}

async function bacaIzin(drive: DriveClient, fileId: string): Promise<DrivePermission[] | null> {
  try {
    return await drive.listPermissions(fileId)
  } catch (error) {
    if (!isDriveNotFound(error)) throw error
    return null
  }
}

async function cabut(drive: DriveClient, fileId: string, permissionId: string): Promise<void> {
  try {
    await drive.deletePermission({ fileId, permissionId })
  } catch (error) {
    // Sudah dicabut: memang itu tujuannya.
    if (!isDriveNotFound(error)) throw error
  }
}
