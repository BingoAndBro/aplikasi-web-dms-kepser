// Server-only module. Do not import from client components.
//
// Sambungan handler antrean: akun milik job, DriveClient-nya, dan executor database. Tes
// mengganti `driveUntuk` dengan FakeDrive.
import type { db as Database } from '#/db/client'
import { muatAkunUntukJob, type AkunUntukJob } from '#/lib/google-drive/akun-repository'
import { readDriveConfig } from '#/lib/google-drive/config'
import { createGoogleDriveClient, type DriveClient } from '#/lib/google-drive/drive-client'
import { DriveApiError } from '#/lib/google-drive/drive-errors'
import { robotDariEnv, type RobotDrive } from '#/lib/google-drive/robot'
import { decryptRefreshToken } from '#/lib/google-drive/token-crypto'

export type DriveExecutor = Pick<typeof Database, 'select' | 'insert' | 'update' | 'delete' | 'execute' | 'transaction'>

export type SambunganDrive = {
  executor?: DriveExecutor
  driveUntuk?: (akun: AkunUntukJob) => Promise<DriveClient>
  robot?: () => RobotDrive | null
}

export type KonteksDrive = {
  db: DriveExecutor
  drive: DriveClient
  akun: AkunUntukJob
  /** Pengatur izin; null bila kuncinya belum dipasang. */
  robot: RobotDrive | null
}

/** Job panjang berhenti setelah selama ini, menyimpan kemajuannya, lalu antre lagi. */
export const DRIVE_IRISAN_MS = 60_000

/** DriveClient dari refresh token akun; galat dekripsi -> TOKEN_TIDAK_VALID. */
async function driveUntukAkun(akun: AkunUntukJob): Promise<DriveClient> {
  const config = readDriveConfig()
  if (!config.ok) throw new DriveApiError('PERMANEN')
  if (!akun.refreshTokenEnc) throw new DriveApiError('AKUN_DIPUTUS')
  let refreshToken: string
  try {
    refreshToken = decryptRefreshToken(akun.refreshTokenEnc, config.config.tokenKey)
  } catch {
    throw new DriveApiError('TOKEN_TIDAK_VALID')
  }
  return createGoogleDriveClient({ refreshToken, config: config.config })
}

/** Akun DIPUTUS (atau hilang) ditolak sebelum menyentuh Drive. */
export async function bukaSambungan(akunId: string, sambungan: SambunganDrive = {}): Promise<KonteksDrive> {
  const db = sambungan.executor ?? (await import('#/db/client')).db
  const akun = await muatAkunUntukJob(akunId, { executor: db })
  if (!akun || akun.status === 'DIPUTUS') throw new DriveApiError('AKUN_DIPUTUS')
  return { db, akun, drive: await (sambungan.driveUntuk ?? driveUntukAkun)(akun), robot: (sambungan.robot ?? robotDariEnv)() }
}
