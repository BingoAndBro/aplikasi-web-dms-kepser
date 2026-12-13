// Server-only module. Do not import from client components.
//
// Alur unduh ZIP yang dipakai semua endpoint ekspor:
//   POST ?mode=rencana -> daftar bagian (bagian-zip.ts)
//   POST ?mode=ticket  -> tiket sekali pakai untuk SATU bagian (download-ticket.ts)
//   GET  ?ticket=...   -> unduhannya
// Rute tetap bertanggung jawab atas same-origin, sesi, peran, Zod, dan menyaring
// dokumen menurut hak peminta; `sumber` hanya boleh berisi dokumen yang sudah lolos.
import { bagiZip, MAKS_DOKUMEN_PER_ZIP, type ItemBagianZip, type RencanaZipResponse } from '#/lib/export/bagian-zip'
import {
  DocumentZipTooLargeError,
  DocumentZipTooManyEntriesError,
  hitungUkuranDokumen,
  streamDocumentZip,
  type DocumentZipPlanOptions,
} from '#/lib/export/document-zip'
import {
  DOWNLOAD_TICKET_EXPIRED_MESSAGE,
  consumeDownloadTicket,
  createDownloadTicket,
} from '#/lib/export/download-ticket'
import { namaBerkasZip, type DokumenZip } from '#/lib/susunan/susunan-zip'

export type SumberZip = DocumentZipPlanOptions & {
  daftar: DokumenZip[]
  /** Awal nama berkas, misalnya `Laporan Saya`. */
  awalan: string
  /** Akhir nama berkas pengganti periode, misalnya ` - TA 2026`. */
  akhiran?: string
}

export type ModeZip = 'rencana' | 'ticket' | null

const NO_STORE = { 'Cache-Control': 'no-store' }

export function bacaModeZip(request: Request): ModeZip {
  const mode = new URL(request.url).searchParams.get('mode')
  return mode === 'rencana' || mode === 'ticket' ? mode : null
}

/** Permintaan satu ZIP (bukan rencana) dengan terlalu banyak ID ditolak sebelum menyentuh basis data. */
export function tolakTerlaluBanyak(jumlah: number, mode: ModeZip): Response | null {
  if (mode === 'rencana' || jumlah <= MAKS_DOKUMEN_PER_ZIP) return null
  return Response.json({ error: new DocumentZipTooManyEntriesError(jumlah).message }, { status: 413 })
}

async function hitungBagian({ daftar }: SumberZip) {
  const ukuran = await hitungUkuranDokumen(daftar)
  return bagiZip(daftar.map(({ dokumen }, index): ItemBagianZip => ({ ...dokumen, ukuran: ukuran[index] })))
}

export async function responsRencanaZip(sumber: SumberZip): Promise<Response> {
  const { daftar, awalan, akhiran } = sumber
  const dokumenPerId = new Map(daftar.map(({ dokumen }) => [dokumen.id, dokumen]))
  const jumlahPerNama = new Map<string, number>()

  const bagian = (await hitungBagian(sumber)).map((isi) => {
    const dokumen = [...isi.dokumen_ids, ...isi.manual_arsip_ids].flatMap(id => dokumenPerId.get(id) ?? [])
    const nama = namaBerkasZip({ awalan, akhiran, dokumen })
    const urutan = (jumlahPerNama.get(nama) ?? 0) + 1
    jumlahPerNama.set(nama, urutan)
    const nomor = urutan > 1 ? urutan : null
    return { ...isi, nomor, nama_berkas: namaBerkasZip({ awalan, akhiran, dokumen, nomor }) }
  })

  return Response.json({ bagian } satisfies RencanaZipResponse, { headers: NO_STORE })
}

/** Tiket hanya dibuat bila isinya muat dalam satu ZIP, jadi batas tidak bisa dilewati. */
export async function responsTiketZip({
  request,
  sumber,
  pemilik,
  kind,
  payload,
}: {
  request: Request
  sumber: SumberZip
  /** Tiket hanya bisa dipakai pemilik yang sama. */
  pemilik: string
  kind: string
  payload: unknown
}): Promise<Response> {
  if ((await hitungBagian(sumber)).length > 1) throw new DocumentZipTooLargeError()

  const ticket = createDownloadTicket({ userId: pemilik, kind, payload })
  return Response.json(
    { download_url: `${new URL(request.url).pathname}?ticket=${ticket}` },
    { headers: NO_STORE },
  )
}

/** Isi tiket, atau `null` bila tidak ada, kedaluwarsa, sudah dipakai, atau milik orang lain. */
export function ambilTiketZip(request: Request, { pemilik, kind }: { pemilik: string; kind: string }): unknown {
  const token = new URL(request.url).searchParams.get('ticket')
  return token ? consumeDownloadTicket({ token, userId: pemilik, kind }) : null
}

export function responsTiketKedaluwarsa(): Response {
  return Response.json({ error: DOWNLOAD_TICKET_EXPIRED_MESSAGE }, { status: 410, headers: NO_STORE })
}

export function responsUnduhZip(sumber: SumberZip, nomor?: number | null): Promise<Response> {
  const { daftar, awalan, akhiran, ...opsi } = sumber
  return streamDocumentZip(daftar, {
    ...opsi,
    filename: namaBerkasZip({ awalan, akhiran, dokumen: daftar.map(({ dokumen }) => dokumen), nomor }),
  })
}

export function responsGalatZip(error: unknown, label: string): Response {
  if (error instanceof DocumentZipTooManyEntriesError || error instanceof DocumentZipTooLargeError) {
    return Response.json({ error: error.message }, { status: 413, headers: NO_STORE })
  }
  console.error(`[${label}] zip error`)
  return Response.json({ error: 'Gagal membuat ekspor ZIP' }, { status: 500 })
}
