import { describe, expect, it } from 'vitest'
import { formatAksiLabel, resolveAksiRole } from '#/lib/dokumen/aksi-labels'

const context = { actorId: 'a', dokumenCreatedBy: 'b' }

describe('aksi dokumen PJ Kegiatan dan pembatalan', () => {
  it.each([
    ['TAMBAH_KETUA_TIM', 'PEGAWAI'],
    ['RESUBMIT_KETUA_TIM', 'PEGAWAI'],
    ['BATALKAN', 'PEGAWAI'],
    ['PPK_KEMBALIKAN_KETUA_TIM', 'PPK'],
    ['PPSPM_KEMBALIKAN_KETUA_TIM', 'PPSPM'],
    ['KSBU_KEMBALIKAN_KETUA_TIM', 'KEPALA_SUB_BAGIAN_UMUM'],
  ])('%s berlabel dan tercatat sebagai peran %s', (aksi, role) => {
    expect(formatAksiLabel(aksi)).not.toBe(aksi)
    expect(resolveAksiRole(aksi, context)).toBe(role)
  })
})
