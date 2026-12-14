import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DRIVE_FOLDER_MIME_TYPE,
  DRIVE_HTTP_TIMEOUT_MS,
  DRIVE_SHORTCUT_MIME_TYPE,
  GOOGLE_OAUTH_REDIRECT_URI,
  type DriveConfig,
} from '#/lib/google-drive/config'
import { createGoogleDriveClient } from '#/lib/google-drive/drive-client'
import { DriveApiError } from '#/lib/google-drive/drive-errors'

const CONFIG: DriveConfig = { clientId: 'cid', clientSecret: 'csecret', tokenKey: Buffer.alloc(32, 1) }
const REFRESH_TOKEN = '1//refresh-token-uji'

function gaxiosError(status: number, data?: unknown) {
  return Object.assign(new Error(`status ${status}`), { status, response: { status, data } })
}

const mocks = {
  filesCreate: vi.fn(),
  filesGet: vi.fn(),
  filesList: vi.fn(),
  filesUpdate: vi.fn(),
  filesDelete: vi.fn(),
  permissionsCreate: vi.fn(),
  permissionsList: vi.fn(),
  permissionsDelete: vi.fn(),
  setCredentials: vi.fn(),
  revokeToken: vi.fn(),
  driveFactory: vi.fn(),
  oauthClientFactory: vi.fn(),
}

function client() {
  return createGoogleDriveClient({
    refreshToken: REFRESH_TOKEN,
    config: CONFIG,
    deps: {
      driveFactory: mocks.driveFactory as never,
      oauthClientFactory: mocks.oauthClientFactory as never,
    },
  })
}

async function rejection(promise: Promise<unknown>): Promise<DriveApiError> {
  const error = await promise.then(() => null, (e: unknown) => e)
  expect(error).toBeInstanceOf(DriveApiError)
  return error as DriveApiError
}

beforeEach(() => {
  vi.clearAllMocks()
  const oauth = { setCredentials: mocks.setCredentials, revokeToken: mocks.revokeToken }
  mocks.oauthClientFactory.mockReturnValue(oauth)
  mocks.driveFactory.mockReturnValue({
    files: {
      create: mocks.filesCreate,
      get: mocks.filesGet,
      list: mocks.filesList,
      update: mocks.filesUpdate,
      delete: mocks.filesDelete,
    },
    permissions: {
      create: mocks.permissionsCreate,
      list: mocks.permissionsList,
      delete: mocks.permissionsDelete,
    },
  })
})

describe('createGoogleDriveClient', () => {
  it('membuat OAuth2Client dengan redirect tetap + refresh token, dan drive v3 tanpa retry dengan timeout', () => {
    client()
    expect(mocks.oauthClientFactory).toHaveBeenCalledWith({
      clientId: 'cid',
      clientSecret: 'csecret',
      redirectUri: GOOGLE_OAUTH_REDIRECT_URI,
    })
    expect(mocks.setCredentials).toHaveBeenCalledWith({ refresh_token: REFRESH_TOKEN })
    const oauth = mocks.oauthClientFactory.mock.results[0].value
    expect(mocks.driveFactory).toHaveBeenCalledWith({
      version: 'v3',
      auth: oauth,
      retry: false,
      timeout: DRIVE_HTTP_TIMEOUT_MS,
    })
  })

  it('bisa dibuat dengan dependensi Google asli tanpa memanggil jaringan', () => {
    expect(() => createGoogleDriveClient({ refreshToken: REFRESH_TOKEN, config: CONFIG })).not.toThrow()
  })
})

describe('DriveClient', () => {
  it('createFolder mengirim mimeType folder, parents, appProperties, dan fields id', async () => {
    mocks.filesCreate.mockResolvedValue({ data: { id: 'folder-1' } })
    await expect(client().createFolder({ name: 'Laporan', parentId: 'root-1', appProperties: { dmsTautanId: 't1' } }))
      .resolves.toEqual({ id: 'folder-1' })
    expect(mocks.filesCreate).toHaveBeenCalledWith({
      requestBody: {
        name: 'Laporan',
        mimeType: DRIVE_FOLDER_MIME_TYPE,
        parents: ['root-1'],
        appProperties: { dmsTautanId: 't1' },
      },
      fields: 'id',
    })
  })

  it('createFolder tanpa parentId tidak mengirim parents (folder akar di My Drive)', async () => {
    mocks.filesCreate.mockResolvedValue({ data: { id: 'root-1' } })
    await client().createFolder({ name: 'DMS Kepser', appProperties: { dmsRoot: '1' } })
    expect(mocks.filesCreate.mock.calls[0][0].requestBody.parents).toBeUndefined()
  })

  it('uploadFile mengirim requestBody + media { mimeType, body }', async () => {
    mocks.filesCreate.mockResolvedValue({ data: { id: 'file-1' } })
    const body = Readable.from(['isi'])
    await expect(client().uploadFile({
      parentId: 'folder-1',
      name: 'Lampiran.pdf',
      mimeType: 'application/pdf',
      body,
      appProperties: { dmsKunci: 'DOKUMEN:d1:0' },
    })).resolves.toEqual({ id: 'file-1' })
    expect(mocks.filesCreate).toHaveBeenCalledWith({
      requestBody: { name: 'Lampiran.pdf', parents: ['folder-1'], appProperties: { dmsKunci: 'DOKUMEN:d1:0' } },
      media: { mimeType: 'application/pdf', body },
      fields: 'id',
    })
  })

  it('updateFileContent mengirim media ke files.update', async () => {
    mocks.filesUpdate.mockResolvedValue({ data: {} })
    await client().updateFileContent({ fileId: 'f1', mimeType: 'text/plain', body: 'isi baru' })
    expect(mocks.filesUpdate).toHaveBeenCalledWith({
      fileId: 'f1',
      media: { mimeType: 'text/plain', body: 'isi baru' },
      fields: 'id',
    })
  })

  it('updateItem mengganti nama dan mengeluarkan dari Sampah tanpa menyentuh induk', async () => {
    mocks.filesUpdate.mockResolvedValue({ data: {} })
    await client().updateItem({ fileId: 'f1', name: 'Nama baru', trashed: false })
    expect(mocks.filesUpdate).toHaveBeenCalledWith({
      fileId: 'f1',
      requestBody: { name: 'Nama baru', trashed: false },
      fields: 'id',
    })
    expect(mocks.filesGet).not.toHaveBeenCalled()
  })

  it.each([
    ['pindah dari induk nyata di Drive', ['lama'], { addParents: 'baru', removeParents: 'lama' }],
    ['sudah di induk yang benar', ['baru'], {}],
    ['tanpa induk', undefined, { addParents: 'baru' }],
  ])('updateItem dengan parentId: %s', async (_label, parents, pindah) => {
    mocks.filesGet.mockResolvedValue({ data: { parents } })
    mocks.filesUpdate.mockResolvedValue({ data: {} })
    await client().updateItem({ fileId: 'f1', parentId: 'baru' })
    expect(mocks.filesGet).toHaveBeenCalledWith({ fileId: 'f1', fields: 'parents' })
    expect(mocks.filesUpdate).toHaveBeenCalledWith({ fileId: 'f1', requestBody: {}, ...pindah, fields: 'id' })
  })

  it('createShortcut mengirim tujuan shortcut dan appProperties', async () => {
    mocks.filesCreate.mockResolvedValue({ data: { id: 'pintasan-1' } })
    await expect(client().createShortcut({
      name: 'SPJ', parentId: 'folder-1', targetId: 'dokumen-1', appProperties: { dmsKunci: 'ITEM:i1' },
    })).resolves.toEqual({ id: 'pintasan-1' })
    expect(mocks.filesCreate).toHaveBeenCalledWith({
      requestBody: {
        name: 'SPJ',
        mimeType: DRIVE_SHORTCUT_MIME_TYPE,
        parents: ['folder-1'],
        shortcutDetails: { targetId: 'dokumen-1' },
        appProperties: { dmsKunci: 'ITEM:i1' },
      },
      fields: 'id',
    })
  })

  it('createPermission memberi Pelihat untuk satu email tanpa email pemberitahuan', async () => {
    mocks.permissionsCreate.mockResolvedValue({ data: { id: 'izin-1' } })
    await expect(client().createPermission({ fileId: 'folder-1', email: 'pegawai@example.test' })).resolves.toEqual({ id: 'izin-1' })
    expect(mocks.permissionsCreate).toHaveBeenCalledWith({
      fileId: 'folder-1',
      requestBody: { type: 'user', role: 'reader', emailAddress: 'pegawai@example.test' },
      sendNotificationEmail: false,
      fields: 'id',
    })
  })

  it('listPermissions menggabungkan semua halaman; email dibakukan huruf kecil', async () => {
    mocks.permissionsList
      .mockResolvedValueOnce({ data: { permissions: [{ id: 'p1', type: 'user', role: 'owner', emailAddress: 'Arsip@Example.test' }], nextPageToken: 'h2' } })
      .mockResolvedValueOnce({ data: { permissions: [{ id: 'anyoneWithLink', type: 'anyone', role: 'reader' }] } })
    await expect(client().listPermissions('folder-1')).resolves.toEqual([
      { id: 'p1', type: 'user', role: 'owner', email: 'arsip@example.test' },
      { id: 'anyoneWithLink', type: 'anyone', role: 'reader', email: null },
    ])
    expect(mocks.permissionsList.mock.calls.map(([arg]) => [arg.fileId, arg.pageToken])).toEqual([['folder-1', undefined], ['folder-1', 'h2']])
  })

  it('deletePermission memanggil permissions.delete; 404 dilempar sebagai TIDAK_DITEMUKAN', async () => {
    mocks.permissionsDelete.mockResolvedValueOnce({ data: '' })
    await client().deletePermission({ fileId: 'f1', permissionId: 'p1' })
    expect(mocks.permissionsDelete).toHaveBeenCalledWith({ fileId: 'f1', permissionId: 'p1' })

    mocks.permissionsDelete.mockRejectedValueOnce(gaxiosError(404))
    expect((await rejection(client().deletePermission({ fileId: 'f1', permissionId: 'p1' }))).kategori).toBe('TIDAK_DITEMUKAN')
  })

  it('listAll membaca semua halaman 1.000 item, termasuk isi Sampah', async () => {
    mocks.filesList
      .mockResolvedValueOnce({ data: {
        files: [{
          id: 'f1', name: 'a.pdf', mimeType: 'application/pdf', parents: ['d1'], trashed: true, explicitlyTrashed: true,
          md5Checksum: 'abc', permissionIds: ['p1'], appProperties: { dmsKunci: 'K1' },
        }],
        nextPageToken: 'h2',
      } })
      .mockResolvedValueOnce({ data: {
        files: [{ id: 's1', name: 'SPJ', mimeType: DRIVE_SHORTCUT_MIME_TYPE, shortcutDetails: { targetId: 'd1' } }],
      } })

    await expect(client().listAll()).resolves.toEqual([
      {
        id: 'f1', name: 'a.pdf', mimeType: 'application/pdf', parents: ['d1'], trashed: true, explicitlyTrashed: true,
        md5: 'abc', targetId: null, permissionIds: ['p1'], appProperties: { dmsKunci: 'K1' },
      },
      {
        id: 's1', name: 'SPJ', mimeType: DRIVE_SHORTCUT_MIME_TYPE, parents: [], trashed: false, explicitlyTrashed: false,
        md5: null, targetId: 'd1', permissionIds: [], appProperties: {},
      },
    ])
    expect(mocks.filesList.mock.calls.map(([arg]) => [arg.pageSize, arg.pageToken, arg.q])).toEqual([
      [1000, undefined, undefined],
      [1000, 'h2', undefined],
    ])
  })

  it('listAll gagal seluruhnya bila satu halaman gagal atau daftarnya tidak lengkap', async () => {
    mocks.filesList
      .mockResolvedValueOnce({ data: { files: [{ id: 'f1' }], nextPageToken: 'h2' } })
      .mockRejectedValueOnce(gaxiosError(503))
    expect((await rejection(client().listAll())).kategori).toBe('SEMENTARA')

    mocks.filesList.mockResolvedValueOnce({ data: { files: [{ id: 'f1' }], incompleteSearch: true } })
    expect((await rejection(client().listAll())).kategori).toBe('SEMENTARA')
  })

  it('getWebViewLink mengembalikan link; kosong -> PERMANEN', async () => {
    mocks.filesGet.mockResolvedValueOnce({ data: { webViewLink: 'https://drive.google.com/drive/folders/f1' } })
    await expect(client().getWebViewLink('f1')).resolves.toBe('https://drive.google.com/drive/folders/f1')
    expect(mocks.filesGet).toHaveBeenCalledWith({ fileId: 'f1', fields: 'webViewLink' })

    mocks.filesGet.mockResolvedValueOnce({ data: {} })
    expect((await rejection(client().getWebViewLink('f1'))).kategori).toBe('PERMANEN')
  })

  it('fileExists: true untuk file aktif, false untuk 404 dan trashed, melempar untuk kategori lain', async () => {
    mocks.filesGet.mockResolvedValueOnce({ data: { id: 'f1', trashed: false } })
    await expect(client().fileExists('f1')).resolves.toBe(true)
    expect(mocks.filesGet).toHaveBeenCalledWith({ fileId: 'f1', fields: 'id, trashed' })

    mocks.filesGet.mockRejectedValueOnce(gaxiosError(404))
    await expect(client().fileExists('f1')).resolves.toBe(false)

    mocks.filesGet.mockResolvedValueOnce({ data: { id: 'f1', trashed: true } })
    await expect(client().fileExists('f1')).resolves.toBe(false)

    mocks.filesGet.mockRejectedValueOnce(gaxiosError(503))
    expect((await rejection(client().fileExists('f1'))).kategori).toBe('SEMENTARA')
  })

  it('findChildByAppProperty memakai sintaks appProperties has dan mengembalikan id pertama atau null', async () => {
    mocks.filesList.mockResolvedValueOnce({ data: { files: [{ id: 'child-1' }] } })
    await expect(client().findChildByAppProperty({ parentId: 'folder-1', key: 'dmsKunci', value: 'DOKUMEN:d1:0' }))
      .resolves.toBe('child-1')
    expect(mocks.filesList).toHaveBeenCalledWith({
      q: "'folder-1' in parents and appProperties has { key='dmsKunci' and value='DOKUMEN:d1:0' } and trashed = false",
      fields: 'files(id)',
      pageSize: 1,
      spaces: 'drive',
    })

    mocks.filesList.mockResolvedValueOnce({ data: { files: [] } })
    await expect(client().findChildByAppProperty({ parentId: 'folder-1', key: 'k', value: 'v' })).resolves.toBeNull()
  })

  it.each([
    ['petik pada value', { parentId: 'p', key: 'k', value: "a' or name contains 'x" }],
    ['backslash pada value', { parentId: 'p', key: 'k', value: 'a\\b' }],
    ['petik pada key', { parentId: 'p', key: "k'", value: 'v' }],
    ['petik pada parentId', { parentId: "p' or '1'='1", key: 'k', value: 'v' }],
    ['value kosong', { parentId: 'p', key: 'k', value: '' }],
  ])('findChildByAppProperty menolak %s sebelum memanggil API', async (_label, args) => {
    expect((await rejection(client().findChildByAppProperty(args))).kategori).toBe('PERMANEN')
    expect(mocks.filesList).not.toHaveBeenCalled()
  })

  it('deleteFile memanggil files.delete; 404 dilempar sebagai TIDAK_DITEMUKAN', async () => {
    mocks.filesDelete.mockResolvedValueOnce({ data: '' })
    await client().deleteFile('f1')
    expect(mocks.filesDelete).toHaveBeenCalledWith({ fileId: 'f1' })

    mocks.filesDelete.mockRejectedValueOnce(gaxiosError(404))
    expect((await rejection(client().deleteFile('f1'))).kategori).toBe('TIDAK_DITEMUKAN')
  })

  it('deleteFile: folder yang ditolak Google karena isinya banyak dikosongkan dari bawah, lalu dihapus', async () => {
    const isi = new Map([['F', ['S', 'a']], ['S', ['b', 'c']]])
    mocks.filesDelete.mockImplementation(async ({ fileId }: { fileId: string }) => {
      if (isi.get(fileId)?.length) throw gaxiosError(403, { error: { errors: [{ reason: 'appNotAuthorizedToChild' }] } })
      if (fileId === 'c') throw gaxiosError(404)
      for (const [induk, anak] of isi) isi.set(induk, anak.filter(id => id !== fileId))
      return { data: '' }
    })
    mocks.filesList.mockImplementation(async ({ q, pageToken }: { q: string; pageToken?: string }) => {
      const anak = isi.get(/^'(.+)' in parents$/.exec(q)![1])!
      // 'c' sudah tidak ada, tetapi daftar Drive masih memuatnya.
      if (pageToken) isi.set('S', isi.get('S')!.filter(id => id !== 'c'))
      return { data: { files: (pageToken ? anak.slice(1) : anak.slice(0, 1)).map(id => ({ id })), nextPageToken: pageToken ? undefined : 'h2' } }
    })
    await client().deleteFile('F')
    expect(isi.get('F')).toEqual([])
    expect(mocks.filesDelete.mock.calls.at(-1)![0]).toEqual({ fileId: 'F' })
  })

  it('deleteFile: berisi file yang bukan buatan DMS -> tetap ditolak, bukan berulang terus', async () => {
    mocks.filesDelete.mockRejectedValue(gaxiosError(403, { error: { errors: [{ reason: 'appNotAuthorizedToChild' }] } }))
    mocks.filesList.mockResolvedValue({ data: { files: [] } })
    expect((await rejection(client().deleteFile('F'))).kategori).toBe('PERMANEN')
    expect(mocks.filesDelete).toHaveBeenCalledTimes(2)
  })

  it('revokeToken mencabut refresh token lewat OAuth2Client', async () => {
    mocks.revokeToken.mockResolvedValue({ data: {} })
    await client().revokeToken()
    expect(mocks.revokeToken).toHaveBeenCalledWith(REFRESH_TOKEN)
  })

  it('setiap galat diklasifikasi tanpa membawa isi respons mentah', async () => {
    const secret = 'ya29.rahasia-respons'
    mocks.filesCreate.mockRejectedValue(gaxiosError(403, {
      error: { message: secret, errors: [{ reason: 'storageQuotaExceeded', message: secret }] },
    }))
    const error = await rejection(client().uploadFile({
      parentId: 'p', name: 'a.pdf', mimeType: 'application/pdf', body: 'x', appProperties: {},
    }))
    expect(error.kategori).toBe('KUOTA_PENUH')
    expect(`${error.message} ${JSON.stringify(error)}`).not.toContain(secret)

    mocks.revokeToken.mockRejectedValue(gaxiosError(400, { error: 'invalid_grant' }))
    expect((await rejection(client().revokeToken())).kategori).toBe('TOKEN_TIDAK_VALID')

    mocks.filesCreate.mockResolvedValue({ data: {} })
    expect((await rejection(client().createFolder({ name: 'x', appProperties: {} }))).kategori).toBe('PERMANEN')
  })
})

describe('batas modul Google', () => {
  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? walk(path) : [path]
    })
  }

  it('hanya drive-client.ts (dan oauth.ts) yang mengimpor @googleapis/drive / google-auth-library', () => {
    const allowed = new Set(['src/lib/google-drive/drive-client.ts', 'src/lib/google-drive/oauth.ts'])
    const offenders = walk('src')
      .filter((path) => /\.(ts|tsx)$/.test(path))
      .map((path) => path.split('\\').join('/'))
      .filter((path) => !allowed.has(path))
      .filter((path) => /from '(@googleapis\/drive|google-auth-library)'|import\('(@googleapis\/drive|google-auth-library)'\)/
        .test(readFileSync(path, 'utf8')))
    expect(offenders).toEqual([])
  })

  it('drive-client.ts tidak mencetak apa pun ke console', () => {
    expect(readFileSync('src/lib/google-drive/drive-client.ts', 'utf8')).not.toMatch(/console\./)
  })
})
