/**
 * Google Drive tiruan lewat HTTP untuk E2E: membungkus FakeDrive dengan potongan kecil Drive API v3 yang
 * dipakai drive-client.ts. Server aplikasi diarahkan ke sini oleh `alihkan-google.cjs`, jadi kode aplikasi
 * tidak punya jalan khusus untuk tes dan tidak ada permintaan yang sampai ke Google.
 */
import { generateKeyPairSync } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { DRIVE_SHORTCUT_MIME_TYPE } from '../../src/lib/google-drive/config'
import { DriveApiError } from '../../src/lib/google-drive/drive-errors'
import { FakeDrive } from '../unit/google-drive/helpers/fake-drive'

type Json = Record<string, any>

export const EMAIL_ROBOT = 'robot@proyek-e2e.iam.gserviceaccount.com'

/** File kunci akun robot seperti buatan Google; kuncinya dibuat baru setiap kali. */
export function buatKunciRobot(): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return JSON.stringify({
    type: 'service_account', client_email: EMAIL_ROBOT, private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  })
}

async function bacaBody(req: IncomingMessage): Promise<Buffer> {
  const bagian: Buffer[] = []
  for await (const potongan of req) bagian.push(potongan as Buffer)
  return Buffer.concat(bagian)
}

/** Dua bagian `multipart/related`: metadata JSON, lalu isi file. */
function bacaMultipart(body: Buffer, contentType: string): { metadata: Json; mimeType: string; isi: string } {
  const batas = /boundary=([^;]+)/.exec(contentType)![1]
  const [metadata, isi] = body.toString('utf8').split(`--${batas}`).slice(1, 3).map((bagian) => {
    const awal = bagian.indexOf('\r\n\r\n')
    return { kepala: bagian.slice(0, awal), isi: bagian.slice(awal + 4).replace(/\r\n$/, '') }
  })
  return { metadata: JSON.parse(metadata.isi), mimeType: /content-type: (\S+)/i.exec(isi.kepala)![1], isi: isi.isi }
}

const STATUS: Partial<Record<string, [number, string]>> = {
  TIDAK_DITEMUKAN: [404, 'notFound'],
  EMAIL_DITOLAK: [400, 'invalidSharingRequest'],
}

const keIzin = ({ id, type, role, email }: Awaited<ReturnType<FakeDrive['listPermissions']>>[number]) => ({ id, type, role, emailAddress: email })

async function jawab(drive: FakeDrive, req: IncomingMessage): Promise<Json | null> {
  const url = new URL(req.url!, 'http://tiruan')
  const query = url.searchParams
  const body = await bacaBody(req)
  const json = (): Json => (body.length > 0 ? JSON.parse(body.toString('utf8')) : {})
  // Akun robot masuk dengan JWT, akun kantor dengan refresh token.
  if (url.pathname === '/token') return { access_token: body.toString('utf8').includes('jwt-bearer') ? 'robot' : 'tiruan', expires_in: 3600, token_type: 'Bearer' }
  if (url.pathname === '/revoke') return {}

  const pengatur = req.headers.authorization === 'Bearer robot' ? drive.sebagaiRobot(EMAIL_ROBOT) : drive
  const unggah = url.pathname.startsWith('/upload/')
  const [, fileId, izin, permissionId] = url.pathname.replace('/upload', '').replace('/drive/v3/files', '').split('/')
  switch (`${req.method} ${izin ? 'izin' : fileId ? 'item' : 'daftar'}`) {
    case 'POST daftar': {
      const unggahan = unggah ? bacaMultipart(body, req.headers['content-type']!) : null
      const { name, parents, appProperties = {}, mimeType, shortcutDetails } = unggahan?.metadata ?? json()
      const parentId = parents?.[0]
      if (unggahan) return drive.uploadFile({ name, parentId, appProperties, mimeType: unggahan.mimeType, body: unggahan.isi })
      return mimeType === DRIVE_SHORTCUT_MIME_TYPE
        ? drive.createShortcut({ name, parentId, appProperties, targetId: shortcutDetails.targetId })
        : drive.createFolder({ name, parentId, appProperties })
    }
    case 'GET daftar': {
      const cari = /^'([^']+)' in parents and appProperties has \{ key='([^']+)' and value='([^']+)' \}/.exec(query.get('q') ?? '')
      if (cari) {
        const id = await drive.findChildByAppProperty({ parentId: cari[1], key: cari[2], value: cari[3] })
        return { files: id ? [{ id }] : [] }
      }
      return {
        files: (await drive.listAll()).map(({ md5, targetId, ...item }) => ({
          ...item, md5Checksum: md5 ?? undefined, shortcutDetails: targetId ? { targetId } : undefined,
        })),
      }
    }
    case 'GET item': {
      const item = (await drive.listAll()).find(({ id }) => id === fileId)
      if (!item) throw new DriveApiError('TIDAK_DITEMUKAN')
      return { id: item.id, trashed: item.trashed, parents: item.parents, webViewLink: await drive.getWebViewLink(fileId) }
    }
    case 'PATCH item': {
      if (unggah) await drive.updateFileContent({ fileId, mimeType: req.headers['content-type']!, body: body.toString('utf8') })
      else await drive.updateItem({ fileId, ...json(), parentId: query.get('addParents') ?? undefined })
      return { id: fileId }
    }
    case 'DELETE item':
      await drive.deleteFile(fileId)
      return null
    case 'GET izin':
      return { permissions: (await pengatur.listPermissions(fileId)).map(keIzin) }
    case 'POST izin':
      return pengatur.createPermission({ fileId, email: json().emailAddress, role: json().role })
    case 'DELETE izin':
      await pengatur.deletePermission({ fileId, permissionId: decodeURIComponent(permissionId) })
      return null
    default:
      throw new Error(`Permintaan belum ditiru: ${req.method} ${url.pathname}`)
  }
}

export async function nyalakanGoogleTiruan(): Promise<{ drive: FakeDrive; url: string; tutup: () => Promise<void> }> {
  const drive = new FakeDrive()
  const server: Server = createServer((req, res) => {
    jawab(drive, req).then(
      (isi) => {
        res.writeHead(isi ? 200 : 204, { 'Content-Type': 'application/json' })
        res.end(isi ? JSON.stringify(isi) : undefined)
      },
      (error: unknown) => {
        const galat = error instanceof DriveApiError ? error : null
        const kode = /^(\d+) (\w+)$/.exec(galat?.kode ?? '')
        const [status, reason] = kode ? [Number(kode[1]), kode[2]] : (galat && STATUS[galat.kategori]) || [500, 'backendError']
        if (status === 500) console.error('[google tiruan]', error)
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: { code: status, message: reason, errors: [{ reason }] } }))
      },
    )
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    drive,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    tutup: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections() }),
  }
}
