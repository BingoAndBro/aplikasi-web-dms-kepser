/**
 * Pembagi ZIP (murni, tanpa I/O). Satu ZIP paling banyak 500 dokumen dan 2 GB.
 * Bila lebih: dibagi per triwulan, lalu per fungsi, lalu bernomor.
 */
import { periodeArsip } from '#/lib/susunan/nama-arsip'
import type { DokumenArsip } from '#/lib/susunan/susunan-zip'

export const MAKS_DOKUMEN_PER_ZIP = 500
export const MAKS_BYTE_PER_ZIP = 2 * 1024 ** 3

export type ItemBagianZip = Pick<DokumenArsip, 'sumber' | 'id' | 'fungsiId' | 'fungsiNama' | 'tanggal' | 'nama'> & {
  /** Jumlah ukuran file asli dalam byte. */
  ukuran: number
}

export type BagianZip = {
  label: string
  jumlah_dokumen: number
  ukuran_bytes: number
  dokumen_ids: string[]
  manual_arsip_ids: string[]
}

const pembanding = new Intl.Collator('id', { sensitivity: 'base', numeric: true })

export function bagiZip(items: readonly ItemBagianZip[]): BagianZip[] {
  if (items.length === 0) return []
  if (muat(items)) return [keBagian('Semua dokumen', items)]

  return kelompokkan(items, item => periodeArsip(item.tanggal).nama)
    .sort(([, a], [, b]) => urutanPeriode(a[0]) - urutanPeriode(b[0]))
    .flatMap(([periode, isiPeriode]) => {
      if (muat(isiPeriode)) return [keBagian(periode, isiPeriode)]

      return kelompokkan(isiPeriode, item => item.fungsiId)
        .map(([, isiFungsi]) => ({ nama: isiFungsi[0].fungsiNama ?? 'Fungsi', isiFungsi }))
        .sort((a, b) => pembanding.compare(a.nama, b.nama))
        .flatMap(({ nama, isiFungsi }) => {
          const label = `${periode} · ${nama}`
          if (muat(isiFungsi)) return [keBagian(label, isiFungsi)]
          return potongBerurutan(isiFungsi).map((isi, index) => keBagian(`${label} · Bagian ${index + 1}`, isi))
        })
    })
}

function muat(items: readonly ItemBagianZip[]): boolean {
  return items.length <= MAKS_DOKUMEN_PER_ZIP && totalUkuran(items) <= MAKS_BYTE_PER_ZIP
}

/** Satu dokumen tidak pernah dipecah, walaupun sendirian sudah melebihi 2 GB. */
function potongBerurutan(items: readonly ItemBagianZip[]): ItemBagianZip[][] {
  const urut = [...items].sort((a, b) =>
    pembanding.compare(a.tanggal ?? '', b.tanggal ?? '') || pembanding.compare(a.nama, b.nama))
  const hasil: ItemBagianZip[][] = [[]]

  for (const item of urut) {
    const terakhir = hasil[hasil.length - 1]
    if (terakhir.length > 0 && !muat([...terakhir, item])) hasil.push([item])
    else terakhir.push(item)
  }
  return hasil
}

function kelompokkan(
  items: readonly ItemBagianZip[],
  kunci: (item: ItemBagianZip) => string,
): Array<[string, ItemBagianZip[]]> {
  const kelompok = new Map<string, ItemBagianZip[]>()
  for (const item of items) {
    const k = kunci(item)
    const isi = kelompok.get(k)
    if (isi) isi.push(item)
    else kelompok.set(k, [item])
  }
  return [...kelompok]
}

function urutanPeriode(item: ItemBagianZip): number {
  const { tahun, triwulan } = periodeArsip(item.tanggal)
  return tahun === null || triwulan === null ? Number.MAX_SAFE_INTEGER : tahun * 10 + triwulan
}

function totalUkuran(items: readonly ItemBagianZip[]): number {
  return items.reduce((total, item) => total + item.ukuran, 0)
}

function keBagian(label: string, items: readonly ItemBagianZip[]): BagianZip {
  return {
    label,
    jumlah_dokumen: items.length,
    ukuran_bytes: totalUkuran(items),
    dokumen_ids: items.filter(item => item.sumber === 'DOKUMEN').map(item => item.id),
    manual_arsip_ids: items.filter(item => item.sumber === 'MANUAL_ARSIP').map(item => item.id),
  }
}

/** Jawaban `POST <endpoint>?mode=rencana`. `nomor` dikirim kembali saat meminta tiket bagian itu. */
export type RencanaZipResponse = {
  bagian: Array<BagianZip & { nama_berkas: string; nomor: number | null }>
}
