import { describe, expect, it } from 'vitest'

import { resolveWorkflowAttachmentNames } from '#/lib/archive/berkas-arsip-attachment-names'
import { buildStorageFilename, type DokumenRow, type LampiranUrl } from '#/lib/dokumen'
import { namaLeafDokumen } from '#/lib/dokumen/nama-leaf'
import { buildFormalFilename } from '#/lib/file-helpers'

const lampiran: LampiranUrl = {
  kelengkapan_id: 'k1',
  nama: 'Kuitansi',
  url: 'pemilik/dokumen/kuitansi.pdf',
  uploaded_at: '2026-12-01T00:00:00.000Z',
}

function dokumen(overrides: Partial<DokumenRow> = {}): DokumenRow {
  return {
    id: 'doc-1',
    judul: 'Judul',
    fungsi_id: 'f1',
    kegiatan_jenis_id: 'k1',
    is_ketua_tim: true,
    status: 'COMPLETED',
    current_step: null,
    revision_target: null,
    revision_notes: null,
    lampiran_urls: [lampiran],
    tahun: 2026,
    tanggal: '2026-12-01',
    created_by: 'u1',
    nominal_realisasi: 8_000_000,
    is_non_material: false,
    keterangan_detail: null,
    created_at: '',
    updated_at: '',
    kegiatan_nama: 'Sakernas',
    komponen_nama: 'Honor',
    ...overrides,
  }
}

describe('nama file dokumen tambahan PJ Kegiatan', () => {
  const ketuaTim = dokumen({ jalur: 'KETUA_TIM', nama_dokumen: 'Honor Petugas Lapangan' })

  it('memakai nama dokumen, bukan komponen, karena jenis permintaannya kosong', () => {
    expect(namaLeafDokumen(ketuaTim)).toBe('Honor Petugas Lapangan')
    expect(buildFormalFilename(ketuaTim, lampiran)).toMatch(/^Kuitansi_Honor[_ ]Petugas[_ ]Lapangan_Sakernas_2026-12-01\.pdf$/)
  })

  it('sama di unduhan satuan, ZIP, dan berkas arsip', () => {
    const formal = buildFormalFilename(ketuaTim, lampiran)
    expect(buildStorageFilename(ketuaTim, lampiran)).toBe(formal)

    const [arsip] = resolveWorkflowAttachmentNames([lampiran], {
      id: ketuaTim.id,
      judul: ketuaTim.judul,
      tanggal: ketuaTim.tanggal,
      is_non_material: false,
      kegiatan_nama: 'Sakernas',
      nama_dokumen: 'Honor Petugas Lapangan',
      komponen_nama: null,
      jenis_permintaan_nama: null,
      kategori_permintaan_nama: null,
      detail_permintaan_nama: null,
    })
    expect(arsip.downloadFilename).toBe(formal)
  })

  it('tidak mengubah nama file dokumen dari pengajuan', () => {
    const pengajuan = dokumen({
      nama_dokumen: 'Tidak dipakai',
      jenis_permintaan_nama: 'Translok',
      detail_permintaan_nama: 'Translok 8 Jam',
    })
    expect(namaLeafDokumen(pengajuan)).toBe('Translok 8 Jam')
    expect(namaLeafDokumen(dokumen())).toBe('Honor')
    expect(namaLeafDokumen(dokumen({ komponen_nama: undefined }))).toBe('Sakernas')
  })

  it('non-material tetap memakai nama dokumen saja', () => {
    expect(namaLeafDokumen(dokumen({ is_non_material: true, nama_dokumen: 'Notulen' }))).toBe('Notulen')
    expect(buildFormalFilename(dokumen({ is_non_material: true, nama_dokumen: null }), lampiran)).toBe('Kuitansi_Dokumen_Sakernas_2026-12-01.pdf')
  })
})
