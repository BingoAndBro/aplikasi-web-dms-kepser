// Server-only module. Do not import from client components.
//
// Email di luar pegawai yang boleh membuka satu tautan Google Drive (Spec A bagian 9.3). Fungsi di
// sini hanya mengubah daftarnya dan mengantrekan SINKRON_IZIN; siapa yang akhirnya menjadi Pelihat
// ditentukan emailSeharusnya() di email-akses.ts. Email tidak pernah dicetak ke log.
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { KUNCI_FOLDER_AKAR, driveFolder } from '#/db/schema/app/drive-folder'
import { driveIzin } from '#/db/schema/app/drive-izin'
import { googleDriveAkun } from '#/db/schema/app/google-drive-akun'
import { laporanTautan } from '#/db/schema/app/laporan-tautan'
import { laporanTautanEmail } from '#/db/schema/app/laporan-tautan-email'
import { auditLog } from '#/db/schema/audit/audit-log'
import { emailSeharusnya, folderDokumenBerizinTautan } from '#/lib/google-drive/email-akses'
import { enqueueDriveJob } from '#/lib/google-drive/jobs'
import { kunciFolderTautan } from '#/lib/google-drive/kunci-folder'
import type { DriveExecutor } from '#/lib/google-drive/sambungan'
import { TAUTAN_EMAIL_LUAR_MAKS } from '#/lib/google-drive/shared'
import { PRIORITAS_BERI_IZIN, PRIORITAS_CABUT_IZIN } from '#/lib/google-drive/tandai-perubahan'
import { bolehKelolaTautan, type PengelolaTautan } from '#/lib/laporan/hak-tautan'

export type TautanEmailErrorKode =
  | 'TIDAK_DITEMUKAN' | 'AKUN_DIGANTI' | 'EMAIL_PEGAWAI' | 'EMAIL_AKUN_KANTOR' | 'EMAIL_SUDAH_ADA' | 'EMAIL_PENUH'

const PESAN: Record<TautanEmailErrorKode, (email: string) => string> = {
  TIDAK_DITEMUKAN: () => 'Tautan tidak ditemukan',
  AKUN_DIGANTI: () => 'Akun Google Drive kantor sudah diganti. Buat tautan baru untuk menambah email',
  EMAIL_PEGAWAI: email => `${email} milik pegawai yang sudah punya akses arsip, tidak perlu ditambahkan`,
  EMAIL_AKUN_KANTOR: email => `${email} adalah akun Drive kantor, tidak perlu ditambahkan`,
  EMAIL_SUDAH_ADA: email => `${email} sudah ditambahkan`,
  EMAIL_PENUH: () => `Paling banyak ${TAUTAN_EMAIL_LUAR_MAKS} email per tautan`,
}

export class TautanEmailError extends Error {
  constructor(readonly kode: TautanEmailErrorKode, email = '') {
    super(PESAN[kode](email))
    this.name = 'TautanEmailError'
  }
}

const ambilDb = async (executor?: DriveExecutor): Promise<DriveExecutor> => executor ?? (await import('#/db/client')).db

/** Simpan email luar satu tautan di transaksi pemanggil, beserta auditnya. Email sudah dinormalkan Zod. */
export async function simpanEmailLuar(
  tx: DriveExecutor,
  { tautanId, emails, userId, now, emailAkun }: {
    tautanId: string; emails: readonly string[]; userId: string; now: Date; emailAkun: string
  },
): Promise<void> {
  if (emails.length === 0) return
  const pegawai = new Set((await emailSeharusnya(tx, { folder: { kunci: KUNCI_FOLDER_AKAR }, emailAkun })).map(row => row.email))
  const tersimpan = await tx
    .select({ email: laporanTautanEmail.email })
    .from(laporanTautanEmail)
    .where(and(eq(laporanTautanEmail.tautanId, tautanId), isNull(laporanTautanEmail.dicabutPada)))
  const dipakai = new Set(tersimpan.map(row => row.email))
  for (const email of emails) {
    if (email === emailAkun) throw new TautanEmailError('EMAIL_AKUN_KANTOR', email)
    if (pegawai.has(email)) throw new TautanEmailError('EMAIL_PEGAWAI', email)
    if (dipakai.has(email)) throw new TautanEmailError('EMAIL_SUDAH_ADA', email)
    dipakai.add(email)
  }
  if (dipakai.size > TAUTAN_EMAIL_LUAR_MAKS) throw new TautanEmailError('EMAIL_PENUH')

  await tx.insert(laporanTautanEmail)
    .values(emails.map(email => ({ tautanId, email, ditambahkanOleh: userId, ditambahkanPada: now })))
  // Menambahkan lagi email yang pernah ditolak Google berarti minta dicoba ulang.
  await tx.delete(driveIzin).where(and(inArray(driveIzin.email, [...emails]), eq(driveIzin.status, 'DITOLAK'), isNull(driveIzin.userId)))
  await tx.insert(auditLog).values(emails.map(email => ({
    entityType: 'LAPORAN_TAUTAN' as const, entityId: tautanId, aksi: 'TAUTAN_EMAIL_DITAMBAHKAN' as const,
    actorUserId: userId, metadataSnapshot: { email }, createdAt: now,
  })))
}

/** Baris tautan dikunci, supaya dua perubahan email berbarengan dikerjakan bergantian. */
async function kunciTautanMilik(tx: DriveExecutor, { tautanId, oleh }: { tautanId: string; oleh: PengelolaTautan }) {
  const [tautan] = await tx
    .select({ akunId: laporanTautan.driveAkunId, sumber: laporanTautan.sumber, createdBy: laporanTautan.createdBy })
    .from(laporanTautan)
    .where(and(eq(laporanTautan.id, tautanId), eq(laporanTautan.akses, 'DRIVE'), isNull(laporanTautan.revokedAt)))
    .for('update')
  if (!tautan?.akunId || !bolehKelolaTautan(oleh, tautan)) throw new TautanEmailError('TIDAK_DITEMUKAN')
  const [akun] = await tx
    .select({ id: googleDriveAkun.id, email: googleDriveAkun.email, status: googleDriveAkun.status })
    .from(googleDriveAkun)
    .where(eq(googleDriveAkun.id, tautan.akunId))
  return akun
}

/** Folder tautan yang belum dibuat mengantrekan izinnya sendiri begitu jadi. */
async function antrekanIzinTautan(
  tx: DriveExecutor,
  { tautanId, akunId, prioritas, now }: { tautanId: string; akunId: string; prioritas: number; now: Date },
): Promise<void> {
  const [folder] = await tx
    .select({ id: driveFolder.id })
    .from(driveFolder)
    .where(and(eq(driveFolder.akunId, akunId), eq(driveFolder.kunci, kunciFolderTautan(tautanId))))
  if (folder) await enqueueDriveJob(tx, { jenis: 'SINKRON_IZIN', akunId, targetId: folder.id, prioritas, now })
}

/** Folder dokumen di tautan ini yang (mungkin) memuat email luarnya disamakan ulang. */
export async function antrekanCabutIzinDokumen(
  tx: DriveExecutor,
  { tautanId, akunId, now }: { tautanId: string; akunId: string; now: Date },
): Promise<void> {
  for (const targetId of await folderDokumenBerizinTautan(tx, tautanId)) {
    await enqueueDriveJob(tx, { jenis: 'SINKRON_IZIN', akunId, targetId, prioritas: PRIORITAS_CABUT_IZIN, now })
  }
}

export async function tambahEmailTautan(
  { tautanId, oleh, email, now }: { tautanId: string; oleh: PengelolaTautan; email: string; now: Date },
  executor?: DriveExecutor,
): Promise<void> {
  await (await ambilDb(executor)).transaction(async (tx) => {
    const akun = await kunciTautanMilik(tx, { tautanId, oleh })
    // Akun lama tidak menerima izin baru.
    if (akun.status !== 'AKTIF') throw new TautanEmailError('AKUN_DIGANTI')
    await simpanEmailLuar(tx, { tautanId, emails: [email], userId: oleh.userId, now, emailAkun: akun.email })
    await antrekanIzinTautan(tx, { tautanId, akunId: akun.id, prioritas: PRIORITAS_BERI_IZIN, now })
  })
}

export async function cabutEmailTautan(
  { tautanId, emailId, oleh, now }: { tautanId: string; emailId: string; oleh: PengelolaTautan; now: Date },
  executor?: DriveExecutor,
): Promise<void> {
  await (await ambilDb(executor)).transaction(async (tx) => {
    const akun = await kunciTautanMilik(tx, { tautanId, oleh })
    const [dicabut] = await tx
      .update(laporanTautanEmail)
      .set({ dicabutOleh: oleh.userId, dicabutPada: now })
      .where(and(eq(laporanTautanEmail.id, emailId), eq(laporanTautanEmail.tautanId, tautanId), isNull(laporanTautanEmail.dicabutPada)))
      .returning({ email: laporanTautanEmail.email })
    if (!dicabut) throw new TautanEmailError('TIDAK_DITEMUKAN')
    await tx.insert(auditLog).values({
      entityType: 'LAPORAN_TAUTAN', entityId: tautanId, aksi: 'TAUTAN_EMAIL_DICABUT',
      actorUserId: oleh.userId, metadataSnapshot: { email: dicabut.email }, createdAt: now,
    })
    if (akun.status === 'DIPUTUS') return
    await antrekanIzinTautan(tx, { tautanId, akunId: akun.id, prioritas: PRIORITAS_CABUT_IZIN, now })
    await antrekanCabutIzinDokumen(tx, { tautanId, akunId: akun.id, now })
  })
}
