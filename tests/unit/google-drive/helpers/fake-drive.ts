// Google Drive in-memory untuk tes (pengganti DriveClient asli). Menyimpan
// folder/file, mencatat setiap panggilan, dan bisa dijadwalkan gagal per
// metode -- termasuk mode "respons hilang" (objek tersimpan, lalu metode
// melempar SEMENTARA) untuk menguji idempotensi unggah ulang.
import { createHash } from 'node:crypto'

import type { DriveGalatKategori } from '#/db/schema/app/drive-job'
import { DRIVE_FOLDER_MIME_TYPE, DRIVE_SHORTCUT_MIME_TYPE } from '#/lib/google-drive/config'
import type {
  IzinClient,
  DriveAppProperties,
  DriveClient,
  DriveItem,
  DrivePermission,
  DriveUploadBody,
} from '#/lib/google-drive/drive-client'
import { DriveApiError } from '#/lib/google-drive/drive-errors'

export type FakeDriveMethod = keyof DriveClient

export type FakeDriveObject = {
  id: string
  name: string
  parents: string[]
  appProperties: DriveAppProperties
  mimeType: string
  /** Isi file sebagai string; null untuk folder dan shortcut. */
  content: string | null
  /** Dibuang ke Sampah secara langsung; turunannya ikut terbaca di Sampah. */
  trashed: boolean
  targetId: string | null
  /** Izin yang diberikan langsung di objek ini, selain pemilik. Turunan mewarisinya. */
  permissions: DrivePermission[]
}

/** Seperti Google: setiap objek selalu punya izin pemilik. */
export const FAKE_IZIN_PEMILIK: DrivePermission = { id: 'izin-pemilik', type: 'user', role: 'owner', email: 'arsip@example.test' }

export type FakeDriveCall = { method: FakeDriveMethod; args: unknown[] }

/**
 * Batas Google yang terbukti dengan akun nyata (14 Des 2026): dengan scope drive.file, akun kantor tidak bisa memberi
 * atau mencabut izin folder yang punya lima tingkat folder atau yang isinya banyak (5 dokumen boleh, 50 ditolak),
 * walau semua isinya buatan DMS. Akun robot (`sebagaiRobot`) tidak terkena batas ini.
 */
const MAKS_TINGKAT_FOLDER = 4
const MAKS_ISI = 30

type ScheduledFailure = { kategori: DriveGalatKategori; simpanObjek: boolean }
type FailurePredicate = (call: FakeDriveCall) => DriveGalatKategori | null | undefined

async function readBody(body: DriveUploadBody): Promise<string> {
  if (typeof body === 'string') return body
  const chunks: Buffer[] = []
  for await (const chunk of body as AsyncIterable<Buffer | string>) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export class FakeDrive implements DriveClient {
  readonly objects = new Map<string, FakeDriveObject>()
  readonly calls: FakeDriveCall[] = []
  revoked = false
  /** Email yang ditolak Google (bukan akun Google). */
  readonly emailDitolak = new Set<string>()

  private nextId = 1
  private readonly scheduled = new Map<FakeDriveMethod, ScheduledFailure[]>()
  private predicate: FailurePredicate | null = null

  /** Panggilan berikutnya ke `method` gagal dengan `kategori` (sekali). */
  failNext(method: FakeDriveMethod, kategori: DriveGalatKategori, opts: { simpanObjek?: boolean } = {}): void {
    const queue = this.scheduled.get(method) ?? []
    queue.push({ kategori, simpanObjek: opts.simpanObjek ?? false })
    this.scheduled.set(method, queue)
  }

  /** Setiap panggilan yang membuat predikat mengembalikan kategori akan gagal; `null` menghapus predikat. */
  failWhen(predicate: FailurePredicate | null): void {
    this.predicate = predicate
  }

  /** Simulasi pengguna menghapus objek langsung di Drive (beserta turunannya). */
  deleteObject(id: string): void {
    for (const child of this.listChildren(id)) this.deleteObject(child.id)
    this.objects.delete(id)
  }

  /** `root` = langsung di Drive Saya. */
  listChildren(parentId: string): FakeDriveObject[] {
    if (parentId === 'root') return [...this.objects.values()].filter((o) => o.parents.length === 0)
    return [...this.objects.values()].filter((o) => o.parents.includes(parentId))
  }

  /** Izin pemilik, izin warisan, lalu izin langsung. */
  permissionsOf(id: string): DrivePermission[] {
    const izin = new Map([[FAKE_IZIN_PEMILIK.id, FAKE_IZIN_PEMILIK]])
    for (const object of [...this.ancestorsOf(id), this.requireObject(id)]) {
      for (const item of object.permissions) izin.set(item.id, item)
    }
    return [...izin.values()]
  }

  async createFolder(input: { name: string; parentId?: string; appProperties: DriveAppProperties }) {
    return this.run('createFolder', [input], () => {
      if (input.parentId) this.requireObject(input.parentId)
      return { id: this.store({ ...input, mimeType: DRIVE_FOLDER_MIME_TYPE, content: null }) }
    })
  }

  async fileExists(fileId: string) {
    return this.run('fileExists', [fileId], () => this.objects.has(fileId) && !this.isTrashed(fileId))
  }

  async findChildByAppProperty(input: { parentId: string; key: string; value: string }) {
    return this.run('findChildByAppProperty', [input], () => {
      const found = this.listChildren(input.parentId)
        .find((o) => o.appProperties[input.key] === input.value && !this.isTrashed(o.id))
      return found?.id ?? null
    })
  }

  async uploadFile(input: {
    parentId: string
    name: string
    mimeType: string
    body: DriveUploadBody
    appProperties: DriveAppProperties
  }) {
    const content = await readBody(input.body)
    return this.run('uploadFile', [input], () => {
      this.requireObject(input.parentId)
      return { id: this.store({ ...input, content }) }
    })
  }

  async updateFileContent(input: { fileId: string; mimeType: string; body: DriveUploadBody }) {
    const content = await readBody(input.body)
    return this.run('updateFileContent', [input], () => {
      const object = this.requireObject(input.fileId)
      object.content = content
      object.mimeType = input.mimeType
    })
  }

  async updateItem(input: { fileId: string; name?: string; parentId?: string; trashed?: false }) {
    return this.run('updateItem', [input], () => {
      const object = this.requireObject(input.fileId)
      if (input.parentId !== undefined) {
        this.requireObject(input.parentId)
        object.parents = [input.parentId]
      }
      if (input.name !== undefined) object.name = input.name
      if (input.trashed === false) object.trashed = false
    })
  }

  async createShortcut(input: { name: string; parentId: string; targetId: string; appProperties: DriveAppProperties }) {
    return this.run('createShortcut', [input], () => {
      this.requireObject(input.parentId)
      this.requireObject(input.targetId)
      return { id: this.store({ ...input, mimeType: DRIVE_SHORTCUT_MIME_TYPE, content: null }) }
    })
  }

  async createPermission(input: { fileId: string; email: string; role?: 'reader' | 'writer' }) {
    return this.run('createPermission', [input], () => {
      const object = this.requireObject(input.fileId)
      if (!this.olehRobot) this.tolakIsiBanyak(input.fileId)
      if (this.emailDitolak.has(input.email)) throw new DriveApiError('EMAIL_DITOLAK')
      const id = `izin-${input.email}`
      if (!object.permissions.some((izin) => izin.id === id)) {
        object.permissions.push({ id, type: 'user', role: input.role ?? 'reader', email: input.email })
      }
      return { id }
    })
  }

  async listPermissions(fileId: string) {
    return this.run('listPermissions', [fileId], () => this.permissionsOf(fileId).map((izin) => ({ ...izin })))
  }

  async deletePermission(input: { fileId: string; permissionId: string }) {
    return this.run('deletePermission', [input], () => {
      const object = this.requireObject(input.fileId)
      if (!this.olehRobot) this.tolakIsiBanyak(input.fileId)
      const sisa = object.permissions.filter((izin) => izin.id !== input.permissionId)
      if (sisa.length === object.permissions.length) throw new DriveApiError('TIDAK_DITEMUKAN')
      object.permissions = sisa
    })
  }

  async listAll(): Promise<DriveItem[]> {
    return this.run('listAll', [], () => [...this.objects.values()].map((o) => ({
      id: o.id,
      name: o.name,
      mimeType: o.mimeType,
      parents: [...o.parents],
      trashed: this.isTrashed(o.id),
      explicitlyTrashed: o.trashed,
      md5: o.content === null ? null : createHash('md5').update(o.content).digest('hex'),
      targetId: o.targetId,
      permissionIds: this.permissionsOf(o.id).map((izin) => izin.id),
      appProperties: { ...o.appProperties },
    })))
  }

  async getWebViewLink(fileId: string) {
    return this.run('getWebViewLink', [fileId], () => {
      const object = this.requireObject(fileId)
      return object.mimeType === DRIVE_FOLDER_MIME_TYPE
        ? `https://drive.google.com/drive/folders/${object.id}`
        : `https://drive.google.com/file/d/${object.id}/view`
    })
  }

  async deleteFile(fileId: string) {
    return this.run('deleteFile', [fileId], () => {
      this.requireObject(fileId)
      this.deleteObject(fileId)
    })
  }

  async revokeToken() {
    return this.run('revokeToken', [], () => {
      this.revoked = true
    })
  }

  /** Akun robot: hanya menjangkau objek yang ia Editor-nya, langsung atau lewat folder di atasnya. */
  sebagaiRobot(email: string): IzinClient {
    const bertindak = <A extends unknown[], T>(fileIdDari: (...args: A) => string, aksi: (...args: A) => Promise<T>) =>
      async (...args: A): Promise<T> => {
        const fileId = fileIdDari(...args)
        const izin = this.objects.has(fileId) ? this.permissionsOf(fileId).find((item) => item.email === email) : undefined
        if (!izin) throw new DriveApiError('TIDAK_DITEMUKAN')
        if (izin.role !== 'writer') throw new DriveApiError('PERMANEN', undefined, '403 insufficientFilePermissions')
        this.olehRobot = true
        try {
          // Efeknya sinkron, jadi penandanya tidak bocor ke panggilan akun kantor.
          return aksi(...args)
        } finally {
          this.olehRobot = false
        }
      }
    return {
      createPermission: bertindak((input) => input.fileId, (input) => this.createPermission(input)),
      listPermissions: bertindak((fileId) => fileId, (fileId) => this.listPermissions(fileId)),
      deletePermission: bertindak((input) => input.fileId, (input) => this.deletePermission(input)),
    }
  }

  private olehRobot = false

  private tolakIsiBanyak(id: string): void {
    const ukur = (parentId: string): { tingkat: number; isi: number } => this.listChildren(parentId).reduce((total, anak) => {
      const dalam = ukur(anak.id)
      const tingkat = anak.mimeType === DRIVE_FOLDER_MIME_TYPE ? dalam.tingkat + 1 : 0
      return { tingkat: Math.max(total.tingkat, tingkat), isi: total.isi + dalam.isi + 1 }
    }, { tingkat: 0, isi: 0 })
    const { tingkat, isi } = ukur(id)
    if (tingkat > MAKS_TINGKAT_FOLDER || isi > MAKS_ISI) throw new DriveApiError('PERMANEN', undefined, '403 appNotAuthorizedToChild')
  }

  private run<T>(method: FakeDriveMethod, args: unknown[], effect: () => T): T {
    const call = { method, args }
    this.calls.push(call)

    const scheduled = this.scheduled.get(method)?.shift()
    const kategori = scheduled?.kategori ?? this.predicate?.(call) ?? null
    if (!kategori) return effect()

    if (scheduled?.simpanObjek) effect()
    throw new DriveApiError(kategori)
  }

  private store(input: {
    name: string
    parentId?: string
    appProperties: DriveAppProperties
    mimeType: string
    content: string | null
    targetId?: string
  }): string {
    const id = `fake-${this.nextId++}`
    this.objects.set(id, {
      id,
      name: input.name,
      parents: input.parentId ? [input.parentId] : [],
      appProperties: { ...input.appProperties },
      mimeType: input.mimeType,
      content: input.content,
      trashed: false,
      targetId: input.targetId ?? null,
      permissions: [],
    })
    return id
  }

  private ancestorsOf(id: string): FakeDriveObject[] {
    return (this.objects.get(id)?.parents ?? []).flatMap((parentId) => {
      const parent = this.objects.get(parentId)
      return parent ? [...this.ancestorsOf(parentId), parent] : []
    })
  }

  private isTrashed(id: string): boolean {
    return this.requireObject(id).trashed || this.ancestorsOf(id).some((o) => o.trashed)
  }

  private requireObject(id: string): FakeDriveObject {
    const object = this.objects.get(id)
    if (!object) throw new DriveApiError('TIDAK_DITEMUKAN')
    return object
  }
}
