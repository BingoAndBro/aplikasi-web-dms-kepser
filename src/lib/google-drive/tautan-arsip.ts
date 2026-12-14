// Server-only module. Do not import from client components.
//
// Membuat dan mencabut tautan Google Drive (Spec A bagian 9.2 dan 9.4). Keduanya hanya menulis
// database dan antrean, dalam satu transaksi; Drive dikerjakan SINKRON_TAUTAN, HAPUS_TAUTAN, dan
// SINKRON_IZIN. File di arsip tidak pernah disentuh dari sini.
import { and, eq, inArray, sql } from 'drizzle-orm'
import { driveArsipDokumen, type DriveArsipSumber } from '#/db/schema/app/drive-arsip-dokumen'
import { driveJob } from '#/db/schema/app/drive-job'
import { googleDriveAkun } from '#/db/schema/app/google-drive-akun'
import { laporanTautan, type LaporanTautan, type LaporanTautanSumber } from '#/db/schema/app/laporan-tautan'
import { laporanTautanItem } from '#/db/schema/app/laporan-tautan-item'
import { antrekanCabutIzinDokumen, simpanEmailLuar } from '#/lib/google-drive/email-tautan'
import { enqueueDriveJob } from '#/lib/google-drive/jobs'
import { keputusanArsip } from '#/lib/google-drive/keadaan-arsip'
import type { DriveExecutor } from '#/lib/google-drive/sambungan'
import { tandaiDokumenBerubah } from '#/lib/google-drive/tandai-perubahan'

const PRIORITAS_DIBUTUHKAN_TAUTAN = 5
const BARIS_PER_INSERT = 1000

/** Akun AKTIF dicabut atau diganti di antara pemeriksaan ketersediaan dan penyimpanan tautan. */
export class AkunDriveBergantiError extends Error {
  constructor() {
    super('Tidak ada akun Google Drive yang aktif')
    this.name = 'AkunDriveBergantiError'
  }
}

export type TautanDriveBaru = {
  token: string
  sumber: LaporanTautanSumber
  judul: string
  keterangan: string | null
  /** Untuk sumber BERKAS: daftar dokumennya kosong dan pemanggil mengisinya lewat samakanItemBerkas(). */
  berkasId?: string
  /** Sudah disaring terhadap hak pembuat. */
  dokumenIds: string[]
  manualArsipIds: string[]
  createdBy: string
  emailLuar: readonly string[]
  now: Date
}

export async function buatTautanDrive(
  { emailLuar, now, ...isi }: TautanDriveBaru,
  executor?: DriveExecutor,
): Promise<LaporanTautan> {
  const db = executor ?? (await import('#/db/client')).db
  return db.transaction(async (tx) => {
    // Dikunci supaya akun tidak diganti sebelum tautannya tersimpan.
    const [akun] = await tx
      .select({ id: googleDriveAkun.id, email: googleDriveAkun.email })
      .from(googleDriveAkun)
      .where(eq(googleDriveAkun.status, 'AKTIF'))
      .for('share')
    if (!akun) throw new AkunDriveBergantiError()

    const [tautan] = await tx
      .insert(laporanTautan)
      .values({ ...isi, akses: 'DRIVE', driveAkunId: akun.id, driveStatus: 'MENUNGGU', createdAt: now })
      .returning()
    await tambahItemTautan(tx, {
      tautanId: tautan.id, akunId: akun.id, dokumenIds: isi.dokumenIds, manualArsipIds: isi.manualArsipIds, now,
    })
    await simpanEmailLuar(tx, { tautanId: tautan.id, emails: emailLuar, userId: isi.createdBy, now, emailAkun: akun.email })
    await enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId: akun.id, targetId: tautan.id, now })
    return tautan
  })
}

/** Menambah dokumen di akhir tautan. Pemanggil memastikan dokumennya belum ada di sana. */
export async function tambahItemTautan(
  tx: DriveExecutor,
  { tautanId, akunId, dokumenIds, manualArsipIds, now }: {
    tautanId: string; akunId: string; dokumenIds: readonly string[]; manualArsipIds: readonly string[]; now: Date
  },
): Promise<void> {
  const arsipIds = [
    ...await siapkanArsip(tx, 'DOKUMEN', dokumenIds, { akunId, now }),
    ...await siapkanArsip(tx, 'MANUAL_ARSIP', manualArsipIds, { akunId, now }),
  ]
  const [{ mulai }] = await tx
    .select({ mulai: sql<number>`COALESCE(max(${laporanTautanItem.urutan}) + 1, 0)::int` })
    .from(laporanTautanItem)
    .where(eq(laporanTautanItem.tautanId, tautanId))
  for (let i = 0; i < arsipIds.length; i += BARIS_PER_INSERT) {
    await tx.insert(laporanTautanItem).values(arsipIds.slice(i, i + BARIS_PER_INSERT)
      .map((arsipDokumenId, j) => ({ tautanId, arsipDokumenId, urutan: mulai + i + j })))
  }
}

/** ID baris arsip untuk tiap dokumen, dalam urutan yang sama. Yang belum lengkap di arsip didahulukan. */
async function siapkanArsip(
  tx: DriveExecutor,
  sumber: DriveArsipSumber,
  ids: readonly string[],
  { akunId, now }: { akunId: string; now: Date },
): Promise<string[]> {
  if (ids.length === 0) return []
  const muat = async () => new Map((await tx
    .select({ sumberId: driveArsipDokumen.sumberId, id: driveArsipDokumen.id, status: driveArsipDokumen.status })
    .from(driveArsipDokumen)
    .where(and(eq(driveArsipDokumen.akunId, akunId), eq(driveArsipDokumen.sumber, sumber), inArray(driveArsipDokumen.sumberId, [...ids])))
  ).map(row => [row.sumberId, row]))

  const semula = await muat()
  const belumLengkap = ids.filter(id => semula.get(id)?.status !== 'LENGKAP')
  await tandaiDokumenBerubah(tx, {
    ...(sumber === 'DOKUMEN' ? { dokumenIds: belumLengkap } : { manualArsipIds: belumLengkap }), prioritas: PRIORITAS_DIBUTUHKAN_TAUTAN, now,
  })
  let arsip = await muat()

  // Yang memang tidak disimpan di arsip (mis. sudah dibersihkan) tetap dicatat, supaya alasannya bisa ditampilkan.
  const tanpaBaris = ids.filter(id => !arsip.has(id))
  if (tanpaBaris.length > 0) {
    const keputusan = await keputusanArsip(tx, sumber, tanpaBaris)
    await tx.insert(driveArsipDokumen).values(tanpaBaris.map((sumberId) => {
      const hasil = keputusan.get(sumberId)!
      return hasil.keadaan === 'TIDAK_ADA'
        ? { akunId, sumber, sumberId, status: 'DIHAPUS' as const, alasanHapus: hasil.alasan, diperbaruiPada: now }
        : { akunId, sumber, sumberId, status: 'KOSONG' as const, alasanHapus: null, diperbaruiPada: now }
    })).onConflictDoNothing()
    arsip = await muat()
  }
  return ids.map(id => arsip.get(id)!.id)
}

/** Langkah Drive dari pencabutan tautan, di transaksi yang mengisi `revoked_at`. */
export async function cabutTautanDrive(
  tx: DriveExecutor,
  { tautanId, akunId, now }: { tautanId: string; akunId: string; now: Date },
): Promise<void> {
  await tx.update(laporanTautan).set({ driveStatus: 'MENGHAPUS' }).where(eq(laporanTautan.id, tautanId))
  await tx
    .update(driveJob)
    .set({ status: 'DIBATALKAN', selesaiPada: now })
    .where(and(eq(driveJob.targetId, tautanId), eq(driveJob.jenis, 'SINKRON_TAUTAN'), eq(driveJob.status, 'MENUNGGU')))
  // Untuk akun yang sudah diputus job ini berakhir GAGAL, lalu muncul di daftar "Perlu dihapus manual".
  await enqueueDriveJob(tx, { jenis: 'HAPUS_TAUTAN', akunId, targetId: tautanId, now })
  const [akun] = await tx.select({ status: googleDriveAkun.status }).from(googleDriveAkun).where(eq(googleDriveAkun.id, akunId))
  if (akun.status !== 'DIPUTUS') await antrekanCabutIzinDokumen(tx, { tautanId, akunId, now })
}
