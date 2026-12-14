// Server-only module. Do not import from client components.
//
// Akun robot (service account Google): satu-satunya yang memberi dan mencabut izin di Drive. Scope drive.file
// milik akun kantor tidak cukup, karena Google menolak perubahan izin folder yang isinya sudah banyak
// (403 appNotAuthorizedToChild), walau semua isinya buatan DMS. Robot punya scope penuh, tetapi hanya menjangkau
// folder yang dibagikan kepadanya, yaitu `DMS Kepser`; isi lain akun kantor tidak terlihat olehnya.
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { createRobotDriveClient, type DriveClient, type IzinClient } from '#/lib/google-drive/drive-client'
import { DriveApiError, classifyDriveError, isDriveNotFound } from '#/lib/google-drive/drive-errors'
import { ROBOT_PESAN, type MasalahRobot } from '#/lib/google-drive/shared'

export type KunciRobot = { email: string; privateKey: string }
export type RobotDrive = { email: string; drive: IzinClient }
export type PengaturIzin = Pick<IzinClient, 'createPermission' | 'deletePermission'>

export type HasilKunciRobot =
  | { ok: true; kunci: KunciRobot }
  | { ok: false; masalah: Extract<MasalahRobot, 'BELUM_DIPASANG' | 'TIDAK_TERBACA'> }

const kunciSchema = z.object({
  type: z.literal('service_account'),
  client_email: z.email(),
  private_key: z.string().includes('PRIVATE KEY'),
})

/** Membaca file kunci JSON dari `DMS_DRIVE_ROBOT_KEY_FILE`. Tidak melempar; isi dan lokasinya tidak pernah dicetak. */
export function bacaKunciRobot(env: NodeJS.ProcessEnv = process.env): HasilKunciRobot {
  const lokasi = env.DMS_DRIVE_ROBOT_KEY_FILE?.trim()
  if (!lokasi) return { ok: false, masalah: 'BELUM_DIPASANG' }
  try {
    const { client_email, private_key } = kunciSchema.parse(JSON.parse(readFileSync(lokasi, 'utf8')))
    return { ok: true, kunci: { email: client_email.toLowerCase(), privateKey: private_key } }
  } catch {
    return { ok: false, masalah: 'TIDAK_TERBACA' }
  }
}

export function robotDariEnv(): RobotDrive | null {
  const hasil = bacaKunciRobot()
  return hasil.ok ? { email: hasil.kunci.email, drive: createRobotDriveClient({ kunci: hasil.kunci }) } : null
}

const galatRobot = (masalah: MasalahRobot, kode: string | null = null) =>
  new DriveApiError('PERMANEN', ROBOT_PESAN[masalah], [`robot ${masalah}`, kode].filter(Boolean).join(' '))

/** Kunci robot yang ditolak bukan masalah akun kantor, jadi tidak boleh meminta ADMIN menghubungkan ulang. */
async function lewatRobot<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    const galat = classifyDriveError(error)
    throw galat.kategori === 'TOKEN_TIDAK_VALID' ? galatRobot('KUNCI_DITOLAK', galat.kode) : galat
  }
}

/**
 * Menjadikan robot Editor folder akar, memakai akun kantor. Hanya berhasil selama isi foldernya masih sedikit,
 * jadi dipanggil tepat setelah foldernya dibuat.
 */
export async function bagikanKeRobot(drive: DriveClient, robot: RobotDrive, akarDriveId: string): Promise<void> {
  await drive.createPermission({ fileId: akarDriveId, email: robot.email, role: 'writer' })
}

/** Seperti bagikanKeRobot, tetapi kegagalannya hanya dicatat: SINKRON_IZIN mencobanya lagi lalu melapor ke ADMIN. */
export async function cobaBagikanKeRobot(drive: DriveClient, robot: RobotDrive | null, akarDriveId: string): Promise<void> {
  if (!robot) return
  try {
    await bagikanKeRobot(drive, robot, akarDriveId)
  } catch (error) {
    console.error('[google-drive/robot] gagal membagikan folder arsip ke akun robot', { kode: classifyDriveError(error).kode })
  }
}

/** Robot yang sudah pasti bisa mengatur izin `driveId`. Folder akar dibagikan dulu kepadanya bila perlu. */
export async function siapkanPengatur({ drive, robot, driveId, akar }: {
  drive: DriveClient
  robot: RobotDrive | null
  driveId: string
  akar: boolean
}): Promise<PengaturIzin> {
  if (!robot) throw galatRobot('BELUM_DIPASANG')
  // Yang bukan Editor mendapat 404 (tidak melihat foldernya) atau 403 (hanya Pelihat).
  const bisaMengatur = async (): Promise<boolean> => {
    try {
      await lewatRobot(() => robot.drive.listPermissions(driveId))
      return true
    } catch (error) {
      if (isDriveNotFound(error) || classifyDriveError(error).kode?.startsWith('403')) return false
      throw error
    }
  }
  if (!await bisaMengatur()) {
    if (!akar) throw galatRobot('BELUM_DIBAGIKAN')
    try {
      await bagikanKeRobot(drive, robot, driveId)
    } catch (error) {
      const galat = classifyDriveError(error)
      if (galat.kategori === 'PERMANEN' || galat.kategori === 'EMAIL_DITOLAK') throw galatRobot('BELUM_DIBAGIKAN', galat.kode)
      throw galat
    }
    // Google butuh beberapa detik sampai robot melihat foldernya; job dicoba lagi semenit kemudian.
    if (!await bisaMengatur()) throw new DriveApiError('SEMENTARA')
  }
  return {
    createPermission: input => lewatRobot(() => robot.drive.createPermission(input)),
    deletePermission: input => lewatRobot(() => robot.drive.deletePermission(input)),
  }
}
