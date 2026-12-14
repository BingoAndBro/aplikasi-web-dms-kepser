// Integration test tautan berkas arsip (Spec C) lewat rute API aslinya dan PostgreSQL asli: hak, isi yang
// mengikuti berkas, dan file yang dilayani. Semua baris uji di-ROLLBACK, kecuali tes dua koneksi.
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const holder = vi.hoisted(() => ({ tx: null as unknown, sesi: null as unknown }))
vi.mock('#/db/client', async asli => (await import('../helpers/rute')).dbDari(holder, await asli()))
vi.mock('#/lib/auth/local-server-auth', async asli => (await import('../helpers/rute')).sesiDari(holder, await asli()))
vi.mock('#/lib/google-drive/runner', async asli => ({ ...await asli<object>(), triggerDriveRunner: vi.fn() }))

import * as client from '#/db/client'
import * as app from '#/db/schema/app'
import * as arsip from '#/db/schema/arsip'
import { resetAnonymousZipThrottleForTest } from '#/lib/laporan/tautan'
import { buatTautanBerkas } from '#/lib/laporan/tautan-berkas'
import { listTautanAktif } from '#/lib/laporan/tautan-repository'
import type { TautanBerkasResponse, TautanDetailResponse, TautanListItem } from '#/lib/laporan/tautan-shared'
import { pasangDunia, uji, userId, type Dunia } from '../helpers/dunia-arsip'
import { panggilRute, sesi } from '../helpers/rute'

pasangDunia()
beforeEach(() => {
  holder.sesi = null
  resetAnonymousZipThrottleForTest()
})

const KASUBAG = 'KEPALA_SUB_BAGIAN_UMUM'
const masuk = (id: string, ...peran: string[]) => { holder.sesi = sesi(id, ...peran) }
const keluar = () => { holder.sesi = null }

const ujiRute = (run: (d: Dunia) => Promise<void>) => uji(async (d) => {
  holder.tx = d.tx
  try {
    await run(d)
  } finally {
    holder.tx = null
  }
}, { tanpaAkun: true })

const daftar = (id: string) => panggilRute(import('#/routes/api/kasubag/berkas/$id/tautan'), 'GET', { params: { id } })
const buat = (id: string, akses: string, lain: { origin?: string } = {}) =>
  panggilRute(import('#/routes/api/kasubag/berkas/$id/tautan'), 'POST', { params: { id }, body: { akses }, ...lain })
const cabut = (id: string) => panggilRute(import('#/routes/api/laporan/tautan.$id.revoke'), 'POST', { params: { id } })
const halaman = (token: string, query = '') => panggilRute(import('#/routes/api/tautan.$token'), 'GET', { params: { token }, query })
const pratinjau = (token: string, dokumenId: string) => panggilRute(
  import('#/routes/api/tautan.$token.dokumen.$dokumenId.preview.$lampiranIndex'), 'GET', { params: { token, dokumenId, lampiranIndex: '0' } })
const unduhManual = (token: string, manualArsipId: string, attachmentId: string) => panggilRute(
  import('#/routes/api/tautan.$token.manual-arsip.$manualArsipId.attachments.$attachmentId.download'), 'GET',
  { params: { token, manualArsipId, attachmentId } })
const zip = (token: string, mode: string, body?: unknown) => panggilRute(
  import('#/routes/api/tautan.$token.export-zip'), 'POST', { params: { token }, query: `?mode=${mode}`, body })

/** Kasubag membagikan berkas; mengembalikan token dari alamatnya. */
async function bagikan(berkasId: string, akses = 'PUBLIK') {
  masuk(userId, KASUBAG)
  const jawaban = await buat(berkasId, akses)
  expect(jawaban.status).toBe(201)
  const { tautan } = await jawaban.json() as { tautan: TautanListItem }
  return { id: tautan.id, token: tautan.path!.split('/').pop()!, tautan }
}

const isi = async (token: string, query = '') => await (await halaman(token, query)).json() as TautanDetailResponse

const riwayatBerkas = (d: Dunia, berkasId: string) => d.tx
  .select({ kejadian: arsip.berkasArsipActivity.eventType, catatan: arsip.berkasArsipActivity.catatan, oleh: arsip.berkasArsipActivity.actorUserId })
  .from(arsip.berkasArsipActivity).where(eq(arsip.berkasArsipActivity.berkasId, berkasId))

describe('basis data', () => {
  it('berkas_id hanya dan selalu untuk sumber BERKAS; satu aktif per jenis akses; berkasnya tidak bisa dihapus', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const simpan = (nilai: Partial<app.NewLaporanTautan>) => d.tx.transaction(tx => tx.insert(app.laporanTautan).values({
        token: randomUUID(), sumber: 'BERKAS', judul: 'x', createdBy: userId, berkasId, ...nilai,
      }))
      const ditolak = (constraint: string) => ({ cause: expect.objectContaining({ constraint }) })

      await expect(simpan({ berkasId: null })).rejects.toMatchObject(ditolak('laporan_tautan_berkas_check'))
      await expect(simpan({ sumber: 'LAPORAN_SAYA' })).rejects.toMatchObject(ditolak('laporan_tautan_berkas_check'))
      await simpan({})
      await simpan({ akses: 'PUBLIK' })
      await expect(simpan({})).rejects.toMatchObject(ditolak('laporan_tautan_berkas_akses_aktif_unique'))
      await d.tx.update(app.laporanTautan).set({ revokedAt: d.sekarang }).where(eq(app.laporanTautan.berkasId, berkasId))
      await simpan({})
      await expect(d.tx.transaction(tx => tx.delete(arsip.berkasArsip).where(eq(arsip.berkasArsip.id, berkasId))))
        .rejects.toMatchObject(ditolak('laporan_tautan_berkas_id_berkas_arsip_id_fk'))
    })
  })
})

describe('membuat dan mengelola', () => {
  it('hanya Kepala Sub Bagian Umum, dan hanya dari aplikasi sendiri', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      for (const aksi of [daftar, (id: string) => buat(id, 'LOGIN')]) {
        keluar()
        expect((await aksi(berkasId)).status).toBe(401)
        for (const peran of ['PEGAWAI', 'PPK', 'PPSPM', 'PENANGGUNG_JAWAB_KINERJA', 'ADMIN']) {
          masuk(userId, peran)
          expect((await aksi(berkasId)).status, peran).toBe(403)
        }
        masuk(userId, KASUBAG)
        expect((await aksi(randomUUID())).status).toBe(404)
        expect((await aksi('bukan-uuid')).status).toBe(404)
      }
      expect((await buat(berkasId, 'LOGIN', { origin: 'http://lain.test' })).status).toBe(403)
      expect((await buat(berkasId, 'SEMUA')).status).toBe(400)
      expect(await (await daftar(berkasId)).json()).toMatchObject({ judul: 'Berkas LS - TA 2026', dimusnahkan: false, tautan: [] })
    })
  })

  it('jenis akses yang sudah aktif dijawab 409 beserta tautannya; jenis lain tetap bisa', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      await d.isiBerkas(berkasId, { dokumenId: await d.dokumen([]) })
      const { tautan } = await bagikan(berkasId, 'LOGIN')
      expect(tautan).toMatchObject({ sumber: 'BERKAS', judul: 'Berkas LS - TA 2026', akses: 'LOGIN', jumlah_dokumen: 1, revoked_at: null })

      const kedua = await buat(berkasId, 'LOGIN')
      expect(kedua.status).toBe(409)
      expect(await kedua.json()).toMatchObject({ tautan: { id: tautan.id, path: tautan.path }, error: expect.any(String) })

      await bagikan(berkasId, 'PUBLIK')
      expect((await cabut(tautan.id)).status).toBe(200)
      expect((await bagikan(berkasId, 'LOGIN')).id).not.toBe(tautan.id)

      const { tautan: semua } = await (await daftar(berkasId)).json() as TautanBerkasResponse
      expect(semua.map(item => [item.akses, item.revoked_at !== null]).sort()).toEqual([['LOGIN', false], ['LOGIN', true], ['PUBLIK', false]])
      expect(await riwayatBerkas(d, berkasId)).toContainEqual({ kejadian: 'TAUTAN_BERKAS_DICABUT', catatan: 'Jenis: DMS · Wajib login.', oleh: userId })
    })
  })

  it('milik jabatan: Kasubag pengganti bisa mencabut, mantan Kasubag yang membuatnya tidak bisa dan tidak melihatnya', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const { id, token } = await bagikan(berkasId)
      const pengganti = await d.pegawai(null, { peran: KASUBAG })

      masuk(userId, 'PEGAWAI')
      expect((await cabut(id)).status).toBe(404)
      const riwayat = await (await panggilRute(import('#/routes/api/laporan/tautan'), 'GET')).json() as { tautan: unknown[] }
      expect(riwayat.tautan).toEqual([])

      masuk(pengganti, KASUBAG)
      expect((await cabut(id)).status).toBe(200)
      expect((await halaman(token)).status).toBe(410)
      expect(await riwayatBerkas(d, berkasId)).toContainEqual({
        kejadian: 'TAUTAN_BERKAS_DICABUT', catatan: 'Jenis: DMS · Tanpa login.', oleh: pengganti,
      })
    })
  })

  it('ADMIN melihat sumber dan jumlah saat ini, dan pencabutannya tercatat di riwayat berkas', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const { id } = await bagikan(berkasId)
      await d.isiBerkas(berkasId, { dokumenId: await d.dokumen([]) }, { manualArsipId: (await d.manual('Kontrak')).id })
      expect((await listTautanAktif(d.tx as never)).find(row => row.id === id)).toMatchObject({ sumber: 'BERKAS', jumlahDokumen: 2 })

      masuk(userId, 'ADMIN')
      expect((await panggilRute(import('#/routes/api/admin/tautan.$id.cabut'), 'POST', { params: { id } })).status).toBe(200)
      expect((await riwayatBerkas(d, berkasId)).map(row => row.kejadian)).toContain('TAUTAN_BERKAS_DICABUT')
    })
  })

  it('tidak bisa dibuat lewat halaman laporan', async () => {
    await ujiRute(async (d) => {
      const dokumenId = await d.dokumen([])
      masuk(userId, KASUBAG)
      const jawaban = await panggilRute(import('#/routes/api/laporan/tautan'), 'POST', {
        body: { sumber: 'BERKAS', akses: 'LOGIN', judul: 'x', dokumen_ids: [dokumenId] },
      })
      expect(jawaban.status).toBe(400)
    })
  })

  it('permintaan bersamaan dari beberapa koneksi: satu dibuat, satu lagi mendapat tautan yang sama', async () => {
    const [klasifikasi] = await client.db.insert(arsip.masterKlasifikasiArsip)
      .values({ kode: randomUUID(), nama: randomUUID() }).returning()
    const [berkas] = await client.db.insert(arsip.berkasArsip)
      .values({ klasifikasiId: klasifikasi.id, klasifikasiNamaSnapshot: 'GU', tahunAnggaran: 2026, createdBy: userId }).returning()
    try {
      const minta = () => buatTautanBerkas({ berkasId: berkas.id, akses: 'LOGIN', email_luar: [], olehId: userId, now: new Date() })
      // Dokumen yang sedang masuk ke berkas ditunggu dulu, supaya isinya tidak terlewat.
      const lain = await client.pool.connect()
      await lain.query('BEGIN')
      await lain.query('SELECT 1 FROM arsip.berkas_arsip WHERE id = $1 FOR KEY SHARE', [berkas.id])
      let selesai = false
      const semua = Promise.all([minta(), minta(), minta()]).finally(() => { selesai = true })
      await new Promise(lanjut => setTimeout(lanjut, 300))
      const menunggu = !selesai
      await lain.query('COMMIT')
      lain.release()
      const hasil = await semua
      expect(menunggu).toBe(true)
      expect(hasil.map(item => item.hasil).sort()).toEqual(['DIBUAT', 'SUDAH_ADA', 'SUDAH_ADA'])
      expect(new Set(hasil.map(item => 'tautan' in item && item.tautan.id)).size).toBe(1)
    } finally {
      await client.db.delete(app.laporanTautan).where(eq(app.laporanTautan.berkasId, berkas.id))
      await client.db.delete(arsip.berkasArsipActivity).where(eq(arsip.berkasArsipActivity.berkasId, berkas.id))
      await client.db.delete(arsip.berkasArsip).where(eq(arsip.berkasArsip.id, berkas.id))
      await client.db.delete(arsip.masterKlasifikasiArsip).where(eq(arsip.masterKlasifikasiArsip.id, klasifikasi.id))
    }
  })
})

describe('isi mengikuti berkas', () => {
  it('dokumen yang masuk setelah tautan dibuat langsung termasuk; dokumen berkas lain ditolak di semua jalur', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const { token } = await bagikan(berkasId)
      keluar()
      expect(await isi(token)).toMatchObject({
        judul: 'Berkas LS - TA 2026', sumber: 'BERKAS', dibuat_oleh: 'Kepala Sub Bagian Umum', dokumen: [],
        berkas: { cara_pembayaran: 'LS', tahun_anggaran: 2026, status_berkas: 'OPEN', nomor_spm: null, dimusnahkan: false, jumlah_dokumen: 0 },
      })

      const dokumenId = await d.dokumen([await d.lampiran('Kuitansi')])
      const manual = await d.manual('Kontrak')
      expect((await pratinjau(token, dokumenId)).status).toBe(404)
      expect((await unduhManual(token, manual.id, manual.attachmentId)).status).toBe(404)

      await d.isiBerkas(berkasId, { dokumenId }, { manualArsipId: manual.id })
      const detail = await isi(token)
      expect(detail.dokumen.map(item => [item.sumber, item.judul])).toEqual([['MANUAL', 'Kontrak'], ['WORKFLOW', 'Translok 2026 Budi']])
      expect(detail.berkas).toMatchObject({ jumlah_dokumen: 2, jumlah_cocok: 2 })
      expect(await (await pratinjau(token, dokumenId)).text()).toBe('isi Kuitansi')
      expect(await (await unduhManual(token, manual.id, manual.attachmentId)).text()).toBe('isi Kontrak')
      const bukaLangsung = (path: string) => {
        const [, , tautanId, id, ref, sig] = path.split('/')
        return panggilRute(import('#/routes/lampiran.$tautanId.$dokumenId.$ref.$sig'), 'GET', { params: { tautanId, dokumenId: id, ref, sig } })
      }
      for (const { lampiran } of detail.dokumen) expect((await bukaLangsung(lampiran[0].link_path)).status).toBe(200)

      // Berkas lain, dokumen yang belum diberkaskan, dan ID asal sama-sama tidak ada.
      const asing = await d.dokumen([await d.lampiran('Rahasia')])
      const manualAsing = await d.manual('Rahasia')
      await d.isiBerkas(await d.berkas(2025), { dokumenId: asing }, { manualArsipId: manualAsing.id })
      for (const id of [asing, await d.dokumen([await d.lampiran('Lepas')]), randomUUID()]) {
        expect((await pratinjau(token, id)).status).toBe(404)
      }
      expect((await unduhManual(token, manualAsing.id, manualAsing.attachmentId)).status).toBe(404)
      expect(JSON.stringify(await isi(token))).not.toContain('Rahasia')
    })
  })

  it('wajib login: pengguna DMS mana pun boleh, tanpa sesi ditolak', async () => {
    await ujiRute(async (d) => {
      const { token } = await bagikan(await d.berkas(), 'LOGIN')
      keluar()
      const jawaban = await halaman(token)
      expect(jawaban.status).toBe(401)
      expect(await jawaban.json()).toMatchObject({ code: 'LOGIN_REQUIRED' })
      masuk(await d.pegawai(null), 'PEGAWAI')
      expect((await halaman(token)).status).toBe(200)
    })
  })

  it('50 per halaman, pencarian judul di server, dan hanya halaman pertama yang dihitung sebagai dibuka', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const ids: { dokumenId: string }[] = []
      for (let i = 1; i <= 52; i += 1) ids.push({ dokumenId: await d.dokumen([], { judul: `Honor ${String(i).padStart(2, '0')}` }) })
      ids.push({ dokumenId: await d.dokumen([], { judul: 'Sewa 100% lunas' }) })
      await d.isiBerkas(berkasId, ...ids)
      const { token, id } = await bagikan(berkasId)

      const satu = await isi(token)
      expect(satu.dokumen).toHaveLength(50)
      expect(satu.berkas).toMatchObject({ jumlah_dokumen: 53, jumlah_cocok: 53, halaman: 1, jumlah_halaman: 2 })
      const dua = await isi(token, '?halaman=2')
      expect(dua.dokumen).toHaveLength(3)
      expect(new Set([...satu.dokumen, ...dua.dokumen].map(item => item.id)).size).toBe(53)
      expect((await isi(token, '?halaman=99')).berkas).toMatchObject({ halaman: 2 })

      const cari = await isi(token, `?cari=${encodeURIComponent('100%')}`)
      expect(cari.dokumen.map(item => item.judul)).toEqual(['Sewa 100% lunas'])
      expect(cari.berkas).toMatchObject({ jumlah_dokumen: 53, jumlah_cocok: 1, halaman: 1, jumlah_halaman: 1 })
      expect((await isi(token, '?cari=honor')).berkas).toMatchObject({ jumlah_cocok: 52 })
      expect((await isi(token, '?cari=_')).dokumen).toEqual([])
      expect((await halaman(token, '?halaman=0')).status).toBe(400)
      expect((await d.tautan(id)).jumlahAkses).toBe(1)
    })
  })
})

describe('berkas ditutup dan dimusnahkan', () => {
  it('Unduh semua hanya setelah ditutup; dokumen di luar berkas yang diselipkan diabaikan', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const dokumenId = await d.dokumen([await d.lampiran('Kuitansi')])
      await d.isiBerkas(berkasId, { dokumenId })
      const asing = await d.dokumen([await d.lampiran('Rahasia')])
      const { token } = await bagikan(berkasId)
      keluar()
      expect((await zip(token, 'rencana')).status).toBe(409)

      await d.ubahBerkas(berkasId, 'AKTIF')
      expect((await isi(token)).berkas).toMatchObject({ status_berkas: 'CLOSED', nomor_spm: '00123' })
      const rencana = await (await zip(token, 'rencana')).json() as { bagian: { jumlah_dokumen: number; nama_berkas: string }[] }
      expect(rencana.bagian).toHaveLength(1)
      expect(rencana.bagian[0].nama_berkas).toBe('Berkas LS - TA 2026.zip')
      const { download_url } = await (await zip(token, 'ticket', { dokumen_ids: [dokumenId, asing], manual_arsip_ids: [], nomor: null })).json() as { download_url: string }
      const unduhan = await panggilRute(import('#/routes/api/tautan.$token.export-zip'), 'GET', { params: { token }, query: download_url.slice(download_url.indexOf('?')) })
      // Nama file tertulis apa adanya di dalam ZIP.
      const isiZip = Buffer.from(await unduhan.arrayBuffer()).toString('latin1')
      expect(isiZip).toContain('Kuitansi')
      expect(isiZip).not.toContain('Rahasia')
    })
  })

  it('dimusnahkan: daftar dokumen tetap tampil, file dan ZIP dijawab 410, dan tidak bisa dibagikan lagi', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const dokumenId = await d.dokumen([await d.lampiran('Kuitansi')])
      const manual = await d.manual('Kontrak')
      await d.isiBerkas(berkasId, { dokumenId }, { manualArsipId: manual.id })
      const { token } = await bagikan(berkasId)
      await d.ubahBerkas(berkasId, 'DIMUSNAHKAN')

      expect((await buat(berkasId, 'LOGIN')).status).toBe(410)
      expect(await (await daftar(berkasId)).json()).toMatchObject({ dimusnahkan: true, tautan: [{ revoked_at: null }] })
      keluar()
      const detail = await isi(token)
      expect(detail.berkas).toMatchObject({ dimusnahkan: true, jumlah_dokumen: 2 })
      expect(detail.dokumen.every(item => item.lampiran_tidak_tersedia !== null)).toBe(true)
      expect((await pratinjau(token, dokumenId)).status).toBe(410)
      expect((await unduhManual(token, manual.id, manual.attachmentId)).status).toBe(410)
      expect((await zip(token, 'rencana')).status).toBe(410)
    })
  })
})

it('tautan laporan tidak berubah: isinya tetap daftar yang dikunci saat dibuat', async () => {
  await ujiRute(async (d) => {
    const dokumenId = await d.dokumen([await d.lampiran('Kuitansi')])
    const token = randomUUID()
    await d.tx.insert(app.laporanTautan)
      .values({ token, sumber: 'LAPORAN_SAYA', akses: 'PUBLIK', judul: 'Laporan', dokumenIds: [dokumenId], createdBy: userId })
    expect(await isi(token, '?cari=tidak-dipakai')).toMatchObject({ berkas: null, jumlah_tidak_tersedia: 0, dokumen: [{ id: dokumenId }] })
    expect((await pratinjau(token, dokumenId)).status).toBe(200)
    const berkasId = await d.berkas()
    const lain = await d.dokumen([await d.lampiran('Lain')])
    await d.isiBerkas(berkasId, { dokumenId: lain })
    expect((await pratinjau(token, lain)).status).toBe(404)
    expect(await d.tx.select().from(app.laporanTautan).where(and(eq(app.laporanTautan.token, token)))).toHaveLength(1)
  })
})
