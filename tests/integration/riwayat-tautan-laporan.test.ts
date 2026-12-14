// Integration test Riwayat Tautan setelah Laporan Kegiatan digabung ke Laporan Kinerja (Spec B bagian 8).
import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'

import * as app from '#/db/schema/app'
import { listTautanByCreator } from '#/lib/laporan/tautan-repository'
import { pasangDunia, uji, userId } from '../helpers/dunia-arsip'

pasangDunia()

it('tautan lama dari Laporan Kegiatan ikut tampil di riwayat Laporan Kinerja, tidak di Laporan Saya', async () => {
  await uji(async ({ tx }) => {
    const buat = (judul: string, sumber: app.LaporanTautanSumber) => tx.insert(app.laporanTautan)
      .values({ token: randomUUID(), sumber, judul, dokumenIds: [randomUUID()], createdBy: userId })
    await buat('Saya', 'LAPORAN_SAYA')
    await buat('Kegiatan', 'LAPORAN_KEGIATAN')
    await buat('Kinerja', 'LAPORAN_KINERJA')

    const judul = async (sumber: app.LaporanTautanSumber) =>
      (await listTautanByCreator(userId, sumber, tx)).map(row => row.judul).sort()
    expect(await judul('LAPORAN_KINERJA')).toEqual(['Kegiatan', 'Kinerja'])
    expect(await judul('LAPORAN_SAYA')).toEqual(['Saya'])
  }, { tanpaAkun: true })
})
