import { Check, Download, Loader2, RotateCcw } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'

import { formatFileSize } from '#/components/arsip/ManualArsipAttachments'
import {
  ACTION_BUTTON_ICON_CLASS,
  COMPACT_ACTION_BUTTON_CLASS,
  DIALOG_PRIMARY_BUTTON_CLASS,
  DIALOG_SECONDARY_BUTTON_CLASS,
} from '#/components/laporan/actionButtonStyles'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import type { RencanaZipResponse } from '#/lib/export/bagian-zip'
import { buildBagianZipBody, muatRencanaZip, startZipDownload } from '#/lib/file-helpers'

const KOTAK_INFO = 'rounded-xl border border-brand-border bg-bg-surface px-4 py-3 text-sm font-semibold text-zinc-700'

/**
 * Dialog ekspor ZIP untuk laporan, tautan, dan berkas arsip. Pembagiannya dihitung
 * server saat dialog dibuka: satu ZIP paling banyak 500 dokumen dan 2 GB.
 */
export function ExportZipDialog({
  open,
  onOpenChange,
  endpoint,
  body,
  title = 'Ekspor ZIP Dokumen',
  description,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  endpoint: string
  /** Isi permintaan rencana, misalnya `{ dokumen_ids }`. Tautan dan berkas tidak memerlukannya. */
  body?: Record<string, unknown>
  title?: string
  description: string
  children?: ReactNode
}) {
  const [rencana, setRencana] = useState<RencanaZipResponse | null>(null)
  const [galatRencana, setGalatRencana] = useState('')
  const [galatUnduh, setGalatUnduh] = useState('')
  const [percobaan, setPercobaan] = useState(0)
  const [diproses, setDiproses] = useState<number | null>(null)
  const [terunduh, setTerunduh] = useState<ReadonlySet<number>>(new Set())
  const bodyJson = JSON.stringify(body ?? {})

  useEffect(() => {
    if (!open) return

    const controller = new AbortController()
    setRencana(null)
    setGalatRencana('')
    setGalatUnduh('')
    setTerunduh(new Set())

    muatRencanaZip(endpoint, JSON.parse(bodyJson), controller.signal)
      .then((hasil) => {
        if (!controller.signal.aborted) setRencana(hasil)
      })
      .catch((error) => {
        if (!controller.signal.aborted) setGalatRencana(pesanGalat(error, 'Gagal menyiapkan ekspor ZIP'))
      })

    return () => controller.abort()
  }, [open, endpoint, bodyJson, percobaan])

  const bagian = rencana?.bagian ?? []
  const pending = diproses !== null

  async function unduh(index: number) {
    setDiproses(index)
    setGalatUnduh('')

    try {
      await startZipDownload(endpoint, buildBagianZipBody(body, bagian[index]))
      if (bagian.length === 1) onOpenChange(false)
      else setTerunduh(sebelumnya => new Set(sebelumnya).add(index))
    } catch (error) {
      setGalatUnduh(pesanGalat(error, 'Gagal membuat ekspor ZIP'))
    } finally {
      setDiproses(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => {
      if (!pending) onOpenChange(nextOpen)
    }}>
      <DialogContent className="border-brand-border bg-bg-surface shadow-2xl shadow-zinc-950/10 sm:max-w-md sm:rounded-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {children}

        {!rencana && !galatRencana && (
          <p role="status" className={`flex items-center gap-2 ${KOTAK_INFO}`}>
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            Menghitung isi ZIP...
          </p>
        )}

        {rencana && bagian.length === 0 && (
          <p className={KOTAK_INFO}>Tidak ada dokumen yang bisa diekspor.</p>
        )}

        {bagian.length === 1 && (
          <p className={KOTAK_INFO}>
            {bagian[0].jumlah_dokumen} dokumen ({formatFileSize(bagian[0].ukuran_bytes)}) akan diunduh sebagai satu berkas ZIP.
          </p>
        )}

        {bagian.length > 1 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-zinc-700">
              Isinya terlalu besar untuk satu ZIP, jadi dibagi menjadi {bagian.length} bagian. Unduh satu per satu.
            </p>
            <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {bagian.map((isi, index) => (
                <li
                  key={isi.label}
                  className="flex items-center justify-between gap-3 rounded-xl border border-brand-border bg-bg-surface px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="break-words text-sm font-bold text-zinc-950">{isi.label}</p>
                    <p className="text-xs font-medium text-zinc-600">
                      {isi.jumlah_dokumen} dokumen · {formatFileSize(isi.ukuran_bytes)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className={`shrink-0 ${DIALOG_SECONDARY_BUTTON_CLASS} ${COMPACT_ACTION_BUTTON_CLASS}`}
                    disabled={pending}
                    aria-label={`${terunduh.has(index) ? 'Unduh lagi' : 'Unduh'} ${isi.label}`}
                    onClick={() => unduh(index)}
                  >
                    <IkonUnduh memproses={diproses === index} selesai={terunduh.has(index)} />
                    {terunduh.has(index) ? 'Unduh lagi' : 'Unduh'}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {(galatRencana || galatUnduh) && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {galatRencana || galatUnduh}
          </p>
        )}

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            className={DIALOG_SECONDARY_BUTTON_CLASS}
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            {bagian.length > 1 ? 'Tutup' : 'Batal'}
          </Button>
          {galatRencana && (
            <Button type="button" className={DIALOG_PRIMARY_BUTTON_CLASS} onClick={() => setPercobaan(n => n + 1)}>
              <RotateCcw size={14} />
              Coba lagi
            </Button>
          )}
          {!galatRencana && bagian.length <= 1 && (
            <Button
              type="button"
              className={DIALOG_PRIMARY_BUTTON_CLASS}
              disabled={pending || bagian.length === 0}
              onClick={() => unduh(0)}
            >
              {pending ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              {pending ? 'Menyiapkan ZIP...' : 'Ekspor Sekarang'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function IkonUnduh({ memproses, selesai }: { memproses: boolean; selesai: boolean }) {
  if (memproses) return <Loader2 size={14} className="animate-spin" />
  if (selesai) return <Check size={14} className={ACTION_BUTTON_ICON_CLASS} />
  return <Download size={14} className={ACTION_BUTTON_ICON_CLASS} />
}

function pesanGalat(error: unknown, cadangan: string): string {
  return error instanceof Error && error.message ? error.message : cadangan
}
