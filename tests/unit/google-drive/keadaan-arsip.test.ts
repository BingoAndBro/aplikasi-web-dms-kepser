// Tabel keadaan arsip (Spec A bagian 4): apa yang seharusnya ada di Drive untuk satu dokumen.
import { describe, expect, it } from 'vitest'

import { putuskanKeadaanArsip } from '#/lib/google-drive/keadaan-arsip'

const dokumen = (nilai: Partial<{ status: string | null; dibersihkan: boolean; dimusnahkan: boolean }> = {}) => ({
  status: 'COMPLETED' as string | null, dibersihkan: false, dimusnahkan: false, ...nilai,
})

describe('putuskanKeadaanArsip', () => {
  it.each(['COMPLETED', 'TERSIMPAN', null])('status %s: berisi', (status) => {
    expect(putuskanKeadaanArsip(dokumen({ status }))).toEqual({ keadaan: 'BERISI' })
  })

  it.each(['DRAFT', 'IN_PPK_VALIDATION', 'IN_PPSPM_APPROVAL', 'NEED_REVISION', 'STATUS_BARU'])(
    'status %s: filenya tidak boleh ada',
    (status) => {
      expect(putuskanKeadaanArsip(dokumen({ status }))).toEqual({ keadaan: 'KOSONG' })
    },
  )

  it.each([
    ['DIHAPUS', null],
    ['DIBATALKAN', dokumen({ status: 'DIBATALKAN', dibersihkan: true })],
    ['DIMUSNAHKAN', dokumen({ dimusnahkan: true, dibersihkan: true })],
    ['DIMUSNAHKAN', dokumen({ status: null, dimusnahkan: true })],
    ['DIBERSIHKAN', dokumen({ status: 'TERSIMPAN', dibersihkan: true })],
  ])('%s: foldernya dihapus', (alasan, baris) => {
    expect(putuskanKeadaanArsip(baris)).toEqual({ keadaan: 'TIDAK_ADA', alasan })
  })
})
