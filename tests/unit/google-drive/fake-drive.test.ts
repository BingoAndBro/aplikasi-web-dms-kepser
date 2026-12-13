import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'

import { DriveApiError } from '#/lib/google-drive/drive-errors'
import { FAKE_IZIN_PEMILIK, FakeDrive } from './helpers/fake-drive'

async function rejection(promise: Promise<unknown>): Promise<DriveApiError> {
  const error = await promise.then(() => null, (e: unknown) => e)
  expect(error).toBeInstanceOf(DriveApiError)
  return error as DriveApiError
}

describe('FakeDrive', () => {
  it('membuat folder dan file dengan id berurutan, mencatat panggilan, dan membaca isi stream', async () => {
    const drive = new FakeDrive()
    const root = await drive.createFolder({ name: 'DMS Kepser', appProperties: { dmsRoot: '1' } })
    const folder = await drive.createFolder({ name: 'Tautan', parentId: root.id, appProperties: { dmsTautanId: 't1' } })
    const file = await drive.uploadFile({
      parentId: folder.id,
      name: 'DAFTAR_ISI.txt',
      mimeType: 'text/plain',
      body: Readable.from([Buffer.from('baris 1\n'), 'baris 2']),
      appProperties: { dmsKunci: 'DAFTAR_ISI' },
    })

    expect([root.id, folder.id, file.id]).toEqual(['fake-1', 'fake-2', 'fake-3'])
    expect(drive.objects.get(file.id)).toMatchObject({
      name: 'DAFTAR_ISI.txt',
      parents: [folder.id],
      mimeType: 'text/plain',
      content: 'baris 1\nbaris 2',
      trashed: false,
      permissions: [],
    })
    expect(drive.calls.map((c) => c.method)).toEqual(['createFolder', 'createFolder', 'uploadFile'])
    expect(drive.listChildren(folder.id).map((o) => o.id)).toEqual([file.id])

    await drive.updateFileContent({ fileId: file.id, mimeType: 'text/plain', body: 'baru' })
    expect(drive.objects.get(file.id)?.content).toBe('baru')
  })

  it('mencari anak berdasarkan appProperty dan memberi webViewLink', async () => {
    const drive = new FakeDrive()
    const folder = await drive.createFolder({ name: 'Tautan', appProperties: {} })
    const file = await drive.uploadFile({
      parentId: folder.id, name: 'a.pdf', mimeType: 'application/pdf', body: 'x', appProperties: { dmsKunci: 'K1' },
    })

    await expect(drive.findChildByAppProperty({ parentId: folder.id, key: 'dmsKunci', value: 'K1' })).resolves.toBe(file.id)
    await expect(drive.findChildByAppProperty({ parentId: folder.id, key: 'dmsKunci', value: 'K2' })).resolves.toBeNull()

    await expect(drive.getWebViewLink(folder.id)).resolves.toBe(`https://drive.google.com/drive/folders/${folder.id}`)
    await expect(drive.fileExists(file.id)).resolves.toBe(true)
  })

  it('parentId yang tidak ada -> TIDAK_DITEMUKAN', async () => {
    const drive = new FakeDrive()
    expect((await rejection(drive.createFolder({ name: 'x', parentId: 'hilang', appProperties: {} }))).kategori)
      .toBe('TIDAK_DITEMUKAN')
    expect((await rejection(drive.uploadFile({
      parentId: 'hilang', name: 'a', mimeType: 'text/plain', body: 'x', appProperties: {},
    }))).kategori).toBe('TIDAK_DITEMUKAN')
  })

  it('deleteObject/deleteFile menghapus folder beserta turunannya; hapus kedua -> TIDAK_DITEMUKAN', async () => {
    const drive = new FakeDrive()
    const folder = await drive.createFolder({ name: 'Tautan', appProperties: {} })
    const sub = await drive.createFolder({ name: 'Sub', parentId: folder.id, appProperties: {} })
    const file = await drive.uploadFile({ parentId: sub.id, name: 'a', mimeType: 'text/plain', body: 'x', appProperties: {} })

    drive.deleteObject(folder.id)
    expect(drive.objects.size).toBe(0)
    await expect(drive.fileExists(file.id)).resolves.toBe(false)

    const other = await drive.createFolder({ name: 'Lain', appProperties: {} })
    await drive.deleteFile(other.id)
    expect((await rejection(drive.deleteFile(other.id))).kategori).toBe('TIDAK_DITEMUKAN')
  })

  it('failNext melempar sekali tanpa menyimpan objek', async () => {
    const drive = new FakeDrive()
    const folder = await drive.createFolder({ name: 'Tautan', appProperties: {} })
    drive.failNext('uploadFile', 'KUOTA_PENUH')
    const upload = () => drive.uploadFile({ parentId: folder.id, name: 'a', mimeType: 'text/plain', body: 'x', appProperties: {} })

    expect((await rejection(upload())).kategori).toBe('KUOTA_PENUH')
    expect(drive.listChildren(folder.id)).toHaveLength(0)
    await expect(upload()).resolves.toEqual({ id: 'fake-2' })
  })

  it('failNext dengan simpanObjek menyimpan objek lalu melempar (respons hilang)', async () => {
    const drive = new FakeDrive()
    const folder = await drive.createFolder({ name: 'Tautan', appProperties: {} })
    drive.failNext('uploadFile', 'SEMENTARA', { simpanObjek: true })

    const error = await rejection(drive.uploadFile({
      parentId: folder.id, name: 'a', mimeType: 'text/plain', body: 'x', appProperties: { dmsKunci: 'K1' },
    }))
    expect(error.kategori).toBe('SEMENTARA')
    expect(drive.listChildren(folder.id)).toHaveLength(1)
    await expect(drive.findChildByAppProperty({ parentId: folder.id, key: 'dmsKunci', value: 'K1' })).resolves.toBe('fake-2')
  })

  it('failWhen memakai predikat per panggilan sampai dihapus', async () => {
    const drive = new FakeDrive()
    const folder = await drive.createFolder({ name: 'Tautan', appProperties: {} })
    drive.failWhen((call) => (call.method === 'uploadFile' && (call.args[0] as { name: string }).name === 'b.pdf' ? 'PERMANEN' : null))

    await drive.uploadFile({ parentId: folder.id, name: 'a.pdf', mimeType: 'application/pdf', body: 'x', appProperties: {} })
    expect((await rejection(drive.uploadFile({
      parentId: folder.id, name: 'b.pdf', mimeType: 'application/pdf', body: 'x', appProperties: {},
    }))).kategori).toBe('PERMANEN')

    drive.failWhen(null)
    await drive.uploadFile({ parentId: folder.id, name: 'b.pdf', mimeType: 'application/pdf', body: 'x', appProperties: {} })
    expect(drive.listChildren(folder.id).map((o) => o.name)).toEqual(['a.pdf', 'b.pdf'])
  })

  it('izin folder diwarisi isinya, tidak ganda untuk email yang sama, dan bisa dicabut sekali', async () => {
    const drive = new FakeDrive()
    const folder = await drive.createFolder({ name: 'Arsip', appProperties: {} })
    const file = await drive.uploadFile({ parentId: folder.id, name: 'a', mimeType: 'text/plain', body: 'x', appProperties: {} })

    const izin = await drive.createPermission({ fileId: folder.id, email: 'pegawai@example.test' })
    await expect(drive.createPermission({ fileId: folder.id, email: 'pegawai@example.test' })).resolves.toEqual(izin)
    const pelihat = { id: izin.id, type: 'user', role: 'reader', email: 'pegawai@example.test' }
    await expect(drive.listPermissions(file.id)).resolves.toEqual([FAKE_IZIN_PEMILIK, pelihat])

    await drive.deletePermission({ fileId: folder.id, permissionId: izin.id })
    await expect(drive.listPermissions(file.id)).resolves.toEqual([FAKE_IZIN_PEMILIK])
    expect((await rejection(drive.deletePermission({ fileId: folder.id, permissionId: izin.id }))).kategori).toBe('TIDAK_DITEMUKAN')

    drive.emailDitolak.add('bukan-google@example.test')
    expect((await rejection(drive.createPermission({ fileId: folder.id, email: 'bukan-google@example.test' }))).kategori)
      .toBe('EMAIL_DITOLAK')
  })

  it('folder di Sampah menyembunyikan isinya sampai updateItem mengeluarkannya; nama dan induk bisa diganti', async () => {
    const drive = new FakeDrive()
    const asal = await drive.createFolder({ name: 'Asal', appProperties: {} })
    const tujuan = await drive.createFolder({ name: 'Tujuan', appProperties: {} })
    const file = await drive.uploadFile({
      parentId: asal.id, name: 'a', mimeType: 'text/plain', body: 'x', appProperties: { dmsKunci: 'K1' },
    })

    drive.objects.get(asal.id)!.trashed = true
    await expect(drive.fileExists(file.id)).resolves.toBe(false)
    await expect(drive.findChildByAppProperty({ parentId: asal.id, key: 'dmsKunci', value: 'K1' })).resolves.toBeNull()

    await drive.updateItem({ fileId: asal.id, trashed: false })
    await expect(drive.fileExists(file.id)).resolves.toBe(true)
    await drive.updateItem({ fileId: file.id, name: 'b', parentId: tujuan.id })
    expect(drive.objects.get(file.id)).toMatchObject({ name: 'b', parents: [tujuan.id] })
  })

  it('listAll memuat folder, file, dan shortcut, termasuk yang di Sampah', async () => {
    const drive = new FakeDrive()
    const folder = await drive.createFolder({ name: 'Arsip', appProperties: {} })
    const file = await drive.uploadFile({ parentId: folder.id, name: 'a', mimeType: 'text/plain', body: 'x', appProperties: { dmsKunci: 'K1' } })
    const pintasan = await drive.createShortcut({ name: 'Pintasan', parentId: folder.id, targetId: file.id, appProperties: {} })
    drive.objects.get(file.id)!.trashed = true

    const daftar = new Map((await drive.listAll()).map((item) => [item.id, item]))
    expect([...daftar.keys()]).toEqual([folder.id, file.id, pintasan.id])
    expect(daftar.get(folder.id)).toMatchObject({ trashed: false, md5: null, targetId: null, permissionIds: [FAKE_IZIN_PEMILIK.id] })
    expect(daftar.get(file.id)).toMatchObject({ trashed: true, md5: '9dd4e461268c8034f5c8564e155c67a6', appProperties: { dmsKunci: 'K1' } })
    expect(daftar.get(pintasan.id)).toMatchObject({ trashed: false, md5: null, targetId: file.id })
  })

  it('revokeToken menandai revoked', async () => {
    const drive = new FakeDrive()
    expect(drive.revoked).toBe(false)
    await drive.revokeToken()
    expect(drive.revoked).toBe(true)
  })
})
