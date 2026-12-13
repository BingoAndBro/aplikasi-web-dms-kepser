/**
 * Aturan nama folder dan file arsip (murni, tanpa I/O). Dipakai susunan ZIP dan
 * arsip Google Drive supaya keduanya sama. Lihat bagian 3 di
 * docs/superpowers/specs/2026-12-13-arsip-drive-design.md.
 */
import { DOKUMEN_JALUR } from '#/lib/constants/document-status'
import { triwulanFromMonth } from '#/lib/laporan/periode'

/** Panjang maksimal tiap bagian, dalam karakter utuh. `file` termasuk ekstensi; `zip` tanpa `.zip`. */
export const BATAS_NAMA = { fungsi: 25, kegiatan: 35, periode: 15, dokumen: 50, file: 50, zip: 35 } as const

export const NAMA_CADANGAN = { fungsi: 'Fungsi', kegiatan: 'Kegiatan', dokumen: 'Dokumen', lampiran: 'Lampiran' } as const

const PERIODE_TANPA_TANGGAL = 'Tanpa Tanggal'

// Karakter pengatur arah teks tidak terlihat dan bisa menyamarkan ekstensi (`exe.pdf`), jadi dibuang.
const PENGATUR_ARAH = /[‎‏‪-‮⁦-⁩]/g
const TERLARANG = /[/\\:*?"<>|\u0000-\u001f\u007f-\u009f]/g
const NAMA_KHUSUS_WINDOWS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?=\s*(?:\.|$))/i
const EKSTENSI_WAJAR = /^[a-z0-9]{1,12}$/
const TANGGAL = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/

/** Nama yang aman dipakai sebagai satu bagian path. Belum dipotong; lihat `rakitNama`. */
export function bersihkanNama(nama: string | null | undefined, cadangan: string): string {
  const bersih = buangUjung(
    (nama ?? '').replace(PENGATUR_ARAH, '').replace(TERLARANG, '-').replace(/\s+/g, ' ').trim(),
  )
  return bersih || cadangan
}

/** Titik dan spasi di ujung dibuang diam-diam oleh Windows, jadi tidak boleh tersisa. */
function buangUjung(nama: string): string {
  return nama.replace(/[.\s]+$/, '')
}

/** Nama lampiran yang sudah memuat ekstensi filenya (`Kuitansi.pdf`) tidak boleh menjadi `Kuitansi.pdf.pdf`. */
export function hapusEkstensi(nama: string, ekstensi: string): string {
  const akhir = `.${ekstensi.toLowerCase()}`
  return ekstensi && nama.length > akhir.length && nama.toLowerCase().endsWith(akhir)
    ? nama.slice(0, -akhir.length)
    : nama
}

/**
 * Gabungkan nama + akhiran (` (2)`) + ekstensi dalam `maks` karakter. Yang dipotong
 * hanya namanya. `nama` harus sudah lewat `bersihkanNama`.
 */
export function rakitNama({
  nama,
  ekstensi = '',
  akhiran = '',
  maks,
}: {
  nama: string
  ekstensi?: string
  akhiran?: string
  maks: number
}): string {
  const ekstensiKecil = ekstensi.toLowerCase()
  const ekor = `${akhiran}${EKSTENSI_WAJAR.test(ekstensiKecil) ? `.${ekstensiKecil}` : ''}`
  const pokok = potongNama(nama, maks - [...ekor].length)
  return `${pokok}${ekor}`.replace(NAMA_KHUSUS_WINDOWS, '$1_')
}

function potongNama(nama: string, maks: number): string {
  const huruf = [...nama]
  if (huruf.length <= maks) return nama

  const potongan = huruf.slice(0, maks)
  if (huruf[maks] !== ' ') {
    const spasi = potongan.lastIndexOf(' ')
    // Mundur ke batas kata hanya bila nama yang tersisa masih lebih dari separuh.
    if (spasi > maks / 2) potongan.length = spasi
  }
  return buangUjung(potongan.join(''))
}

export type PenamaUnik = (input: { nama: string; ekstensi?: string; maks: number }) => string

/**
 * Pemberi nama untuk satu folder. Nama yang sama mendapat ` (2)`, ` (3)`.
 * Huruf besar/kecil dianggap sama karena Windows menganggapnya sama.
 */
export function buatPenamaUnik(sudahDipakai: readonly string[] = []): PenamaUnik {
  const kunci = (nama: string) => nama.normalize('NFC').toLowerCase()
  const dipakai = new Set(sudahDipakai.map(kunci))

  return (input) => {
    let hasil = rakitNama(input)
    for (let nomor = 2; dipakai.has(kunci(hasil)); nomor += 1) {
      hasil = rakitNama({ ...input, akhiran: ` (${nomor})` })
    }
    dipakai.add(kunci(hasil))
    return hasil
  }
}

export type PeriodeArsip = {
  nama: string
  /** `YYYY-MM-DD`, atau null bila tanggal dokumen tidak terbaca. */
  tanggal: string | null
  tahun: number | null
  triwulan: 1 | 2 | 3 | 4 | null
}

/** Folder periode dari TANGGAL DOKUMEN. Kolomnya teks, jadi nilai lama bisa saja tidak terbaca. */
export function periodeArsip(tanggal: string | null | undefined): PeriodeArsip {
  const cocok = TANGGAL.exec((tanggal ?? '').trim())
  if (cocok) {
    const [tahun, bulan, hari] = [Number(cocok[1]), Number(cocok[2]), Number(cocok[3])]
    const nyata = new Date(Date.UTC(tahun, bulan - 1, hari))
    if (nyata.getUTCMonth() === bulan - 1 && nyata.getUTCDate() === hari) {
      const triwulan = triwulanFromMonth(bulan)
      return {
        nama: `${cocok[1]} Triwulan ${triwulan}`,
        tanggal: `${cocok[1]}-${cocok[2]}-${cocok[3]}`,
        tahun,
        triwulan,
      }
    }
  }
  return { nama: PERIODE_TANPA_TANGGAL, tanggal: null, tahun: null, triwulan: null }
}

/**
 * Nama dokumen alur dari judulnya. Judul jalur PENGAJUAN berbentuk
 * `<nama> <tahun> <pengaju>`; tahunnya dibuang karena sudah ada di tanggal folder.
 * Yang dibuang kemunculan TERAKHIR, sebab tahun bisa juga ada di nama dokumennya.
 */
export function namaArsipDokumen({ judul, tahun, jalur }: { judul: string; tahun: number; jalur: string }): string {
  if (jalur === DOKUMEN_JALUR.KETUA_TIM) return judul

  const bagian = ` ${tahun} `
  const posisi = judul.lastIndexOf(bagian)
  return posisi < 0 ? judul : `${judul.slice(0, posisi)} ${judul.slice(posisi + bagian.length)}`
}

/** `<YYYY-MM-DD> <nama>`, belum dipotong. */
export function namaFolderDokumen({ tanggal, nama }: { tanggal: string | null | undefined; nama: string }): string {
  const bersih = bersihkanNama(nama, NAMA_CADANGAN.dokumen)
  const periode = periodeArsip(tanggal)
  return periode.tanggal ? `${periode.tanggal} ${bersih}` : bersih
}
