// Server-only module. Do not import from client components.
//
// Kartu arsip di ADMIN -> Pengaturan -> Google Drive: ringkasan dan tiga aksinya. ADMIN tidak
// boleh membaca dokumen, jadi yang keluar dari modul ini hanya angka, waktu, dan email akun.
import { and, eq, exists, isNotNull, or, sql } from 'drizzle-orm'
import { driveArsipDokumen, type DriveArsipSumber } from '#/db/schema/app/drive-arsip-dokumen'
import { driveArsipFile } from '#/db/schema/app/drive-arsip-file'
import { driveFolder } from '#/db/schema/app/drive-folder'
import { googleDriveAkun } from '#/db/schema/app/google-drive-akun'
import { enqueueDriveJob } from '#/lib/google-drive/jobs'
import { keputusanArsip } from '#/lib/google-drive/keadaan-arsip'
import { galatIzinTetap } from '#/lib/google-drive/email-akses'
import { bacaKunciRobot, type HasilKunciRobot } from '#/lib/google-drive/robot'
import { KUNCI_PERSETUJUAN } from '#/lib/google-drive/periksa-arsip'
import type { DriveExecutor } from '#/lib/google-drive/sambungan'
import { ROBOT_PESAN, type DokumenPerluHapus, type DriveGalatKategori, type MasalahRobot, type RingkasanArsip } from '#/lib/google-drive/shared'
import { tandaiDokumenBerubah } from '#/lib/google-drive/tandai-perubahan'

type Aksi = { akunId: string; now: Date; executor?: DriveExecutor }

const ambilDb = async (executor?: DriveExecutor): Promise<DriveExecutor> => executor ?? (await import('#/db/client')).db

/** "Periksa sekarang": jadwal yang sudah ada dimajukan, bukan ditambah. */
export async function mintaPemeriksaan({ akunId, now, executor }: Aksi): Promise<void> {
  await enqueueDriveJob(await ambilDb(executor), { jenis: 'PERIKSA_ARSIP', akunId, targetId: akunId, now })
}

/** "Buat ulang": hanya saat rem pengaman aktif, untuk jumlah hilang yang tampil di layar. */
export async function setujuiBuatUlang({ akunId, now, executor }: Aksi): Promise<boolean> {
  const db = await ambilDb(executor)
  return db.transaction(async (tx) => {
    const disetujui = await tx
      .update(googleDriveAkun)
      .set({
        pemeriksaanRingkasan: sql`${googleDriveAkun.pemeriksaanRingkasan}
          || jsonb_build_object(${KUNCI_PERSETUJUAN}::text, ${googleDriveAkun.pemeriksaanRingkasan} -> 'hilang')`,
      })
      .where(and(eq(googleDriveAkun.id, akunId), isNotNull(googleDriveAkun.perluTinjauanSejak)))
      .returning({ id: googleDriveAkun.id })
    if (disetujui.length === 0) return false
    await mintaPemeriksaan({ akunId, now, executor: tx })
    return true
  })
}

/**
 * "Coba lagi": dokumen yang GAGAL dan dokumen yang sebagian filenya dulu tidak ada di server
 * (mis. sudah dipulihkan dari cadangan). Mengembalikan jumlah dokumennya.
 */
export async function cobaLagiArsip({ akunId, now, executor }: Aksi): Promise<number> {
  const db = await ambilDb(executor)
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ sumber: driveArsipDokumen.sumber, sumberId: driveArsipDokumen.sumberId })
      .from(driveArsipDokumen)
      .where(and(
        eq(driveArsipDokumen.akunId, akunId),
        or(
          eq(driveArsipDokumen.status, 'GAGAL'),
          exists(tx.select({ id: driveArsipFile.id }).from(driveArsipFile).where(and(
            eq(driveArsipFile.arsipDokumenId, driveArsipDokumen.id), eq(driveArsipFile.status, 'TIDAK_TERSEDIA'),
          ))),
        ),
      ))
    const idDari = (sumber: DriveArsipSumber) => rows.filter(row => row.sumber === sumber).map(row => row.sumberId)
    return tandaiDokumenBerubah(tx, { dokumenIds: idDari('DOKUMEN'), manualArsipIds: idDari('MANUAL_ARSIP'), now })
  })
}

export async function muatArsipAdmin({ executor, kunciRobot = bacaKunciRobot() }: {
  executor?: DriveExecutor
  kunciRobot?: HasilKunciRobot
} = {}): Promise<{
  arsip: RingkasanArsip | null
  dokumen_perlu_hapus: DokumenPerluHapus[]
}> {
  const db = await ambilDb(executor)
  return { arsip: await muatRingkasan(db, kunciRobot), dokumen_perlu_hapus: await hitungPerluHapus(db) }
}

type RingkasanRow = {
  akar_id: string | null
  terunggah: number
  menunggu: number
  gagal: number
  file_tidak_tersedia: number
  perlu_tinjauan_sejak: Date | string | null
  terakhir_pada: Date | string | null
  ringkasan: Record<string, number> | null
  job_status: 'MENUNGGU' | 'PROSES' | null
  jadwal_berikut: Date | string | null
  sudah_jatuh_tempo: boolean | null
  galat: DriveGalatKategori | null
}

const keIso = (nilai: Date | string | null) => (nilai === null ? null : new Date(nilai).toISOString())

async function muatRingkasan(db: DriveExecutor, kunciRobot: HasilKunciRobot): Promise<RingkasanArsip | null> {
  const { rows: [row] } = await db.execute<RingkasanRow>(sql`
    SELECT d.terunggah, d.menunggu, d.gagal,
           (SELECT f.id FROM app.drive_folder f WHERE f.akun_id = a.id AND f.kunci = 'AKAR') AS akar_id,
           (SELECT count(*)::int FROM app.drive_arsip_file f
              JOIN app.drive_arsip_dokumen x ON x.id = f.arsip_dokumen_id
             WHERE x.akun_id = a.id AND f.status = 'TIDAK_TERSEDIA') AS file_tidak_tersedia,
           a.perlu_tinjauan_sejak, a.pemeriksaan_terakhir_pada AS terakhir_pada, a.pemeriksaan_ringkasan AS ringkasan,
           j.status AS job_status, j.jadwal_berikut, (j.percobaan = 0 AND j.jadwal_berikut <= now()) AS sudah_jatuh_tempo,
           -- Percobaan yang gagal sesudah pemeriksaan terakhir yang berhasil.
           (SELECT g.galat_kategori FROM app.drive_job g
             WHERE g.akun_id = a.id AND g.jenis = 'PERIKSA_ARSIP' AND g.galat_kategori IS NOT NULL
               AND (g.status = 'MENUNGGU'
                 OR (g.status = 'GAGAL' AND g.selesai_pada > COALESCE(a.pemeriksaan_terakhir_pada, '-infinity')))
             ORDER BY g.dibuat_pada DESC LIMIT 1) AS galat
      FROM app.google_drive_akun a
      CROSS JOIN LATERAL (
        SELECT count(*) FILTER (WHERE x.status = 'LENGKAP')::int AS terunggah,
               count(*) FILTER (WHERE x.status = 'MENUNGGU')::int AS menunggu,
               count(*) FILTER (WHERE x.status = 'GAGAL')::int AS gagal
          FROM app.drive_arsip_dokumen x WHERE x.akun_id = a.id
      ) d
      LEFT JOIN LATERAL (
        SELECT * FROM app.drive_job p
         WHERE p.akun_id = a.id AND p.jenis = 'PERIKSA_ARSIP' AND p.status IN ('MENUNGGU', 'PROSES')
         ORDER BY p.status = 'PROSES' DESC LIMIT 1
      ) j ON true
     WHERE a.status = 'AKTIF'
  `)
  if (!row) return null
  const angka = (kunci: string) => Number(row.ringkasan?.[kunci] ?? 0)
  const berjalan = row.job_status === 'PROSES' || row.sudah_jatuh_tempo === true
  return {
    terunggah: row.terunggah,
    menunggu: row.menunggu,
    gagal: row.gagal,
    file_tidak_tersedia: row.file_tidak_tersedia,
    perlu_tinjauan_sejak: keIso(row.perlu_tinjauan_sejak),
    robot: await muatRobot(db, kunciRobot, row.akar_id),
    pemeriksaan: {
      berjalan,
      terakhir_pada: keIso(row.terakhir_pada),
      berikutnya_pada: berjalan ? null : keIso(row.jadwal_berikut),
      galat: berjalan ? null : row.galat,
      hasil: row.ringkasan && {
        item_diperiksa: angka('item_diperiksa'),
        dokumen_diantrekan: angka('dokumen_diantrekan'),
        diperbaiki: angka('diperbaiki'),
        hilang: angka('hilang'),
      },
    },
  }
}

async function muatRobot(db: DriveExecutor, kunciRobot: HasilKunciRobot, akarId: string | null): Promise<RingkasanArsip['robot']> {
  if (!kunciRobot.ok) return { email: null, masalah: kunciRobot.masalah }
  const pesan = akarId && await galatIzinTetap(db, akarId)
  // BELUM_DIPASANG dari sebelum kuncinya dipasang sudah tidak berlaku; pemeriksaan berikutnya yang membuktikan.
  const masalah = (['KUNCI_DITOLAK', 'BELUM_DIBAGIKAN'] as const satisfies MasalahRobot[]).find(item => ROBOT_PESAN[item] === pesan)
  return { email: kunciRobot.kunci.email, masalah: masalah ?? null }
}

/**
 * Dokumen yang seharusnya sudah tidak ada di Drive tetapi salinannya masih tertinggal: penghapusan
 * yang gagal, atau akunnya sudah diputus.
 */
async function hitungPerluHapus(db: DriveExecutor): Promise<DokumenPerluHapus[]> {
  const rows = await db
    .select({ email: googleDriveAkun.email, sumber: driveArsipDokumen.sumber, sumberId: driveArsipDokumen.sumberId })
    .from(driveArsipDokumen)
    .innerJoin(googleDriveAkun, eq(googleDriveAkun.id, driveArsipDokumen.akunId))
    .innerJoin(driveFolder, eq(driveFolder.id, driveArsipDokumen.folderId))
    .where(and(
      isNotNull(driveFolder.driveId),
      or(eq(googleDriveAkun.status, 'DIPUTUS'), eq(driveArsipDokumen.status, 'GAGAL')),
    ))
  const jumlah = new Map<string, number>()
  for (const sumber of ['DOKUMEN', 'MANUAL_ARSIP'] as const) {
    const milik = rows.filter(row => row.sumber === sumber)
    const keputusan = await keputusanArsip(db, sumber, [...new Set(milik.map(row => row.sumberId))])
    for (const { email, sumberId } of milik) {
      if (keputusan.get(sumberId)?.keadaan === 'TIDAK_ADA') jumlah.set(email, (jumlah.get(email) ?? 0) + 1)
    }
  }
  return [...jumlah].map(([email_akun, total]) => ({ email_akun, jumlah: total }))
    .sort((a, b) => a.email_akun.localeCompare(b.email_akun))
}
