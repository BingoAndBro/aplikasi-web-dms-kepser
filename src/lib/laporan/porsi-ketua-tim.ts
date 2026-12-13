// Dipakai klien (Nominal Realisasi, Laporan Kinerja, Laporan Kegiatan) -- jangan impor modul server di sini.
import { DOKUMEN_JALUR } from '#/lib/constants/document-status'

type BarisBernominal = {
  jalur?: string | null
  is_non_material?: boolean
  berkas_dimusnahkan?: boolean
  nominal_realisasi: number | null
}

/**
 * Bagian dari total realisasi yang berasal dari dokumen tambahan PJ Kegiatan.
 * Aturan hitungnya sama dengan totalnya (berkas dimusnahkan dan non-material tidak dihitung),
 * sehingga porsi ini tidak pernah melebihi total.
 */
export function porsiKetuaTim(rows: readonly BarisBernominal[]): number {
  return rows.reduce((total, row) => {
    if (row.jalur !== DOKUMEN_JALUR.KETUA_TIM) return total
    if (row.is_non_material || row.berkas_dimusnahkan) return total
    return total + (row.nominal_realisasi ?? 0)
  }, 0)
}

/** Mis. "termasuk Rp8.000.000 ditambahkan PJ Kegiatan"; `null` bila tidak ada porsinya. */
export function keteranganPorsiKetuaTim(rows: readonly BarisBernominal[]): string | null {
  const porsi = porsiKetuaTim(rows)
  if (porsi <= 0) return null
  return `termasuk Rp${porsi.toLocaleString('id-ID', { maximumFractionDigits: 0 })} ditambahkan PJ Kegiatan`
}
