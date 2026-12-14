/**
 * Isi tautan satu berkas di halaman /tautan/<token>: keadaan berkasnya, lalu dokumennya per 50. Pencarian
 * dan halaman dikerjakan server, karena satu berkas bisa berisi lebih dari 500 dokumen.
 */
import { useEffect, useRef, useState } from 'react'
import { FileText, Loader2, Search } from 'lucide-react'

import { ArchivePagination } from '#/components/archive/ArchivePagePrimitives'
import { CATATAN_MERAH_CLASS, errorMessage } from '#/components/laporan/tautan-ui'
import { TautanDokumenCard } from '#/components/laporan/TautanDokumenCard'
import { EmptyState } from '#/components/ui/EmptyState'
import { apiFetch } from '#/lib/api-client'
import type { TautanDetailBerkas, TautanDetailResponse } from '#/lib/laporan/tautan-shared'

const JEDA_KETIK_MS = 300

/** Unduh semua hanya untuk berkas yang isinya sudah tetap dan filenya masih ada. */
export const bisaUnduhBerkas = ({ status_berkas: status, dimusnahkan }: TautanDetailBerkas): boolean => status === 'CLOSED' && !dimusnahkan

export function teksKeadaanBerkas(berkas: TautanDetailBerkas): string {
  const jumlah = `${berkas.jumlah_dokumen} dokumen`
  if (berkas.status_berkas === 'OPEN') return `Masih terbuka, ${jumlah}`
  return `Ditutup, Nomor SPM ${berkas.nomor_spm ?? '-'}, ${jumlah}`
}

export function KeadaanBerkas({ berkas }: { berkas: TautanDetailBerkas }) {
  return (
    <div className="mt-2 space-y-1 text-sm font-semibold text-zinc-800">
      <p>Cara pembayaran {berkas.cara_pembayaran} · Tahun anggaran {berkas.tahun_anggaran}</p>
      <p>{teksKeadaanBerkas(berkas)}</p>
      {berkas.dimusnahkan
        ? <p className="text-red-700">File berkas ini sudah dimusnahkan. Daftar dokumennya masih bisa dilihat.</p>
        : berkas.status_berkas === 'OPEN' && (
          <p className="text-xs font-medium text-zinc-600">Dokumen baru akan muncul di sini. Unduh semua tersedia setelah berkas ditutup.</p>
        )}
    </div>
  )
}

export function IsiTautanBerkas({ token, awal }: {
  token: string
  /** Halaman pertama, sudah dimuat bersama judulnya. */
  awal: TautanDetailResponse
}) {
  const [data, setData] = useState(awal)
  const [ketikan, setKetikan] = useState('')
  const [minta, setMinta] = useState({ cari: '', halaman: 1 })
  const [memuat, setMemuat] = useState(false)
  const [galat, setGalat] = useState('')
  const atas = useRef<HTMLDivElement>(null)
  const pertama = useRef(true)
  const pindahHalaman = useRef(false)

  useEffect(() => {
    const cari = ketikan.trim()
    const timer = setTimeout(() => setMinta(lama => (lama.cari === cari ? lama : { cari, halaman: 1 })), JEDA_KETIK_MS)
    return () => clearTimeout(timer)
  }, [ketikan])

  useEffect(() => {
    if (pertama.current) {
      pertama.current = false
      return
    }
    const controller = new AbortController()
    setMemuat(true)
    setGalat('')
    apiFetch<TautanDetailResponse>(`/tautan/${encodeURIComponent(token)}`, { query: minta, signal: controller.signal })
      .then((hasil) => {
        setData(hasil)
        // Halaman baru dibaca dari atas, bukan dari posisi tombol halaman. Saat mengetik layar tidak bergeser.
        if (pindahHalaman.current) atas.current?.scrollIntoView({ block: 'start' })
        pindahHalaman.current = false
      })
      .catch((error) => { if (!controller.signal.aborted) setGalat(errorMessage(error, 'Daftar dokumen belum bisa dimuat')) })
      .finally(() => { if (!controller.signal.aborted) setMemuat(false) })
    return () => controller.abort()
  }, [token, minta])

  const berkas = data.berkas!
  const keHalaman = (halaman: number) => {
    pindahHalaman.current = true
    setMinta(lama => ({ ...lama, halaman }))
  }
  if (berkas.jumlah_dokumen === 0) {
    return <EmptyState icon={<FileText size={20} />} title="Berkas masih kosong" description="Dokumen akan muncul di sini setelah dimasukkan ke berkas." />
  }
  return (
    <div ref={atas} className="scroll-mt-4 space-y-4">
      <div className="flex flex-col gap-3 rounded-[22px] border border-zinc-200/80 bg-bg-surface p-4 shadow-[0_3px_14px_rgba(15,23,42,0.07)] sm:flex-row sm:items-center sm:justify-between">
        <label className="relative min-w-0 flex-1 sm:max-w-md">
          <span className="sr-only">Cari judul dokumen</span>
          <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
          <input
            type="search"
            placeholder="Cari judul dokumen..."
            value={ketikan}
            maxLength={200}
            onChange={event => setKetikan(event.target.value)}
            className="h-11 w-full rounded-[20px] border border-zinc-200 bg-bg-surface pl-11 pr-4 text-sm font-medium text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-brand-border-strong focus:ring-4 focus:ring-brand-border/60"
          />
        </label>
        <p className="flex items-center gap-2 text-sm font-bold text-zinc-950" aria-live="polite">
          {memuat && <Loader2 size={15} className="animate-spin" aria-label="Memuat" />}
          {berkas.jumlah_cocok === berkas.jumlah_dokumen ? `${berkas.jumlah_dokumen} dokumen` : `${berkas.jumlah_cocok} dari ${berkas.jumlah_dokumen} dokumen`}
        </p>
      </div>
      {galat && <p role="alert" className={CATATAN_MERAH_CLASS}>{galat}</p>}

      {data.dokumen.length === 0 ? (
        <EmptyState icon={<Search size={20} />} title="Tidak ada dokumen yang cocok" description="Ubah kata kunci untuk melihat dokumen lain dalam berkas ini." compact />
      ) : (
        <div className={`space-y-4 transition-opacity ${memuat ? 'opacity-60' : ''}`}>
          {data.dokumen.map(dokumen => <TautanDokumenCard key={`${dokumen.sumber}:${dokumen.id}`} token={token} dokumen={dokumen} />)}
        </div>
      )}
      <ArchivePagination
        page={berkas.halaman - 1}
        totalPages={berkas.jumlah_halaman}
        onPrevious={() => keHalaman(berkas.halaman - 1)}
        onNext={() => keHalaman(berkas.halaman + 1)}
      />
    </div>
  )
}
