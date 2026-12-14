// Server-only module. Do not import from client components.
//
// Siapa yang boleh membuka arsip kantor di Google Drive, dan email Google yang dikonfirmasi
// pegawai sendiri di Profil. Lihat bagian 8 di
// docs/superpowers/specs/2026-12-13-arsip-drive-design.md. Email tidak pernah dicetak ke log.
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { driveAksesPegawai } from '#/db/schema/app/drive-akses-pegawai'
import { driveArsipDokumen } from '#/db/schema/app/drive-arsip-dokumen'
import { KUNCI_FOLDER_AKAR, driveFolder, type DriveFolder } from '#/db/schema/app/drive-folder'
import { driveIzin } from '#/db/schema/app/drive-izin'
import { driveJob } from '#/db/schema/app/drive-job'
import { googleDriveAkun } from '#/db/schema/app/google-drive-akun'
import { laporanTautan } from '#/db/schema/app/laporan-tautan'
import { laporanTautanEmail } from '#/db/schema/app/laporan-tautan-email'
import { laporanTautanItem } from '#/db/schema/app/laporan-tautan-item'
import { auditLog } from '#/db/schema/audit/audit-log'
import { roles, userRoles } from '#/db/schema/auth'
import { users } from '#/db/schema/auth/users'
import { ROLES } from '#/lib/constants/roles'
import { isDriveConfigured } from '#/lib/google-drive/config'
import { dokumenDariKunci, tautanDariKunci } from '#/lib/google-drive/kunci-folder'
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

export type EmailBerhak = { email: string; /** null untuk email luar. */ userId: string | null }

/**
 * Email yang seharusnya menjadi Pelihat langsung di folder ini:
 * - akar: pegawai. Folder di bawahnya mewarisi izin itu;
 * - folder tautan: email luar tautan itu;
 * - folder dokumen: email luar dari SEMUA tautan aktif yang memuatnya, setelah Google menerima email
 *   itu di folder tautannya. Mencabut satu tautan karena itu tidak memutus tautan lain.
 */
export async function emailSeharusnya(
  db: DriveExecutor,
  { folder, emailAkun }: { folder: Pick<DriveFolder, 'kunci'> & { akunId?: string } | null; emailAkun: string },
): Promise<EmailBerhak[]> {
  if (!folder) return []
  if (folder.kunci !== KUNCI_FOLDER_AKAR) {
    const emails = await emailLuarSeharusnya(db, folder)
    return emails.filter(email => email !== emailAkun).map(email => ({ email, userId: null }))
  }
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

async function emailLuarSeharusnya(db: DriveExecutor, { kunci, akunId }: { kunci: string; akunId?: string }): Promise<string[]> {
  const tautanId = tautanDariKunci(kunci)
  if (tautanId) {
    const rows = await db
      .select({ email: laporanTautanEmail.email })
      .from(laporanTautanEmail)
      .innerJoin(laporanTautan, and(eq(laporanTautan.id, laporanTautanEmail.tautanId), isNull(laporanTautan.revokedAt)))
      .where(and(eq(laporanTautanEmail.tautanId, tautanId), isNull(laporanTautanEmail.dicabutPada)))
      .orderBy(asc(laporanTautanEmail.email))
    return rows.map(row => row.email)
  }
  const dokumen = dokumenDariKunci(kunci)
  if (!dokumen || !akunId) return []
  const rows = await db
    .select({ email: laporanTautanEmail.email })
    .from(driveArsipDokumen)
    .innerJoin(laporanTautanItem, eq(laporanTautanItem.arsipDokumenId, driveArsipDokumen.id))
    .innerJoin(laporanTautan, and(eq(laporanTautan.id, laporanTautanItem.tautanId), isNull(laporanTautan.revokedAt)))
    .innerJoin(laporanTautanEmail, and(eq(laporanTautanEmail.tautanId, laporanTautan.id), isNull(laporanTautanEmail.dicabutPada)))
    .innerJoin(driveFolder, and(eq(driveFolder.akunId, driveArsipDokumen.akunId), sql`${driveFolder.kunci} = 'TAUTAN:' || ${laporanTautan.id}`))
    .innerJoin(driveIzin, and(
      eq(driveIzin.folderId, driveFolder.id), eq(driveIzin.email, laporanTautanEmail.email), eq(driveIzin.status, 'AKTIF'),
    ))
    .where(and(
      eq(driveArsipDokumen.akunId, akunId), eq(driveArsipDokumen.sumber, dokumen.sumber), eq(driveArsipDokumen.sumberId, dokumen.sumberId),
    ))
    .groupBy(laporanTautanEmail.email)
    .orderBy(asc(laporanTautanEmail.email))
  return rows.map(row => row.email)
}

/** Folder dokumen di tautan ini yang belum punya catatan izin untuk email luar yang sudah diterima Google. */
export async function folderDokumenKurangIzin(db: DriveExecutor, tautanId: string): Promise<string[]> {
  const { rows } = await db.execute<{ id: string }>(sql`
    SELECT DISTINCT f.id
      FROM app.laporan_tautan t
      JOIN app.laporan_tautan_email e ON e.tautan_id = t.id AND e.dicabut_pada IS NULL
      JOIN app.drive_folder tf ON tf.akun_id = t.drive_akun_id AND tf.kunci = 'TAUTAN:' || t.id
      JOIN app.drive_izin ti ON ti.folder_id = tf.id AND ti.email = e.email AND ti.status = 'AKTIF'
      JOIN app.laporan_tautan_item i ON i.tautan_id = t.id
      JOIN app.drive_arsip_dokumen a ON a.id = i.arsip_dokumen_id
      JOIN app.drive_folder f ON f.id = a.folder_id AND f.drive_id IS NOT NULL
     WHERE t.id = ${tautanId} AND t.revoked_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM app.drive_izin z WHERE z.folder_id = f.id AND z.email = e.email)
     ORDER BY f.id
  `)
  return rows.map(row => row.id)
}

/** Folder dokumen yang memuat izin email luar dari tautan ini, atau izinnya sedang dikerjakan. */
export async function folderDokumenBerizinTautan(db: DriveExecutor, tautanId: string): Promise<string[]> {
  const { rows } = await db.execute<{ id: string }>(sql`
    SELECT DISTINCT f.id
      FROM app.laporan_tautan_item i
      JOIN app.drive_arsip_dokumen a ON a.id = i.arsip_dokumen_id
      JOIN app.drive_folder f ON f.id = a.folder_id AND f.drive_id IS NOT NULL
     WHERE i.tautan_id = ${tautanId}
       AND (EXISTS (
              SELECT 1 FROM app.drive_izin z
                JOIN app.laporan_tautan_email e ON e.email = z.email AND e.tautan_id = i.tautan_id
               WHERE z.folder_id = f.id)
         OR EXISTS (
              SELECT 1 FROM app.drive_job j
               WHERE j.target_id = f.id AND j.jenis = 'SINKRON_IZIN' AND j.status IN ('MENUNGGU', 'PROSES')))
     ORDER BY f.id
  `)
  return rows.map(row => row.id)
}

/**
 * Folder di akun ini yang catatan izinnya berbeda dengan yang seharusnya, mis. karena job izinnya dulu
 * gagal. Dipakai pemeriksaan harian; folder akar selalu disamakan dan tidak ikut di sini.
 */
export async function folderIzinTertinggal(db: DriveExecutor, akunId: string): Promise<string[]> {
  const calon = await db
    .select({ id: driveFolder.id, kunci: driveFolder.kunci, akunId: driveFolder.akunId })
    .from(driveFolder)
    .where(and(
      eq(driveFolder.akunId, akunId), isNotNull(driveFolder.driveId), ne(driveFolder.kunci, KUNCI_FOLDER_AKAR),
      sql`(EXISTS (SELECT 1 FROM ${driveIzin} WHERE ${driveIzin.folderId} = ${driveFolder.id})
        OR EXISTS (
          SELECT 1 FROM app.laporan_tautan t
            JOIN app.laporan_tautan_email e ON e.tautan_id = t.id AND e.dicabut_pada IS NULL
            LEFT JOIN app.laporan_tautan_item i ON i.tautan_id = t.id
            LEFT JOIN app.drive_arsip_dokumen a ON a.id = i.arsip_dokumen_id
           WHERE t.revoked_at IS NULL AND (a.folder_id = ${driveFolder.id} OR ${driveFolder.kunci} = 'TAUTAN:' || t.id)))`,
    ))
    .orderBy(asc(driveFolder.id))
  const tercatat = calon.length === 0 ? [] : await db
    .select({ folderId: driveIzin.folderId, email: driveIzin.email })
    .from(driveIzin)
    .innerJoin(driveFolder, and(eq(driveFolder.id, driveIzin.folderId), eq(driveFolder.akunId, akunId)))
  const hasil: string[] = []
  for (const folder of calon) {
    const ada = tercatat.filter(row => row.folderId === folder.id).map(row => row.email).sort()
    if (ada.join() !== (await emailLuarSeharusnya(db, folder)).sort().join()) hasil.push(folder.id)
  }
  return hasil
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

/** Pesan galat bila percobaan terakhir menyamakan izin folder ini gagal tetap dan tidak ada yang sedang menunggu. */
export async function galatIzinTetap(db: DriveExecutor, folderId: string): Promise<string | null> {
  const [terakhir] = await db
    .select({ status: driveJob.status, kategori: driveJob.galatKategori, pesan: driveJob.galatPesan })
    .from(driveJob)
    .where(and(eq(driveJob.jenis, 'SINKRON_IZIN'), eq(driveJob.targetId, folderId)))
    .orderBy(desc(sql`${driveJob.status} in ('MENUNGGU', 'PROSES')`), desc(driveJob.dibuatPada))
    .limit(1)
  return terakhir?.status === 'GAGAL' && terakhir.kategori === 'PERMANEN' ? terakhir.pesan ?? '' : null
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

  // Jangan menampilkan "sedang disiapkan" terus. Penyebabnya belum tentu emailnya, jadi bukan DITOLAK;
  // pemeriksaan harian mencobanya lagi.
  const gagalTetap = Boolean(arsip && email && !izin && await galatIzinTetap(db, arsip.folderId) !== null)

  const url = arsip?.driveId ? arsip.url : null
  const tentukan = (): KeadaanArsipPegawai => {
    if (!arsip?.driveId) return 'BELUM_TERSEDIA'
    if (!email) return 'BELUM_DIISI'
    if (url && (izin?.status === 'AKTIF' || email === arsip.emailAkun)) return 'SIAP'
    if (izin?.status === 'DITOLAK') return 'DITOLAK'
    return dikonfigurasi && !arsip.perluHubungUlangSejak && !gagalTetap ? 'DIPROSES' : 'BELUM_TERSEDIA'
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

export async function sudahKonfirmasiEmail(userId: string, executor?: DriveExecutor): Promise<boolean> {
  const db = await ambilDb(executor)
  const [row] = await db.select({ userId: driveAksesPegawai.userId }).from(driveAksesPegawai).where(eq(driveAksesPegawai.userId, userId))
  return row !== undefined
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
