import { describe, expect, it } from 'vitest'
import { DOC_STATUS_VALUES } from '#/lib/constants/document-status'
import {
  bisaDibacaKetuaTimKegiatan,
  bisaDibacaPpk,
  bisaDibacaPpspm,
} from '#/lib/dokumen/hak-baca'

// Matriks lengkap: setiap status × target × jalur. Yang tidak disebut harus ditolak.
const KASUS = DOC_STATUS_VALUES.flatMap((status) =>
  (['USER', 'PPK', null] as const).flatMap((revisionTarget) =>
    (['PENGAJUAN', 'KETUA_TIM'] as const).map((jalur) => ({ status, revisionTarget, jalur }))))

describe('hak baca dokumen per status', () => {
  it.each(KASUS)('PPK: $status / $revisionTarget / $jalur', (dok) => {
    expect(bisaDibacaPpk(dok)).toBe(
      ['IN_PPK_VALIDATION', 'IN_PPSPM_APPROVAL', 'NEED_REVISION', 'COMPLETED'].includes(dok.status),
    )
  })

  it.each(KASUS)('PPSPM: $status / $revisionTarget / $jalur', (dok) => {
    expect(bisaDibacaPpspm(dok)).toBe(
      ['IN_PPSPM_APPROVAL', 'COMPLETED'].includes(dok.status)
      || (dok.status === 'NEED_REVISION' && (dok.revisionTarget === 'PPK' || dok.jalur === 'KETUA_TIM')),
    )
  })

  it.each(KASUS)('PJ Kegiatan kegiatan: $status / $revisionTarget / $jalur', (dok) => {
    expect(bisaDibacaKetuaTimKegiatan(dok)).toBe(!['DRAFT', 'DIBATALKAN'].includes(dok.status))
  })
})
