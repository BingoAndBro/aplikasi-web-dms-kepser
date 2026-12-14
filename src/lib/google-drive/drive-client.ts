// Server-only module. Do not import from client components.
//
// Satu-satunya pintu ke Google Drive API. Semua galat keluar sebagai
// DriveApiError terklasifikasi (drive-errors.ts) sehingga pemanggil tidak
// pernah melihat respons mentah Google. Retry bawaan gaxios dimatikan: jeda
// coba ulang diatur antrean job (jobs.ts). Tes memakai FakeDrive
// (tests/unit/google-drive/helpers/fake-drive.ts) yang mengimplementasikan
// interface yang sama.
import type { Readable } from 'node:stream'
import { drive as createDriveApi, type drive_v3 } from '@googleapis/drive'
import { JWT, OAuth2Client } from 'google-auth-library'

import {
  DRIVE_FOLDER_MIME_TYPE,
  DRIVE_HTTP_TIMEOUT_MS,
  DRIVE_SHORTCUT_MIME_TYPE,
  GOOGLE_DRIVE_ROBOT_SCOPE,
  GOOGLE_OAUTH_REDIRECT_URI,
  type DriveConfig,
} from '#/lib/google-drive/config'
import { DriveApiError, classifyDriveError, classifyShareError, isDriveNotFound, isIsiDitolak } from '#/lib/google-drive/drive-errors'

export type DriveAppProperties = Record<string, string>
export type DriveUploadBody = NodeJS.ReadableStream | Readable | string

/** Satu item buatan DMS di Drive, termasuk yang ada di Sampah. */
export type DriveItem = {
  id: string
  name: string
  mimeType: string
  parents: string[]
  trashed: boolean
  /** Dibuang langsung, bukan sekadar ikut karena folder di atasnya dibuang. */
  explicitlyTrashed: boolean
  /** null untuk folder dan shortcut. */
  md5: string | null
  /** Tujuan shortcut; null untuk item lain. */
  targetId: string | null
  permissionIds: string[]
  appProperties: DriveAppProperties
}

export type DrivePermission = { id: string; type: string; role: string; email: string | null }

export interface DriveClient {
  createFolder(input: { name: string; parentId?: string; appProperties: DriveAppProperties }): Promise<{ id: string }>
  /** false bila file tidak ada (404) atau ada di tempat sampah. */
  fileExists(fileId: string): Promise<boolean>
  /** Anak langsung `parentId` (tidak di tempat sampah) dengan appProperty `key=value`, atau null. */
  findChildByAppProperty(input: { parentId: string; key: string; value: string }): Promise<string | null>
  uploadFile(input: {
    parentId: string
    name: string
    mimeType: string
    body: DriveUploadBody
    appProperties: DriveAppProperties
  }): Promise<{ id: string }>
  updateFileContent(input: { fileId: string; mimeType: string; body: DriveUploadBody }): Promise<void>
  /** Ganti nama, pindah folder, atau keluarkan dari Sampah (`trashed: false`). Yang tidak disebut tidak berubah. */
  updateItem(input: { fileId: string; name?: string; parentId?: string; trashed?: false }): Promise<void>
  createShortcut(input: {
    name: string
    parentId: string
    targetId: string
    appProperties: DriveAppProperties
  }): Promise<{ id: string }>
  /** Pelihat (atau Editor) untuk satu email, tanpa email pemberitahuan dari Google. */
  createPermission(input: { fileId: string; email: string; role?: 'reader' | 'writer' }): Promise<{ id: string }>
  listPermissions(fileId: string): Promise<DrivePermission[]>
  /** 404 (izin atau filenya sudah tidak ada) dilempar sebagai TIDAK_DITEMUKAN; pemanggil memutuskan. */
  deletePermission(input: { fileId: string; permissionId: string }): Promise<void>
  /** Semua item buatan DMS, termasuk di Sampah. Satu halaman gagal menggagalkan seluruhnya. */
  listAll(): Promise<DriveItem[]>
  getWebViewLink(fileId: string): Promise<string>
  /** Hapus permanen beserta isinya (bukan ke tempat sampah). 404 dilempar sebagai TIDAK_DITEMUKAN; pemanggil memutuskan. */
  deleteFile(fileId: string): Promise<void>
  /** Cabut refresh token di Google (dipakai saat akun diputus). */
  revokeToken(): Promise<void>
}

type DriveApi = Pick<drive_v3.Drive, 'files' | 'permissions'>
type OAuthClientLike = Pick<OAuth2Client, 'setCredentials' | 'revokeToken'>

export type GoogleDriveClientDeps = {
  driveFactory?: (options: drive_v3.Options) => DriveApi
  oauthClientFactory?: (options: { clientId: string; clientSecret: string; redirectUri: string }) => OAuthClientLike
}

// Nilai yang disisipkan ke kueri files.list hanya id/kunci buatan sistem;
// karakter lain (terutama ' dan \) ditolak alih-alih di-escape.
const QUERY_VALUE_PATTERN = /^[A-Za-z0-9:_-]+$/

const LIST_ALL_PAGE_SIZE = 1000
const PERMISSION_PAGE_SIZE = 100

async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw classifyDriveError(error)
  }
}

function requireId(id: string | null | undefined): string {
  // Respons sukses tanpa id tidak bisa dipakai melanjutkan sinkron.
  if (!id) throw new DriveApiError('PERMANEN')
  return id
}

/** Bagian DriveClient yang mengatur izin; hanya ini yang bisa dilakukan akun robot. */
export type IzinClient = Pick<DriveClient, 'createPermission' | 'listPermissions' | 'deletePermission'>

function izinClient(api: DriveApi): IzinClient {
  return {
    createPermission: async ({ fileId, email, role = 'reader' }) => {
      try {
        const response = await api.permissions.create({
          fileId,
          requestBody: { type: 'user', role, emailAddress: email },
          sendNotificationEmail: false,
          fields: 'id',
        })
        return { id: requireId(response.data.id) }
      } catch (error) {
        throw classifyShareError(error)
      }
    },

    listPermissions: (fileId) => guarded(async () => {
      const hasil: DrivePermission[] = []
      let pageToken: string | undefined
      do {
        const { data }: { data: drive_v3.Schema$PermissionList } = await api.permissions.list({
          fileId,
          fields: 'nextPageToken, permissions(id, type, role, emailAddress)',
          pageSize: PERMISSION_PAGE_SIZE,
          pageToken,
        })
        for (const izin of data.permissions ?? []) {
          hasil.push({
            id: requireId(izin.id),
            type: izin.type ?? '',
            role: izin.role ?? '',
            email: izin.emailAddress?.toLowerCase() ?? null,
          })
        }
        pageToken = data.nextPageToken ?? undefined
      } while (pageToken)
      return hasil
    }),

    deletePermission: ({ fileId, permissionId }) => guarded(async () => {
      await api.permissions.delete({ fileId, permissionId })
    }),
  }
}

const HAPUS_BERSAMAAN = 5

/**
 * Folder yang isinya banyak tidak bisa dihapus sekaligus dengan scope drive.file, jadi isinya dihapus dulu.
 * Yang terlihat di sini hanya buatan DMS: file yang ditaruh orang tidak ikut terhapus, dan foldernya tetap ditolak.
 * Aman diulang; percobaan berikutnya melanjutkan sisanya.
 */
async function hapusBesertaIsi(api: DriveApi, fileId: string): Promise<void> {
  try {
    await api.files.delete({ fileId })
    return
  } catch (error) {
    if (!isIsiDitolak(error) || !QUERY_VALUE_PATTERN.test(fileId)) throw error
  }
  // Seluruh daftarnya dibaca dulu: yang baru dihapus masih bisa muncul di daftar Drive beberapa saat.
  const anak: string[] = []
  let pageToken: string | undefined
  do {
    const { data }: { data: drive_v3.Schema$FileList } = await api.files.list({
      q: `'${fileId}' in parents`, fields: 'nextPageToken, files(id)', pageSize: LIST_ALL_PAGE_SIZE, pageToken, spaces: 'drive',
    })
    anak.push(...(data.files ?? []).map(item => requireId(item.id)))
    pageToken = data.nextPageToken ?? undefined
  } while (pageToken)
  const hapusAnak = async () => {
    for (let id = anak.pop(); id; id = anak.pop()) {
      await hapusBesertaIsi(api, id).catch((error: unknown) => { if (!isDriveNotFound(error)) throw error })
    }
  }
  await Promise.all(Array.from({ length: HAPUS_BERSAMAAN }, hapusAnak))
  await api.files.delete({ fileId })
}

/** Klien akun robot: login dengan kuncinya sendiri, tanpa refresh token. */
export function createRobotDriveClient({ kunci, driveFactory = options => createDriveApi(options) }: {
  kunci: { email: string; privateKey: string }
  driveFactory?: (options: drive_v3.Options) => DriveApi
}): IzinClient {
  return izinClient(driveFactory({
    version: 'v3',
    auth: new JWT({ email: kunci.email, key: kunci.privateKey, scopes: [GOOGLE_DRIVE_ROBOT_SCOPE] }),
    retry: false,
    timeout: DRIVE_HTTP_TIMEOUT_MS,
  }))
}

export function createGoogleDriveClient({
  refreshToken,
  config,
  deps = {},
}: {
  refreshToken: string
  config: DriveConfig
  deps?: GoogleDriveClientDeps
}): DriveClient {
  const oauthClientFactory = deps.oauthClientFactory ?? ((options) => new OAuth2Client(options))
  const driveFactory = deps.driveFactory ?? ((options) => createDriveApi(options))

  const auth = oauthClientFactory({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: GOOGLE_OAUTH_REDIRECT_URI,
  })
  auth.setCredentials({ refresh_token: refreshToken })
  const api = driveFactory({
    version: 'v3',
    auth: auth as OAuth2Client,
    retry: false,
    timeout: DRIVE_HTTP_TIMEOUT_MS,
  })

  return {
    createFolder: ({ name, parentId, appProperties }) => guarded(async () => {
      const response = await api.files.create({
        requestBody: {
          name,
          mimeType: DRIVE_FOLDER_MIME_TYPE,
          parents: parentId ? [parentId] : undefined,
          appProperties,
        },
        fields: 'id',
      })
      return { id: requireId(response.data.id) }
    }),

    fileExists: async (fileId) => {
      try {
        const response = await api.files.get({ fileId, fields: 'id, trashed' })
        return response.data.trashed !== true
      } catch (error) {
        const classified = classifyDriveError(error)
        if (classified.kategori === 'TIDAK_DITEMUKAN') return false
        throw classified
      }
    },

    findChildByAppProperty: ({ parentId, key, value }) => guarded(async () => {
      if (![parentId, key, value].every((part) => QUERY_VALUE_PATTERN.test(part))) {
        throw new DriveApiError('PERMANEN')
      }
      // Sintaks resmi: appProperties has { key='…' and value='…' } (Drive API v3, "Search for files").
      const response = await api.files.list({
        q: `'${parentId}' in parents and appProperties has { key='${key}' and value='${value}' } and trashed = false`,
        fields: 'files(id)',
        pageSize: 1,
        spaces: 'drive',
      })
      return response.data.files?.[0]?.id ?? null
    }),

    uploadFile: ({ parentId, name, mimeType, body, appProperties }) => guarded(async () => {
      const response = await api.files.create({
        requestBody: { name, parents: [parentId], appProperties },
        media: { mimeType, body },
        fields: 'id',
      })
      return { id: requireId(response.data.id) }
    }),

    updateFileContent: ({ fileId, mimeType, body }) => guarded(async () => {
      await api.files.update({ fileId, media: { mimeType, body }, fields: 'id' })
    }),

    updateItem: ({ fileId, name, parentId, trashed }) => guarded(async () => {
      let pindah: { addParents?: string; removeParents?: string } = {}
      if (parentId !== undefined) {
        // Induk dibaca dari Drive, bukan dari catatan DMS: itemnya bisa sudah dipindah orang.
        const { data } = await api.files.get({ fileId, fields: 'parents' })
        const lama = data.parents ?? []
        const dilepas = lama.filter((id) => id !== parentId)
        pindah = {
          ...(lama.includes(parentId) ? {} : { addParents: parentId }),
          ...(dilepas.length > 0 ? { removeParents: dilepas.join(',') } : {}),
        }
      }
      await api.files.update({
        fileId,
        requestBody: {
          ...(name === undefined ? {} : { name }),
          ...(trashed === undefined ? {} : { trashed }),
        },
        ...pindah,
        fields: 'id',
      })
    }),

    createShortcut: ({ name, parentId, targetId, appProperties }) => guarded(async () => {
      const response = await api.files.create({
        requestBody: {
          name,
          mimeType: DRIVE_SHORTCUT_MIME_TYPE,
          parents: [parentId],
          shortcutDetails: { targetId },
          appProperties,
        },
        fields: 'id',
      })
      return { id: requireId(response.data.id) }
    }),

    ...izinClient(api),

    listAll: () => guarded(async () => {
      const hasil: DriveItem[] = []
      let pageToken: string | undefined
      do {
        // Tanpa `q`: scope drive.file sudah membatasi ke buatan DMS, dan isi Sampah ikut terbaca.
        const { data }: { data: drive_v3.Schema$FileList } = await api.files.list({
          fields: 'nextPageToken, incompleteSearch, files(id, name, mimeType, parents, trashed, explicitlyTrashed, md5Checksum, shortcutDetails(targetId), permissionIds, appProperties)',
          pageSize: LIST_ALL_PAGE_SIZE,
          pageToken,
          spaces: 'drive',
        })
        // Daftar yang tidak lengkap bisa terbaca sebagai "file hilang", jadi dicoba lagi nanti.
        if (data.incompleteSearch) throw new DriveApiError('SEMENTARA')
        for (const file of data.files ?? []) {
          hasil.push({
            id: requireId(file.id),
            name: file.name ?? '',
            mimeType: file.mimeType ?? '',
            parents: file.parents ?? [],
            trashed: file.trashed === true,
            explicitlyTrashed: file.explicitlyTrashed === true,
            md5: file.md5Checksum ?? null,
            targetId: file.shortcutDetails?.targetId ?? null,
            permissionIds: file.permissionIds ?? [],
            appProperties: file.appProperties ?? {},
          })
        }
        pageToken = data.nextPageToken ?? undefined
      } while (pageToken)
      return hasil
    }),

    getWebViewLink: (fileId) => guarded(async () => {
      const response = await api.files.get({ fileId, fields: 'webViewLink' })
      const link = response.data.webViewLink
      if (!link) throw new DriveApiError('PERMANEN')
      return link
    }),

    deleteFile: (fileId) => guarded(() => hapusBesertaIsi(api, fileId)),

    revokeToken: () => guarded(async () => {
      await auth.revokeToken(refreshToken)
    }),
  }
}
