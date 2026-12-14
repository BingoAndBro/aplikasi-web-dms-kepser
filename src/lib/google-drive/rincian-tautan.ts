// Server-only module. Do not import from client components.
//
// Rincian satu tautan Google Drive untuk pengelolanya: link folder, link per dokumen, dan email luar.
// Field disalin satu per satu; token, ID akun, dan ID shortcut tidak pernah ikut.
import { and, asc, count, eq, isNull, sql } from 'drizzle-orm'
import { driveArsipDokumen } from '#/db/schema/app/drive-arsip-dokumen'
import { driveFolder } from '#/db/schema/app/drive-folder'
import { driveIzin } from '#/db/schema/app/drive-izin'
import { googleDriveAkun } from '#/db/schema/app/google-drive-akun'
import { laporanTautan } from '#/db/schema/app/laporan-tautan'
import { laporanTautanEmail } from '#/db/schema/app/laporan-tautan-email'
import { laporanTautanItem } from '#/db/schema/app/laporan-tautan-item'
import { namaFolderArsip } from '#/lib/google-drive/keadaan-arsip'
import { kunciFolderTautan } from '#/lib/google-drive/kunci-folder'
import type { DriveExecutor } from '#/lib/google-drive/sambungan'
import { ALASAN_DILEWATI_LABEL, type AlasanDilewati, type TautanDriveRincianResponse } from '#/lib/google-drive/shared'
import { bolehKelolaTautan, type PengelolaTautan } from '#/lib/laporan/hak-tautan'

export const DOKUMEN_PER_HALAMAN = 100

const keIso = (nilai: Date | null | undefined) => nilai?.toISOString() ?? null
const keAlasan = (nilai: string | null): AlasanDilewati | null =>
  nilai !== null && Object.hasOwn(ALASAN_DILEWATI_LABEL, nilai) ? nilai as AlasanDilewati : null

/** null bila tautannya tidak ada, sudah dicabut, bukan DRIVE, atau bukan kelolaan pemintanya. */
export async function muatRincianTautan({ tautanId, oleh, halaman, executor }: {
  tautanId: string
  oleh: PengelolaTautan
  halaman: number
  executor?: DriveExecutor
}): Promise<TautanDriveRincianResponse | null> {
  const db = executor ?? (await import('#/db/client')).db
  const [tautan] = await db
    .select({
      sumber: laporanTautan.sumber,
      createdBy: laporanTautan.createdBy,
      judul: laporanTautan.judul,
      status: laporanTautan.driveStatus,
      url: laporanTautan.driveFolderUrl,
      akunStatus: googleDriveAkun.status,
      perluHubungUlangSejak: googleDriveAkun.perluHubungUlangSejak,
      folderId: driveFolder.id,
      dibuatUlangPada: driveFolder.dibuatUlangPada,
      galat: sql<string | null>`(
        SELECT j.galat_pesan FROM app.drive_job j
         WHERE j.target_id = ${laporanTautan.id} AND j.jenis = 'SINKRON_TAUTAN' AND j.status = 'GAGAL'
         ORDER BY j.selesai_pada DESC NULLS LAST, j.dibuat_pada DESC LIMIT 1
      )`,
    })
    .from(laporanTautan)
    .innerJoin(googleDriveAkun, eq(googleDriveAkun.id, laporanTautan.driveAkunId))
    .leftJoin(driveFolder, and(eq(driveFolder.akunId, laporanTautan.driveAkunId), eq(driveFolder.kunci, kunciFolderTautan(tautanId))))
    .where(and(eq(laporanTautan.id, tautanId), eq(laporanTautan.akses, 'DRIVE'), isNull(laporanTautan.revokedAt)))
  if (!tautan?.status || !bolehKelolaTautan(oleh, tautan)) return null

  const [jumlah] = await db
    .select({
      semua: count(),
      siap: sql<number>`count(*) FILTER (WHERE ${laporanTautanItem.status} = 'SIAP')::int`,
      dilewati: sql<number>`count(*) FILTER (WHERE ${laporanTautanItem.status} = 'DILEWATI')::int`,
    })
    .from(laporanTautanItem)
    .where(eq(laporanTautanItem.tautanId, tautanId))
  const jumlahHalaman = Math.max(1, Math.ceil(jumlah.semua / DOKUMEN_PER_HALAMAN))
  const halamanAda = Math.min(Math.max(1, halaman), jumlahHalaman)

  const items = await db
    .select({
      id: laporanTautanItem.id,
      status: laporanTautanItem.status,
      alasan: laporanTautanItem.alasan,
      sumber: driveArsipDokumen.sumber,
      sumberId: driveArsipDokumen.sumberId,
      arsipStatus: driveArsipDokumen.status,
      url: driveFolder.url,
      dibuatUlangPada: driveFolder.dibuatUlangPada,
    })
    .from(laporanTautanItem)
    .innerJoin(driveArsipDokumen, eq(driveArsipDokumen.id, laporanTautanItem.arsipDokumenId))
    .leftJoin(driveFolder, eq(driveFolder.id, driveArsipDokumen.folderId))
    .where(eq(laporanTautanItem.tautanId, tautanId))
    .orderBy(asc(laporanTautanItem.urutan))
    .limit(DOKUMEN_PER_HALAMAN)
    .offset((halamanAda - 1) * DOKUMEN_PER_HALAMAN)
  const nama = new Map<string, string>()
  for (const sumber of ['DOKUMEN', 'MANUAL_ARSIP'] as const) {
    const ids = items.filter(item => item.sumber === sumber).map(item => item.sumberId)
    for (const [id, isi] of await namaFolderArsip(db, sumber, ids)) nama.set(id, isi)
  }

  const emails = await db
    .select({ id: laporanTautanEmail.id, email: laporanTautanEmail.email, izin: driveIzin.status })
    .from(laporanTautanEmail)
    .leftJoin(driveIzin, and(
      eq(driveIzin.email, laporanTautanEmail.email),
      tautan.folderId ? eq(driveIzin.folderId, tautan.folderId) : sql`false`,
    ))
    .where(and(eq(laporanTautanEmail.tautanId, tautanId), isNull(laporanTautanEmail.dicabutPada)))
    .orderBy(asc(laporanTautanEmail.ditambahkanPada), asc(laporanTautanEmail.email))

  const siap = tautan.status === 'SIAP'
  return {
    id: tautanId,
    judul: tautan.judul,
    drive_status: tautan.status,
    drive_url: siap ? tautan.url : null,
    drive_galat: tautan.status === 'GAGAL' ? tautan.galat : null,
    drive_tertunda_akun: !siap && tautan.status !== 'GAGAL' && tautan.perluHubungUlangSejak !== null,
    link_berubah_sejak: keIso(tautan.dibuatUlangPada),
    jumlah_dokumen: jumlah.semua,
    jumlah_siap: jumlah.siap,
    jumlah_dilewati: jumlah.dilewati,
    bisa_tambah_email: tautan.akunStatus === 'AKTIF',
    email_luar: emails.map(({ id, email, izin }) => ({ id, email, status: izin ?? 'MENUNGGU' })),
    halaman: halamanAda,
    jumlah_halaman: jumlahHalaman,
    dokumen: items.map((item) => {
      const itemSiap = item.status === 'SIAP'
      return {
        id: item.id,
        nama: nama.get(item.sumberId) ?? null,
        url: itemSiap ? item.url : null,
        status: item.status,
        alasan: itemSiap ? (item.arsipStatus === 'KOSONG' ? 'DIKEMBALIKAN' : null) : keAlasan(item.alasan),
        link_berubah_sejak: itemSiap ? keIso(item.dibuatUlangPada) : null,
      }
    }),
  }
}
