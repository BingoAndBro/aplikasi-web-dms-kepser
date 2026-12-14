import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { GOOGLE_DRIVE_ROBOT_SCOPE, GOOGLE_OAUTH_SCOPES } from '#/lib/google-drive/config'
import { createRobotDriveClient } from '#/lib/google-drive/drive-client'
import { DriveApiError } from '#/lib/google-drive/drive-errors'
import { bacaKunciRobot, cobaBagikanKeRobot, siapkanPengatur, type RobotDrive } from '#/lib/google-drive/robot'
import { ROBOT_PESAN } from '#/lib/google-drive/shared'
import { FakeDrive } from './helpers/fake-drive'

const EMAIL = 'robot@proyek.iam.gserviceaccount.com'
const KUNCI = { type: 'service_account', client_email: 'Robot@proyek.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nuji\n-----END PRIVATE KEY-----\n' }
const folder = mkdtempSync(join(tmpdir(), 'dms-robot-'))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

function env(isi: unknown): NodeJS.ProcessEnv {
  const file = join(folder, 'kunci.json')
  writeFileSync(file, typeof isi === 'string' ? isi : JSON.stringify(isi))
  return { DMS_DRIVE_ROBOT_KEY_FILE: ` ${file} ` } as unknown as NodeJS.ProcessEnv
}

describe('bacaKunciRobot', () => {
  it('membaca email dan kunci dari file JSON Google', () => {
    expect(bacaKunciRobot(env(KUNCI))).toEqual({ ok: true, kunci: { email: EMAIL, privateKey: KUNCI.private_key } })
  })

  it('belum diisi, tidak ada, rusak, atau bukan service account: tidak melempar dan tidak mencetak apa pun', () => {
    const log = vi.spyOn(console, 'error')
    expect(bacaKunciRobot({} as NodeJS.ProcessEnv)).toEqual({ ok: false, masalah: 'BELUM_DIPASANG' })
    const gagal = { ok: false, masalah: 'TIDAK_TERBACA' }
    expect(bacaKunciRobot({ DMS_DRIVE_ROBOT_KEY_FILE: join(folder, 'tidak-ada.json') } as unknown as NodeJS.ProcessEnv)).toEqual(gagal)
    for (const isi of ['{rusak', { ...KUNCI, type: 'authorized_user' }, { ...KUNCI, private_key: '' }]) {
      expect(bacaKunciRobot(env(isi))).toEqual(gagal)
    }
    expect(log).not.toHaveBeenCalled()
    log.mockRestore()
  })
})

it('robot login dengan kuncinya sendiri; akun kantor tidak pernah diminta izin Drive penuh', () => {
  const driveFactory = vi.fn((_: unknown) => ({ files: {}, permissions: {} }))
  const klien = createRobotDriveClient({ kunci: { email: EMAIL, privateKey: KUNCI.private_key }, driveFactory: driveFactory as never })
  expect(driveFactory.mock.calls[0][0]).toMatchObject({ auth: { email: EMAIL, scopes: [GOOGLE_DRIVE_ROBOT_SCOPE] }, retry: false })
  expect(Object.keys(klien).sort()).toEqual(['createPermission', 'deletePermission', 'listPermissions'])
  expect(GOOGLE_OAUTH_SCOPES).not.toContain(GOOGLE_DRIVE_ROBOT_SCOPE)
})

describe('siapkanPengatur', () => {
  let drive: FakeDrive
  let robot: RobotDrive
  let driveId: string
  beforeEach(async () => {
    drive = new FakeDrive()
    robot = { email: EMAIL, drive: drive.sebagaiRobot(EMAIL) }
    driveId = (await drive.createFolder({ name: 'DMS Kepser', appProperties: {} })).id
  })
  const siapkan = (opsi: { robot?: RobotDrive | null; akar?: boolean } = {}) => siapkanPengatur({ drive, robot, driveId, akar: true, ...opsi })
  const penuhi = async () => { for (let i = 0; i < 60; i += 1) await drive.createFolder({ name: `D${i}`, parentId: driveId, appProperties: {} }) }

  it('folder akar yang belum dibagikan langsung dibagikan selama isinya masih sedikit', async () => {
    const pengatur = await siapkan()
    expect(drive.permissionsOf(driveId)).toContainEqual({ id: `izin-${EMAIL}`, type: 'user', role: 'writer', email: EMAIL })
    await penuhi()
    await pengatur.createPermission({ fileId: driveId, email: 'budi@contoh.test' })
    expect(drive.permissionsOf(driveId).map(izin => izin.email)).toContain('budi@contoh.test')
  })

  it('folder akar yang sudah banyak isinya, atau robot hanya Pelihat: BELUM_DIBAGIKAN', async () => {
    await penuhi()
    await expect(siapkan()).rejects.toMatchObject({ kategori: 'PERMANEN', pesan: ROBOT_PESAN.BELUM_DIBAGIKAN })
    drive.objects.get(driveId)!.permissions.push({ id: 'p', type: 'user', role: 'reader', email: EMAIL })
    await expect(siapkan()).rejects.toMatchObject({ kategori: 'PERMANEN', pesan: ROBOT_PESAN.BELUM_DIBAGIKAN })
  })

  it('folder di bawah akar tidak dibagikan sendiri-sendiri', async () => {
    await expect(siapkan({ akar: false })).rejects.toMatchObject({ pesan: ROBOT_PESAN.BELUM_DIBAGIKAN })
    expect(drive.calls.filter(call => call.method === 'createPermission')).toEqual([])
  })

  it('kunci belum dipasang atau ditolak Google tidak dianggap masalah akun kantor', async () => {
    await expect(siapkan({ robot: null })).rejects.toMatchObject({ kategori: 'PERMANEN', pesan: ROBOT_PESAN.BELUM_DIPASANG })
    const ditolak = async () => { throw new DriveApiError('TOKEN_TIDAK_VALID', undefined, '400') }
    const robotRusak = { email: EMAIL, drive: { createPermission: ditolak, listPermissions: ditolak, deletePermission: ditolak } }
    await expect(siapkan({ robot: robotRusak })).rejects.toMatchObject({ kategori: 'PERMANEN', pesan: ROBOT_PESAN.KUNCI_DITOLAK })
  })

  it('gangguan sementara tetap SEMENTARA, dan cobaBagikanKeRobot tidak pernah melempar', async () => {
    drive.failNext('createPermission', 'SEMENTARA')
    await expect(siapkan()).rejects.toMatchObject({ kategori: 'SEMENTARA' })
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    drive.failNext('createPermission', 'PERMANEN')
    await cobaBagikanKeRobot(drive, robot, driveId)
    await cobaBagikanKeRobot(drive, null, driveId)
    expect(JSON.stringify(log.mock.calls)).not.toContain(EMAIL)
    log.mockRestore()
  })
})
