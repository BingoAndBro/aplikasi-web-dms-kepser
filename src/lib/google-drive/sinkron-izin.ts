// Server-only module. Do not import from client components.
//
// Handler SINKRON_IZIN: daftar Pelihat satu folder di Drive disamakan dengan yang seharusnya.
// Semua izin lain dicabut, termasuk "siapa saja yang punya link" dan Editor. Targetnya baris
// drive_folder, atau baris drive_arsip_file bila izin asingnya dipasang langsung di satu file.
// Yang mengubah izin adalah akun robot (robot.ts), dan izin robot itu sendiri tidak disentuh.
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
import { siapkanPengatur, type PengaturIzin } from '#/lib/google-drive/robot'
import type { DriveJobHandler } from '#/lib/google-drive/runner'
import { DRIVE_IRISAN_MS, bukaSambungan, type DriveExecutor, type SambunganDrive } from '#/lib/google-drive/sambungan'

export function buatHandlerSinkronIzin(sambungan: SambunganDrive = {}): DriveJobHandler {
  return async ({ job, now }) => {
    const { db, drive, akun, robot } = await bukaSambungan(job.akunId, sambungan)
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
    let asing = diDrive.filter(izin => izin.role !== 'owner' && !sah.has(izin.id) && !(robot && izin.email === robot.email))
    if (asing.length > 0 && indukDriveId) {
      // Izin warisan tidak bisa dicabut di sini; itu urusan folder induknya.
      const warisan = new Set((await bacaIzin(drive, indukDriveId))?.map(izin => izin.id))
      asing = asing.filter(izin => !warisan.has(izin.id))
    }
    // Akun lama (setelah ganti akun) tidak menerima izin baru. Email yang ditolak menunggu pemiliknya.
    const belumDiberi = akun.status !== 'AKTIF' ? [] : seharusnya.filter(({ email }) =>
      !idMilik.has(email) && catatan.find(row => row.email === email)?.status !== 'DITOLAK')

    // Satu izin atau email yang bermasalah tidak boleh menghalangi yang lain; galatnya dilaporkan di akhir.
    let galat: DriveApiError | null = null
    let pengatur: PengaturIzin | null = null
    const akar = folder?.kunci === KUNCI_FOLDER_AKAR
    // Di folder akar aktif robot selalu diperiksa, supaya masalahnya ketahuan sebelum ada pegawai yang menunggu.
    if (asing.length > 0 || belumDiberi.length > 0 || (akar && akun.status === 'AKTIF')) {
      try {
        pengatur = await siapkanPengatur({ drive, robot, driveId, akar })
      } catch (error) {
        const terklasifikasi = classifyDriveError(error)
        if (terklasifikasi.kategori !== 'PERMANEN') throw error
        console.error('[google-drive/izin] akun robot belum bisa mengatur izin', { kode: terklasifikasi.kode })
        galat = terklasifikasi
      }
    }
    const gagalDicabut = new Set<string>()
    for (const { id, type, role } of asing) {
      if (!pengatur) {
        gagalDicabut.add(id)
        continue
      }
      if (waktuHabis()) return lanjutNanti()
      try {
        await cabut(pengatur, driveId, id)
      } catch (error) {
        const terklasifikasi = classifyDriveError(error)
        if (terklasifikasi.kategori !== 'PERMANEN') throw error
        console.error('[google-drive/izin] gagal mencabut izin', { kode: terklasifikasi.kode, type, role })
        gagalDicabut.add(id)
        galat = terklasifikasi
      }
    }
    if (!folder) {
      if (galat) throw galat
      return { hasil: 'SELESAI' }
    }

    const emailSah = new Set(seharusnya.map(item => item.email))
    for (const row of catatan) {
      // Catatannya dipertahankan selama izinnya masih ada di Drive.
      if (emailSah.has(row.email) || (row.permissionId && gagalDicabut.has(row.permissionId))) continue
      await db.delete(driveIzin).where(eq(driveIzin.id, row.id))
    }
    if (akar && !folder.url) {
      const url = await drive.getWebViewLink(driveId)
      await db.update(driveFolder).set({ url }).where(and(eq(driveFolder.id, folder.id), eq(driveFolder.driveId, driveId)))
    }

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
      if (!pengatur || !belumDiberi.some(item => item.email === email)) continue
      if (waktuHabis()) return lanjutNanti()
      try {
        const { id } = await pengatur.createPermission({ fileId: driveId, email })
        await catat({ permissionId: id, status: 'AKTIF', diberikanPada: now() })
      } catch (error) {
        const terklasifikasi = classifyDriveError(error)
        if (terklasifikasi.kategori === 'EMAIL_DITOLAK') {
          console.warn('[google-drive/izin] email ditolak Google', { kode: terklasifikasi.kode })
          await catat({ permissionId: null, status: 'DITOLAK', diberikanPada: null })
        } else if (terklasifikasi.kategori === 'PERMANEN') {
          console.error('[google-drive/izin] gagal memberi izin', { kode: terklasifikasi.kode })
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

async function cabut(pengatur: PengaturIzin, fileId: string, permissionId: string): Promise<void> {
  try {
    await pengatur.deletePermission({ fileId, permissionId })
  } catch (error) {
    // Sudah dicabut: memang itu tujuannya.
    if (!isDriveNotFound(error)) throw error
  }
}
