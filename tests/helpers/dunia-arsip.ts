/**
 * Dunia kecil untuk tes arsip Google Drive: PostgreSQL asli, folder penyimpanan sementara, dan
 * FakeDrive. Semua baris uji dibuat di transaksi yang di-ROLLBACK (executor = tx; transaksi di
 * dalam kode menjadi savepoint). Hanya untuk `pnpm test:integration`.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { and, asc, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest'

import * as client from '#/db/client'
import * as app from '#/db/schema/app'
import * as arsipSchema from '#/db/schema/arsip'
import * as auth from '#/db/schema/auth'
import * as dokumenSchema from '#/db/schema/dokumen'
import * as master from '#/db/schema/master'
import { tambahEmailTautan } from '#/lib/google-drive/email-tautan'
import { buatHandlerHapusTautan } from '#/lib/google-drive/hapus-tautan'
import * as jobs from '#/lib/google-drive/jobs'
import { buatHandlerPeriksaArsip, pastikanJadwalPemeriksaan } from '#/lib/google-drive/periksa-arsip'
import type { RobotDrive } from '#/lib/google-drive/robot'
import { runDriveRunnerOnce, type DriveRunnerDeps } from '#/lib/google-drive/runner'
import { buatHandlerSinkronDokumen, tandaiArsipGagal } from '#/lib/google-drive/sinkron-dokumen'
import { buatHandlerSinkronFolder } from '#/lib/google-drive/sinkron-folder'
import { buatHandlerSinkronIzin } from '#/lib/google-drive/sinkron-izin'
import { buatHandlerSinkronTautan } from '#/lib/google-drive/sinkron-tautan'
import { antrekanIzinAkar, tandaiDokumenBerubah } from '#/lib/google-drive/tandai-perubahan'
import { buatTautanDrive } from '#/lib/google-drive/tautan-arsip'
import { tandaiTautanGagal } from '#/lib/google-drive/tautan-drive-repository'
import { revokeTautanByPengelola } from '#/lib/laporan/tautan-repository'
import { FakeDrive } from '../unit/google-drive/helpers/fake-drive'

type Tx = Parameters<Parameters<(typeof client)['db']['transaction']>[0]>[0]

export const MULAI = new Date('2026-12-13T03:00:00.000Z')
const MENIT = 60_000

/** Pengguna pertama di basis data sementara. */
export let userId: string
export const EMAIL_ROBOT = 'robot@proyek-uji.iam.gserviceaccount.com'
export const IZIN_ROBOT = { id: `izin-${EMAIL_ROBOT}`, type: 'user', role: 'writer', email: EMAIL_ROBOT }
/** Pengguna itu sebagai pengelola tautannya sendiri. */
export const pegawaiIni = () => ({ userId, roles: ['PEGAWAI'] })
let akarStorage: string
let akarLama: string | undefined

class Rollback extends Error {}

/** Panggil sekali di tiap file tes. */
export function pasangDunia() {
  beforeAll(async () => {
    userId = (await client.pool.query<{ id: string }>('select id from auth.users order by created_at limit 1')).rows[0].id
  })
  afterAll(async () => {
    await client.pool.end()
  })
  beforeEach(async () => {
    akarLama = process.env.DMS_LOCAL_STORAGE_ROOT
    akarStorage = await mkdtemp(path.join(tmpdir(), 'dms-arsip-'))
    process.env.DMS_LOCAL_STORAGE_ROOT = akarStorage
  })
  afterEach(async () => {
    if (akarLama === undefined) delete process.env.DMS_LOCAL_STORAGE_ROOT
    else process.env.DMS_LOCAL_STORAGE_ROOT = akarLama
    await rm(akarStorage, { recursive: true, force: true })
  })
}

type Lampiran = { nama: string; url: string; kelengkapan_id: string; uploaded_at: string }
type NilaiDokumen = Partial<(typeof dokumenSchema)['dokumenTransaksi']['$inferInsert']>

export class Dunia {
  readonly drive = new FakeDrive()
  /** null: kunci akun robot belum dipasang di server. */
  robot: RobotDrive | null = { email: EMAIL_ROBOT, drive: this.drive.sebagaiRobot(EMAIL_ROBOT) }
  sekarang = MULAI
  akunId = ''
  /** Runner asli menjamin akun AKTIF punya jadwal pemeriksaan; kebanyakan tes tidak membutuhkannya. */
  jadwalOtomatis = false
  readonly fungsiId = randomUUID()
  readonly kegiatanId = randomUUID()
  readonly namaFungsi = `Sosial ${this.fungsiId.slice(0, 8)}`
  constructor(readonly tx: Tx) {}

  async siapkan(tanpaAkun: boolean) {
    await this.tx.insert(master.masterFungsi).values({ id: this.fungsiId, nama: this.namaFungsi })
    await this.tx.insert(master.masterKegiatan).values({ id: this.kegiatanId, fungsiId: this.fungsiId, nama: 'Susenas' })
    if (!tanpaAkun) this.akunId = await this.akun('AKTIF')
  }

  async akun(status: 'AKTIF' | 'NONAKTIF' | 'DIPUTUS') {
    const [akun] = await this.tx.insert(app.googleDriveAkun).values({
      email: `${randomUUID()}@example.test`, status, refreshTokenEnc: status === 'DIPUTUS' ? null : 'v1:x', dihubungkanOleh: userId,
    }).returning({ id: app.googleDriveAkun.id })
    if (status === 'AKTIF') {
      const { id } = await this.drive.createFolder({ name: 'DMS Kepser', appProperties: {} })
      this.drive.objects.get(id)!.permissions.push({ ...IZIN_ROBOT })
      await this.tx.insert(app.driveFolder).values({
        akunId: akun.id, kunci: 'AKAR', nama: 'DMS Kepser', driveId: id, url: 'https://drive.google.com/akar',
      })
    }
    return akun.id
  }

  async tulisFile(url: string, isi: string) {
    const tujuan = path.join(akarStorage, ...url.split('/'))
    await mkdir(path.dirname(tujuan), { recursive: true })
    await writeFile(tujuan, isi)
  }

  async lampiran(nama: string, isi: string | null = `isi ${nama}`): Promise<Lampiran> {
    const url = `${userId}/${randomUUID()}/${randomUUID()}.pdf`
    if (isi !== null) await this.tulisFile(url, isi)
    return { nama, url, kelengkapan_id: `user-custom-${randomUUID()}`, uploaded_at: MULAI.toISOString() }
  }

  async dokumen(lampiranUrls: Lampiran[], nilai: NilaiDokumen = {}) {
    const [row] = await this.tx.insert(dokumenSchema.dokumenTransaksi).values({
      judul: 'Translok 2026 Budi', fungsiId: this.fungsiId, kegiatanJenisId: this.kegiatanId, status: 'COMPLETED',
      tahun: 2026, tanggal: '2026-02-10', createdBy: userId, lampiranUrls, updatedAt: this.sekarang, ...nilai,
    }).returning({ id: dokumenSchema.dokumenTransaksi.id })
    return row.id
  }

  /** Pegawai yang emailnya sudah dikonfirmasi, kecuali `email` null. */
  async pegawai(email: string | null, { aktif = true, peran = 'PEGAWAI' } = {}) {
    const username = `u${randomUUID().slice(0, 12)}`
    const [user] = await this.tx.insert(auth.users)
      .values({ username, passwordHash: 'x', email, isActive: aktif }).returning({ id: auth.users.id })
    const [role] = await this.tx.select({ id: auth.roles.id }).from(auth.roles).where(eq(auth.roles.nama, peran))
    await this.tx.insert(auth.userRoles).values({ userId: user.id, roleId: role.id })
    if (email) await this.tx.insert(app.driveAksesPegawai).values({ userId: user.id, email })
    return user.id
  }

  /** Menyamakan Pelihat folder akar lewat antrean dan runner. */
  async samakanIzin() {
    await antrekanIzinAkar(this.tx, { prioritas: 0, now: this.sekarang })
    return this.jalankan()
  }

  async izin(kunci = 'AKAR') {
    const folder = await this.folder(kunci)
    return this.tx.select({
      email: app.driveIzin.email, status: app.driveIzin.status, permissionId: app.driveIzin.permissionId,
    }).from(app.driveIzin).where(eq(app.driveIzin.folderId, folder.id)).orderBy(asc(app.driveIzin.email))
  }

  /** Yang bisa membuka folder di Drive, selain pemilik dan akun robot. */
  async pelihatDiDrive(kunci = 'AKAR') {
    const folder = await this.folder(kunci)
    return this.drive.permissionsOf(folder.driveId!).filter(izin => izin.role !== 'owner' && izin.email !== EMAIL_ROBOT).map(izin => izin.email ?? izin.type).sort()
  }

  private idKomponen: string | null = null

  async komponen() {
    if (this.idKomponen) return this.idKomponen
    const [row] = await this.tx.insert(master.masterKomponen)
      .values({ kegiatanId: this.kegiatanId, nama: 'Komponen' }).returning({ id: master.masterKomponen.id })
    return this.idKomponen = row.id
  }

  private idKlasifikasi: string | null = null

  /** Cara pembayaran berkas dan dokumen Kasubag di dunia ini. */
  async klasifikasi() {
    if (this.idKlasifikasi) return this.idKlasifikasi
    const [row] = await this.tx.insert(arsipSchema.masterKlasifikasiArsip)
      .values({ kode: randomUUID(), nama: `LS ${randomUUID()}` }).returning({ id: arsipSchema.masterKlasifikasiArsip.id })
    return this.idKlasifikasi = row.id
  }

  /** Berkas LS yang masih terbuka. */
  async berkas(tahunAnggaran = 2026) {
    const [row] = await this.tx.insert(arsipSchema.berkasArsip).values({
      klasifikasiId: await this.klasifikasi(), klasifikasiNamaSnapshot: 'LS', tahunAnggaran, createdBy: userId,
    }).returning({ id: arsipSchema.berkasArsip.id })
    return row.id
  }

  async ubahBerkas(id: string, status: 'AKTIF' | 'USUL_MUSNAH' | 'DIMUSNAHKAN') {
    await this.tx.update(arsipSchema.berkasArsip).set({
      statusBerkas: 'CLOSED', statusArsip: status, nomorSpm: '00123', closedBy: userId, closedAt: this.sekarang,
    }).where(eq(arsipSchema.berkasArsip.id, id))
  }

  /** Dokumen Kasubag dengan satu lampiran. */
  async manual(nama: string) {
    const file = await this.lampiran(nama)
    const [row] = await this.tx.insert(arsipSchema.manualArsip).values({
      nama, tanggal: '2026-02-11', keterangan: '-', fungsiId: this.fungsiId, kegiatanId: this.kegiatanId,
      komponenId: await this.komponen(), klasifikasiId: await this.klasifikasi(), createdBy: userId,
    }).returning({ id: arsipSchema.manualArsip.id })
    const [attachment] = await this.tx.insert(arsipSchema.manualArsipAttachment).values({
      manualArsipId: row.id, logicalPath: file.url, originalFilename: 'scan.pdf', judulLampiran: nama,
      contentType: 'application/pdf', sizeBytes: 10, createdBy: userId,
    }).returning({ id: arsipSchema.manualArsipAttachment.id })
    return { id: row.id, attachmentId: attachment.id }
  }

  /** Langsung ke tabelnya, tanpa lewat layanan: tidak memicu apa pun. */
  async isiBerkas(berkasId: string, ...isi: ({ dokumenId: string } | { manualArsipId: string })[]) {
    await this.tx.insert(arsipSchema.berkasArsipItem).values(isi.map(item => ({
      berkasId, sourceType: 'dokumenId' in item ? 'WORKFLOW' as const : 'MANUAL' as const, addedBy: userId, ...item,
    })))
  }

  async ubah(id: string, nilai: NilaiDokumen) {
    await this.tx.update(dokumenSchema.dokumenTransaksi).set({ updatedAt: this.sekarang, ...nilai }).where(eq(dokumenSchema.dokumenTransaksi.id, id))
  }

  tandai(...dokumenIds: string[]) {
    return tandaiDokumenBerubah(this.tx, { dokumenIds, now: this.sekarang })
  }

  deps(): DriveRunnerDeps {
    const sambungan = { executor: this.tx, driveUntuk: async () => this.drive, robot: () => this.robot }
    return {
      isConfigured: () => true,
      jobs: {
        claim: ({ now }) => jobs.claimNextDriveJob({ now, executor: this.tx }),
        complete: (id, input) => jobs.completeDriveJob(id, { ...input, executor: this.tx }),
        fail: (id, input) => jobs.failDriveJob(id, { ...input, executor: this.tx }),
        nextScheduledAt: () => jobs.nextScheduledAt({ executor: this.tx }),
      },
      handlers: {
        SINKRON_DOKUMEN: buatHandlerSinkronDokumen(sambungan),
        SINKRON_FOLDER: buatHandlerSinkronFolder(sambungan),
        SINKRON_IZIN: buatHandlerSinkronIzin(sambungan),
        SINKRON_TAUTAN: buatHandlerSinkronTautan(sambungan),
        HAPUS_TAUTAN: buatHandlerHapusTautan(sambungan),
        PERIKSA_ARSIP: buatHandlerPeriksaArsip(sambungan),
      },
      pastikanJadwalPemeriksaan: async now => (this.jadwalOtomatis ? pastikanJadwalPemeriksaan({ now, executor: this.tx }) : false),
      tandaiPerluHubungUlang: async () => undefined,
      tandaiTautanGagal: id => tandaiTautanGagal(id, this.tx),
      tandaiArsipGagal: id => tandaiArsipGagal(id, this.tx),
    }
  }

  jalankan() {
    return runDriveRunnerOnce({ now: () => this.sekarang, deps: this.deps(), anggaranMs: 60 * MENIT })
  }

  /** "Periksa sekarang": satu pemeriksaan beserta semua pekerjaan yang dihasilkannya. */
  async periksa() {
    await jobs.enqueueDriveJob(this.tx, { jenis: 'PERIKSA_ARSIP', akunId: this.akunId, targetId: this.akunId, now: this.sekarang })
    return this.jalankan()
  }

  /** Tautan DRIVE buatan `userId`, lewat layanan yang sama dengan rutenya. */
  async buatTautan(dokumenIds: string[], { judul = 'Laporan TW 1', emailLuar = [] as string[], manualArsipIds = [] as string[] } = {}) {
    const tautan = await buatTautanDrive({
      token: randomUUID(), sumber: 'LAPORAN_SAYA', judul, keterangan: null, dokumenIds, manualArsipIds, createdBy: userId, emailLuar, now: this.sekarang,
    }, this.tx)
    return tautan.id
  }

  tambahEmail(tautanId: string, email: string) {
    return tambahEmailTautan({ tautanId, oleh: pegawaiIni(), email, now: this.sekarang }, this.tx)
  }

  cabutTautan(tautanId: string) {
    return revokeTautanByPengelola(tautanId, pegawaiIni(), this.tx, this.sekarang)
  }

  async tautan(id: string) {
    const [row] = await this.tx.select().from(app.laporanTautan).where(eq(app.laporanTautan.id, id))
    return row
  }

  items(tautanId: string) {
    return this.tx.select().from(app.laporanTautanItem)
      .where(eq(app.laporanTautanItem.tautanId, tautanId)).orderBy(asc(app.laporanTautanItem.urutan))
  }

  async dataAkun() {
    const [row] = await this.tx.select().from(app.googleDriveAkun).where(eq(app.googleDriveAkun.id, this.akunId))
    return row
  }

  majuMenit(menit: number) {
    this.sekarang = new Date(this.sekarang.getTime() + menit * MENIT)
  }

  /** Semua path di Drive, terurut. */
  isiDrive() {
    const pathDrive = (id: string): string => {
      const objek = this.drive.objects.get(id)!
      return objek.parents[0] ? `${pathDrive(objek.parents[0])}/${objek.name}` : objek.name
    }
    return [...this.drive.objects.keys()].map(pathDrive).sort()
  }

  async arsip(sumberId: string, akunId = this.akunId) {
    const [row] = await this.tx.select().from(app.driveArsipDokumen)
      .where(and(eq(app.driveArsipDokumen.sumberId, sumberId), eq(app.driveArsipDokumen.akunId, akunId)))
    return row
  }

  files(arsipId: string) {
    return this.tx.select().from(app.driveArsipFile)
      .where(eq(app.driveArsipFile.arsipDokumenId, arsipId)).orderBy(asc(app.driveArsipFile.namaFile))
  }

  antrean() {
    return this.tx.select({
      jenis: app.driveJob.jenis, akunId: app.driveJob.akunId, targetId: app.driveJob.targetId, prioritas: app.driveJob.prioritas,
    }).from(app.driveJob).where(eq(app.driveJob.status, 'MENUNGGU'))
  }

  async folder(kunci: string) {
    const [row] = await this.tx.select().from(app.driveFolder)
      .where(and(eq(app.driveFolder.kunci, kunci), eq(app.driveFolder.akunId, this.akunId)))
    return row
  }

  unggahan() {
    return this.drive.calls.filter(call => call.method === 'uploadFile')
  }

  async nonaktifkanAkun() {
    await this.tx.update(app.googleDriveAkun).set({ status: 'NONAKTIF' }).where(eq(app.googleDriveAkun.id, this.akunId))
  }

  get folderPeriode() {
    return `DMS Kepser/Arsip/${this.namaFungsi}/Susenas/2026 Triwulan 1`
  }

  isiFolderPeriode() {
    return this.isiDrive().filter(item => item.startsWith(`${this.folderPeriode}/`))
  }
}

export async function uji(run: (d: Dunia) => Promise<void>, { tanpaAkun = false } = {}) {
  await client.db.transaction(async (tx) => {
    await tx.delete(app.driveJob)
    await tx.update(app.googleDriveAkun).set({ status: 'NONAKTIF' }).where(eq(app.googleDriveAkun.status, 'AKTIF'))
    const dunia = new Dunia(tx)
    await dunia.siapkan(tanpaAkun)
    await run(dunia)
    throw new Rollback()
  }).catch((error: unknown) => {
    // Galat lain dilempar apa adanya supaya tes yang gagal menunjuk baris yang benar.
    if (!(error instanceof Rollback)) throw error
  })
}
