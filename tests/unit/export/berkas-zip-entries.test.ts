import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  items: vi.fn(),
  loadTautanDokumenRows: vi.fn(),
  loadTautanManualRows: vi.fn(),
}))

vi.mock('#/db/client', () => ({
  db: { select: () => ({ from: () => ({ where: () => Promise.resolve(mocks.items()) }) }) },
}))
vi.mock('#/lib/laporan/tautan-repository', () => ({
  loadTautanDokumenRows: mocks.loadTautanDokumenRows,
  loadTautanManualRows: mocks.loadTautanManualRows,
}))
vi.mock('#/lib/export/laporan-zip-entries', () => ({
  buildLaporanZipEntries: async (rows: unknown[]) => rows,
  buildManualArsipZipEntries: async (rows: unknown[]) => rows,
}))

import { muatEntriZipBerkas } from '#/lib/export/berkas-zip-entries'

describe('muatEntriZipBerkas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.items.mockReturnValue([
      { dokumenId: 'd1', manualArsipId: null },
      { dokumenId: 'd2', manualArsipId: null },
      { dokumenId: null, manualArsipId: 'm1' },
    ])
    mocks.loadTautanDokumenRows.mockImplementation(async (ids: string[]) => ids)
    mocks.loadTautanManualRows.mockImplementation(async (ids: string[]) => ids)
  })

  it('tanpa pilihan memuat seluruh isi berkas', async () => {
    await expect(muatEntriZipBerkas('b1')).resolves.toEqual(['d1', 'd2', 'm1'])
  })

  it('pilihan hanya menyaring isi berkas: dokumen di luar berkas tidak pernah dimuat', async () => {
    const pilihan = { dokumen_ids: ['d2', 'dokumen-berkas-lain'], manual_arsip_ids: ['manual-berkas-lain'] }

    await expect(muatEntriZipBerkas('b1', pilihan)).resolves.toEqual(['d2'])
    expect(mocks.loadTautanDokumenRows).toHaveBeenCalledWith(['d2'])
    expect(mocks.loadTautanManualRows).toHaveBeenCalledWith([])
  })
})
