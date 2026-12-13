import type { DokumenRow, LampiranUrl } from './dokumen-helpers'
import { buildDokumenFilename } from './dokumen/storage'
import type { RencanaZipResponse } from './export/bagian-zip'

/** Nama file resmi untuk ZIP, tautan laporan, dan Google Drive; sama dengan nama unduhan satuan. */
export function buildFormalFilename(dok: DokumenRow, lamp: LampiranUrl): string {
  return buildDokumenFilename(dok, lamp)
}

/**
 * D-31: ekspor ZIP laporan diunduh secara bawaan browser, sama seperti ekspor
 * berkas KSBU. Dulu ZIP diambil dengan fetch + blob; di browser dengan
 * ekstensi/pengelola unduhan (terlihat di Edge) respons lampiran ZIP direbut
 * ekstensi sehingga halaman mendapat "Failed to fetch" walau server mengirim
 * 200 lengkap. Langkah 1 (POST ?mode=ticket) tetap memvalidasi daftar dokumen
 * dan mengembalikan pesan error (400/413) seperti biasa; langkah 2 menavigasi
 * ke tautan sekali pakai sehingga browser sendiri yang mengunduh.
 */
export async function startZipDownload(endpoint: string, body: unknown): Promise<void> {
  const { ok, payload } = await postZip(`${endpoint}?mode=ticket`, body)

  if (!ok || typeof payload?.download_url !== 'string') {
    throw new Error(typeof payload?.error === 'string' ? payload.error : 'Gagal membuat ekspor ZIP')
  }

  window.location.assign(payload.download_url)
}

/** Pembagian ZIP dari server: satu bagian, atau beberapa bila isinya terlalu besar. */
export async function muatRencanaZip(
  endpoint: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<RencanaZipResponse> {
  const { ok, payload } = await postZip(`${endpoint}?mode=rencana`, body, signal)

  if (!ok || !Array.isArray(payload?.bagian)) {
    throw new Error(typeof payload?.error === 'string' ? payload.error : 'Gagal menyiapkan ekspor ZIP')
  }

  return payload as RencanaZipResponse
}

/** Isi permintaan tiket untuk satu bagian; isian lain (misalnya `scope`) ikut terbawa. */
export function buildBagianZipBody(
  body: Record<string, unknown> | undefined,
  bagian: RencanaZipResponse['bagian'][number],
): Record<string, unknown> {
  const { manual_arsip_ids: _semuaManual, ...lainnya } = body ?? {}
  return {
    ...lainnya,
    dokumen_ids: bagian.dokumen_ids,
    // Laporan Saya tidak mengenal dokumen tambahan, jadi hanya dikirim bila ada.
    ...(bagian.manual_arsip_ids.length > 0 ? { manual_arsip_ids: bagian.manual_arsip_ids } : {}),
    ...(bagian.nomor ? { nomor: bagian.nomor } : {}),
  }
}

async function postZip(url: string, body: unknown, signal?: AbortSignal) {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  return { ok: response.ok, payload: await response.json().catch(() => null) }
}

export function downloadZipBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function extractContentDispositionFilename(header: string | null, fallback: string): string {
  if (!header) return fallback
  const match = header.match(/filename="?([^";]+)"?/i)
  return match?.[1] ?? fallback
}
