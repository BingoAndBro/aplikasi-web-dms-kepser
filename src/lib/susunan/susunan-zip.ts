/**
 * Susunan isi ZIP: Fungsi/Kegiatan/<tahun> Triwulan <n>/<tanggal> <nama>/<file>
 * (murni, tanpa I/O). Sama dengan susunan arsip Google Drive, kecuali nomor ` (2)`
 * yang hanya melihat dokumen di dalam ZIP.
 */
import {
  BATAS_NAMA,
  NAMA_CADANGAN,
  bersihkanNama,
  buatPenamaUnik,
  hapusEkstensi,
  namaFolderDokumen,
  periodeArsip,
  rakitNama,
  type PenamaUnik,
} from '#/lib/susunan/nama-arsip'

export type AsalDokumenArsip = 'PENGAJUAN' | 'KETUA_TIM' | 'KASUBAG'

export type DokumenArsip = {
  sumber: 'DOKUMEN' | 'MANUAL_ARSIP'
  id: string
  asal: AsalDokumenArsip
  fungsiId: string
  fungsiNama: string | null
  kegiatanId: string
  kegiatanNama: string | null
  tanggal: string | null
  /** Nama dokumen lengkap, tanpa tanggal dan belum dipotong. */
  nama: string
}

export type LampiranZip = {
  /** Nama lampiran lengkap seperti yang diketik pengguna. */
  nama: string
  ekstensi: string
  logicalPath: string
}

export type DokumenZip = {
  dokumen: DokumenArsip
  files: LampiranZip[]
  /** Alasan di daftar isi bila tidak ada file (bawaan: "tanpa lampiran"). */
  skipReason?: string
}

export type DokumenZipTersusun = {
  dokumen: DokumenArsip
  folderPath: string
  files: Array<LampiranZip & { namaFile: string }>
  skipReason?: string
}

export const NAMA_DAFTAR_ISI = 'DAFTAR_ISI.txt'

const pembanding = new Intl.Collator('id', { sensitivity: 'base', numeric: true })

export function urutkanDokumen(a: DokumenArsip, b: DokumenArsip): number {
  return pembanding.compare(a.fungsiNama ?? '', b.fungsiNama ?? '')
    || pembanding.compare(a.kegiatanNama ?? '', b.kegiatanNama ?? '')
    || pembanding.compare(a.tanggal ?? '', b.tanggal ?? '')
    || pembanding.compare(a.nama, b.nama)
}

export function susunZip(
  daftar: readonly DokumenZip[],
  { denganPeriode }: { denganPeriode: boolean },
): DokumenZipTersusun[] {
  const penamaPerFolder = new Map<string, PenamaUnik>([['', buatPenamaUnik([NAMA_DAFTAR_ISI])]])
  const penama = (folder: string) => {
    const ada = penamaPerFolder.get(folder)
    if (ada) return ada
    const baru = buatPenamaUnik()
    penamaPerFolder.set(folder, baru)
    return baru
  }

  // Dikelompokkan menurut ID: dua kegiatan berbeda bisa bernama sama setelah dipotong.
  const folderPerKunci = new Map<string, string>()
  const folder = (induk: string, kunci: string, nama: string, maks: number) => {
    const ada = folderPerKunci.get(kunci)
    if (ada) return ada
    const namaUnik = penama(induk)({ nama, maks })
    const path = induk ? `${induk}/${namaUnik}` : namaUnik
    folderPerKunci.set(kunci, path)
    return path
  }

  return [...daftar].sort((a, b) => urutkanDokumen(a.dokumen, b.dokumen)).map(({ dokumen, files, skipReason }) => {
    const kunciKegiatan = `${dokumen.fungsiId}:${dokumen.kegiatanId}`
    const folderFungsi = folder('', dokumen.fungsiId, bersihkanNama(dokumen.fungsiNama, NAMA_CADANGAN.fungsi), BATAS_NAMA.fungsi)
    const folderKegiatan = folder(
      folderFungsi, kunciKegiatan, bersihkanNama(dokumen.kegiatanNama, NAMA_CADANGAN.kegiatan), BATAS_NAMA.kegiatan,
    )
    const periode = periodeArsip(dokumen.tanggal).nama
    const induk = denganPeriode
      ? folder(folderKegiatan, `${kunciKegiatan}:${periode}`, periode, BATAS_NAMA.periode)
      : folderKegiatan
    const nama = namaFolderDokumen(dokumen)

    // Dokumen tanpa file tidak punya folder di ZIP, jadi tidak boleh memakai jatah nama.
    if (files.length === 0) {
      return { dokumen, folderPath: `${induk}/${rakitNama({ nama, maks: BATAS_NAMA.dokumen })}`, files: [], skipReason }
    }

    const folderPath = `${induk}/${penama(induk)({ nama, maks: BATAS_NAMA.dokumen })}`
    const penamaFile = penama(folderPath)
    return {
      dokumen,
      folderPath,
      files: files.map(file => ({
        ...file,
        namaFile: penamaFile({
          nama: bersihkanNama(hapusEkstensi(file.nama.trim(), file.ekstensi), NAMA_CADANGAN.lampiran),
          ekstensi: file.ekstensi,
          maks: BATAS_NAMA.file,
        }),
      })),
      skipReason,
    }
  })
}

/**
 * Nama berkas ZIP. Periodenya dibaca dari tanggal dokumen di dalamnya, misalnya
 * `Laporan Saya 2026 TW 1.zip`. `akhiran` (` - TA 2026`) dipakai bila periodenya
 * sudah ditentukan pemanggil.
 */
export function namaBerkasZip({
  awalan,
  akhiran,
  dokumen,
  nomor,
}: {
  awalan: string
  akhiran?: string
  dokumen: readonly DokumenArsip[]
  nomor?: number | null
}): string {
  const ekor = `${akhiran ?? akhiranPeriode(dokumen)}${nomor ? ` (${nomor})` : ''}`
  return `${rakitNama({ nama: bersihkanNama(awalan, 'Dokumen'), akhiran: ekor, maks: BATAS_NAMA.zip })}.zip`
}

function akhiranPeriode(dokumen: readonly DokumenArsip[]): string {
  const periode = dokumen.map(d => periodeArsip(d.tanggal))
  const [pertama] = periode
  if (!pertama?.tahun || periode.some(p => p.tahun !== pertama.tahun)) return ''
  return periode.every(p => p.triwulan === pertama.triwulan)
    ? ` ${pertama.tahun} TW ${pertama.triwulan}`
    : ` ${pertama.tahun}`
}
