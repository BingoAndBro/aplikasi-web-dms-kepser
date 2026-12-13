// Server-only module. Do not import from client components.
//
// Siapa yang boleh membuka arsip kantor di Google Drive, dan email Google yang dikonfirmasi
// pegawai sendiri di Profil. Lihat bagian 8 di
// docs/superpowers/specs/2026-12-13-arsip-drive-design.md. Email tidak pernah dicetak ke log.
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm'
import { driveAksesPegawai } from '#/db/schema/app/drive-akses-pegawai'
import { KUNCI_FOLDER_AKAR, driveFolder, type DriveFolder } from '#/db/schema/app/drive-folder'
import { driveIzin } from '#/db/schema/app/drive-izin'
import { googleDriveAkun } from '#/db/schema/app/google-drive-akun'
import { auditLog } from '#/db/schema/audit/audit-log'
import { roles, userRoles } from '#/db/schema/auth'
import { users } from '#/db/schema/auth/users'
import { ROLES } from '#/lib/constants/roles'
import { isDriveConfigured } from '#/lib/google-drive/config'
import type { DriveExecutor } from '#/lib/google-drive/sambungan'
import type { ArsipPegawaiResponse, KeadaanArsipPegawai } from '#/lib/google-drive/shared'
import { PRIORITAS_BERI_IZIN, PRIORITAS_CABUT_IZIN, antrekanIzinAkar } from '#/lib/google-drive/tandai-perubahan'

export type EmailAksesErrorKode = 'EMAIL_WAJIB' | 'EMAIL_MILIK_PEGAWAI_LAIN' | 'EMAIL_AKUN_KANTOR'

const PESAN: Record<EmailAksesErrorKode, string> = {
  EMAIL_WAJIB: 'Email wajib diisi',
  EMAIL_MILIK_PEGAWAI_LAIN: 'Email ini sudah dipakai pegawai lain',
  EMAIL_AKUN_KANTOR: 'Ini email akun Drive kantor. Isi email Google Anda sendiri',
}

export class EmailAksesError extends Error {
  constructor(readonly kode: EmailAksesErrorKode) {
    super(PESAN[kode])
    this.name = 'EmailAksesError'
  }
}

const ambilDb = async (executor?: DriveExecutor): Promise<DriveExecutor> => executor ?? (await import('#/db/client')).db

/** Email yang seharusnya menjadi Pelihat folder ini. Folder selain akar hanya mewarisi izin akar. */
export async function emailSeharusnya(
  db: DriveExecutor,
  { folder, emailAkun }: { folder: Pick<DriveFolder, 'kunci'> | null; emailAkun: string },
): Promise<{ email: string; userId: string }[]> {
  if (folder?.kunci !== KUNCI_FOLDER_AKAR) return []
  return db
    .select({ email: driveAksesPegawai.email, userId: driveAksesPegawai.userId })
    .from(driveAksesPegawai)
    .innerJoin(users, eq(users.id, driveAksesPegawai.userId))
    .where(and(
      eq(users.isActive, true),
      // Pemilik folder tidak bisa diberi izin Pelihat.
      ne(driveAksesPegawai.email, emailAkun),
      sql`NOT EXISTS (
        SELECT 1 FROM ${userRoles} JOIN ${roles} ON ${roles.id} = ${userRoles.roleId}
         WHERE ${userRoles.userId} = ${users.id} AND ${roles.nama} = ${ROLES.ADMIN}
      )`,
    ))
    .orderBy(asc(driveAksesPegawai.email))
}

/**
 * Simpan email yang dikonfirmasi pegawai sendiri; `email` kosong mencabut aksesnya. Email sudah
 * dinormalkan oleh emailArsipRequestSchema. Pemanggil membangunkan runner setelah fungsi ini.
 */
export async function simpanEmailPegawai({ userId, email, bolehKosong, now, executor }: {
  userId: string
  email: string
  bolehKosong: boolean
  now: Date
  executor?: DriveExecutor
}): Promise<void> {
  if (!email && !bolehKosong) throw new EmailAksesError('EMAIL_WAJIB')
  const db = await ambilDb(executor)
  try {
    await db.transaction(async (tx) => {
      // Dua simpanan berbarengan dari pegawai yang sama dikerjakan bergantian.
      const [profil] = await tx.select({ email: users.email }).from(users).where(eq(users.id, userId)).for('update')
      const [lama] = await tx.select({ email: driveAksesPegawai.email }).from(driveAksesPegawai).where(eq(driveAksesPegawai.userId, userId))
      const berganti = lama !== undefined && lama.email !== email

      if (email) {
        const [akunKantor] = await tx
          .select({ id: googleDriveAkun.id })
          .from(googleDriveAkun)
          .where(and(eq(googleDriveAkun.email, email), ne(googleDriveAkun.status, 'DIPUTUS')))
        if (akunKantor) throw new EmailAksesError('EMAIL_AKUN_KANTOR')
        await tx
          .insert(driveAksesPegawai)
          .values({ userId, email, dikonfirmasiPada: now })
          .onConflictDoUpdate({
            target: driveAksesPegawai.userId,
            set: { email, dikonfirmasiPada: now, ...(berganti ? { bisaDibukaPada: null } : {}) },
          })
        // Mengonfirmasi lagi email yang pernah ditolak Google berarti minta dicoba ulang.
        await tx.delete(driveIzin).where(and(eq(driveIzin.userId, userId), eq(driveIzin.status, 'DITOLAK')))
      } else {
        await tx.delete(driveAksesPegawai).where(eq(driveAksesPegawai.userId, userId))
      }

      if ((profil?.email ?? '') !== email) {
        await tx.update(users).set({ email: email || null, updatedAt: now }).where(eq(users.id, userId))
      }
      if ((profil?.email ?? '') !== email || (lama?.email ?? '') !== email) {
        await tx.insert(auditLog).values({
          entityType: 'PENGGUNA', entityId: userId, aksi: 'EMAIL_DRIVE_DIUBAH', actorUserId: userId,
          metadataSnapshot: { email_lama: profil?.email ?? null, email_baru: email || null }, createdAt: now,
        })
      }
      if (lama || email) {
        await antrekanIzinAkar(tx, { prioritas: berganti ? PRIORITAS_CABUT_IZIN : PRIORITAS_BERI_IZIN, now })
      }
    })
  } catch (error) {
    if (melanggarEmailUnik(error)) throw new EmailAksesError('EMAIL_MILIK_PEGAWAI_LAIN')
    throw error
  }
}

function melanggarEmailUnik(error: unknown): boolean {
  let galat = error
  for (let i = 0; galat && typeof galat === 'object' && i < 3; i += 1) {
    const { code, constraint, cause } = galat as { code?: unknown; constraint?: unknown; cause?: unknown }
    if (code === '23505' && constraint === 'drive_akses_pegawai_email_unique') return true
    galat = cause
  }
  return false
}

/** Keadaan kartu "Arsip Kantor" untuk satu pegawai. Link hanya keluar bila ia memang bisa membukanya. */
export async function muatArsipPegawai({ userId, kasubag, executor, dikonfigurasi = isDriveConfigured() }: {
  userId: string
  /** Kepala Sub Bagian Umum memegang akun kantor, jadi email pribadinya opsional. */
  kasubag: boolean
  executor?: DriveExecutor
  dikonfigurasi?: boolean
}): Promise<ArsipPegawaiResponse> {
  const db = await ambilDb(executor)
  const [pegawai] = await db
    .select({ emailProfil: users.email, email: driveAksesPegawai.email, bisaDibukaPada: driveAksesPegawai.bisaDibukaPada })
    .from(users)
    .leftJoin(driveAksesPegawai, eq(driveAksesPegawai.userId, users.id))
    .where(eq(users.id, userId))
  const [arsip] = await db
    .select({
      emailAkun: googleDriveAkun.email, perluHubungUlangSejak: googleDriveAkun.perluHubungUlangSejak,
      folderId: driveFolder.id, driveId: driveFolder.driveId, url: driveFolder.url,
    })
    .from(googleDriveAkun)
    .innerJoin(driveFolder, and(eq(driveFolder.akunId, googleDriveAkun.id), eq(driveFolder.kunci, KUNCI_FOLDER_AKAR)))
    .where(eq(googleDriveAkun.status, 'AKTIF'))
  const email = pegawai?.email ?? null
  const [izin] = arsip && email
    ? await db.select({ status: driveIzin.status }).from(driveIzin)
        .where(and(eq(driveIzin.folderId, arsip.folderId), eq(driveIzin.email, email)))
    : []

  const url = arsip?.driveId ? arsip.url : null
  const tentukan = (): KeadaanArsipPegawai => {
    if (!arsip?.driveId) return 'BELUM_TERSEDIA'
    if (!email) return 'BELUM_DIISI'
    if (url && (izin?.status === 'AKTIF' || email === arsip.emailAkun)) return 'SIAP'
    if (izin?.status === 'DITOLAK') return 'DITOLAK'
    return dikonfigurasi && !arsip.perluHubungUlangSejak ? 'DIPROSES' : 'BELUM_TERSEDIA'
  }
  const keadaan = tentukan()
  return {
    keadaan,
    email,
    email_awal: email ?? pegawai?.emailProfil ?? null,
    url: keadaan === 'SIAP' || kasubag ? url : null,
    bisa_dibuka: keadaan === 'SIAP' && pegawai?.bisaDibukaPada != null,
    boleh_kosong: kasubag,
  }
}

/** Jawaban "Ya, bisa". false bila pegawai belum punya akses. */
export async function jawabBisaDibuka({ userId, now, executor }: { userId: string; now: Date; executor?: DriveExecutor }): Promise<boolean> {
  const db = await ambilDb(executor)
  const diberi = db
    .select({ email: driveIzin.email })
    .from(driveIzin)
    .where(and(eq(driveIzin.userId, userId), eq(driveIzin.status, 'AKTIF')))
  const tersimpan = await db
    .update(driveAksesPegawai)
    .set({ bisaDibukaPada: now })
    .where(and(eq(driveAksesPegawai.userId, userId), inArray(driveAksesPegawai.email, diberi)))
    .returning({ userId: driveAksesPegawai.userId })
  return tersimpan.length > 0
}
