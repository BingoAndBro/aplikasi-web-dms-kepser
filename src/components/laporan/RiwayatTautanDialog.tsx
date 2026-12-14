/**
 * Riwayat Tautan: tautan yang pernah dibuat pengguna dari halaman ini. Salin ulang, cabut, coba lagi,
 * dan untuk tautan Google Drive juga rincian per dokumen serta email luarnya.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, Loader2, RotateCcw } from 'lucide-react'

import {
  ACTION_BUTTON_ICON_CLASS,
  COMPACT_ACTION_BUTTON_CLASS,
  DANGER_ACTION_BUTTON_CLASS,
  DIALOG_SECONDARY_BUTTON_CLASS,
} from '#/components/laporan/actionButtonStyles'
import { RincianTautanDrive } from '#/components/laporan/RincianTautanDrive'
import { TautanUrlField, currentOrigin, errorMessage } from '#/components/laporan/tautan-ui'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { useConfirm } from '#/hooks/useConfirm'
import { apiFetch } from '#/lib/api-client'
import { apiMutation } from '#/lib/api-mutation'
import { TAUTAN_API } from '#/lib/constants/routes'
import {
  TAUTAN_AKSES,
  TAUTAN_AKSES_LABEL,
  resolveTautanUrl,
  type LaporanTautanAkses,
  type LaporanTautanDriveStatus,
  type LaporanTautanSumber,
  type TautanListItem,
  type TautanListResponse,
} from '#/lib/laporan/tautan-shared'
import { formatDateTime } from '#/lib/utils/format'

/** Jeda polling selama ada tautan Drive yang berproses. */
const RIWAYAT_POLL_MS = 5000

const DRIVE_STATUS_BERPROSES: readonly LaporanTautanDriveStatus[] = ['MENUNGGU', 'MENGUNGGAH', 'MENGHAPUS']

const BADGE_CLASS = 'rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.08em]'
const AKSES_BADGE_CLASS: Record<LaporanTautanAkses, string> = {
  LOGIN: 'border-zinc-200 bg-zinc-50 text-zinc-600',
  PUBLIK: 'border-amber-200 bg-amber-50 text-amber-800',
  DRIVE: 'border-info-border bg-info-surface text-info-text',
}

function progresText(item: Pick<TautanListItem, 'drive_progres'> | null): string {
  const progres = item?.drive_progres
  return progres ? `${progres.selesai}/${progres.total}` : ''
}

/** Teks status Drive per baris Riwayat (SPEC 10.2). Diekspor untuk tes render. */
export function DriveRiwayatStatus({ item }: { item: TautanListItem }) {
  const revoked = item.revoked_at !== null
  const status = item.drive_status

  if (revoked) {
    if (status === 'MENGHAPUS') {
      return (
        <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-600">
          <Loader2 size={13} className="animate-spin" />
          Dicabut · menghapus dari Drive…
        </p>
      )
    }
    if (status === 'DIHAPUS') {
      return <p className="text-xs font-semibold text-zinc-500">Dicabut · terhapus dari Drive</p>
    }
    return null
  }

  if (item.drive_tertunda_akun) {
    return <p className="text-xs font-semibold text-amber-800">Tertunda: akun Drive perlu dihubungkan ulang</p>
  }
  if (status === 'MENUNGGU' || status === 'MENGUNGGAH') {
    const progres = progresText(item)
    return (
      <p className="flex items-center gap-1.5 text-xs font-semibold text-info-text">
        <Loader2 size={13} className="animate-spin" />
        {progres ? `Menyiapkan ${progres}` : 'Menyiapkan…'}
      </p>
    )
  }
  if (status === 'SIAP') {
    return <p className="text-xs font-semibold text-emerald-700">Google Drive · Siap</p>
  }
  if (status === 'GAGAL') {
    return <p className="text-xs font-semibold text-red-700">{`Gagal: ${item.drive_galat ?? 'tautan tidak selesai disiapkan'}`}</p>
  }
  return null
}

export function RiwayatTautanDialog({
  open,
  onOpenChange,
  sumber,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  sumber: LaporanTautanSumber
}) {
  const confirm = useConfirm()
  const { showToast } = useAppToast()
  const [items, setItems] = useState<TautanListItem[]>([])
  const [publicBaseUrl, setPublicBaseUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [retryingId, setRetryingId] = useState<string | null>(null)
  /** Baris Google Drive yang rinciannya terbuka; satu dalam satu waktu. */
  const [rincianId, setRincianId] = useState<string | null>(null)
  // Respons yang tiba setelah dialog ditutup (atau tersalip permintaan lebih baru) dibuang.
  const openRef = useRef(open)
  const requestSeq = useRef(0)
  openRef.current = open

  /** Muat ulang daftar; dipakai saat dibuka, polling, coba lagi, dan cabut. */
  const reload = useCallback(async ({ silent = true }: { silent?: boolean } = {}) => {
    const seq = ++requestSeq.current
    if (!silent) {
      setLoading(true)
      setError('')
    }
    try {
      const data = await apiFetch<TautanListResponse>('/laporan/tautan', { query: { sumber } })
      if (!openRef.current || seq !== requestSeq.current) return
      setItems(data.tautan)
      setPublicBaseUrl(data.public_base_url)
      setError('')
    } catch (err) {
      if (!openRef.current || seq !== requestSeq.current) return
      // Gagal saat polling: tampilan terakhir dipertahankan; polling berikutnya mencoba lagi.
      if (!silent) setError(errorMessage(err, 'Gagal memuat riwayat tautan'))
      else setItems(current => [...current])
    } finally {
      if (!silent && openRef.current && seq === requestSeq.current) setLoading(false)
    }
  }, [sumber])

  useEffect(() => {
    if (!open) {
      requestSeq.current += 1
      setRincianId(null)
      return
    }
    void reload({ silent: false })
  }, [open, reload])

  // Polling selama ada baris Drive yang masih berproses. `items` berganti setiap
  // muat ulang, sehingga efek ini menjadwalkan putaran berikutnya.
  const adaBerproses = items.some(item => (
    item.akses === TAUTAN_AKSES.DRIVE && item.drive_status !== null && DRIVE_STATUS_BERPROSES.includes(item.drive_status)
  ))
  useEffect(() => {
    if (!open || loading || !adaBerproses) return
    const timeout = setTimeout(() => { void reload() }, RIWAYAT_POLL_MS)
    return () => clearTimeout(timeout)
  }, [open, loading, adaBerproses, items, reload])

  async function handleRevoke(item: TautanListItem) {
    const isDrive = item.akses === TAUTAN_AKSES.DRIVE
    const confirmed = await confirm({
      tone: 'destructive',
      title: 'Cabut tautan ini?',
      description: `Tautan "${item.judul}" tidak akan bisa dibuka lagi, termasuk dari aplikasi lain yang sudah menyimpannya.`
        + (isDrive ? ' Folder tautan ini dihapus dari Google Drive dan email luarnya tidak bisa membuka lagi. Dokumen di arsip kantor tidak ikut dihapus.' : '')
        + ' Tindakan ini tidak dapat dibatalkan.',
      confirmLabel: 'Cabut Tautan',
    })
    if (!confirmed) return

    setRevokingId(item.id)
    try {
      await apiMutation(`/laporan/tautan/${encodeURIComponent(item.id)}/revoke`)
      setItems(current => current.map(row => (
        row.id === item.id
          ? { ...row, revoked_at: new Date().toISOString(), drive_url: null, drive_status: isDrive ? 'MENGHAPUS' : row.drive_status }
          : row
      )))
      showToast({
        title: 'Tautan dicabut',
        description: isDrive ? 'Folder tautan sedang dihapus dari Google Drive. Arsip kantor tidak berubah.' : 'Tautan tidak bisa dibuka lagi.',
        variant: 'success',
      })
      await reload()
    } catch (err) {
      showToast({ title: 'Gagal', description: errorMessage(err, 'Gagal mencabut tautan'), variant: 'error' })
    } finally {
      setRevokingId(null)
    }
  }

  async function handleCobaLagi(item: TautanListItem) {
    setRetryingId(item.id)
    try {
      await apiMutation(TAUTAN_API.cobaLagi(item.id))
      showToast({ title: 'Dijadwalkan ulang', description: 'Tautan sedang disiapkan lagi.', variant: 'success' })
    } catch (err) {
      // 404: tautan tidak ada / bukan milik pengguna; 409: sudah tidak dalam keadaan gagal.
      showToast({ title: 'Gagal', description: errorMessage(err, 'Gagal menjadwalkan ulang tautan'), variant: 'error' })
    } finally {
      setRetryingId(null)
    }
    await reload()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-brand-border bg-bg-surface shadow-2xl shadow-zinc-950/10 sm:max-w-2xl sm:rounded-3xl">
        <DialogHeader>
          <DialogTitle>Riwayat Tautan</DialogTitle>
          <DialogDescription>Tautan yang pernah Anda bagikan dari halaman ini.</DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-3 overflow-y-auto px-5 pb-5">
          {loading && (
            <div className="flex items-center justify-center py-8 text-sm font-semibold text-zinc-500">
              <Loader2 size={18} className="mr-2 animate-spin" />
              Memuat riwayat tautan...
            </div>
          )}

          {!loading && error && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p>
          )}

          {!loading && !error && items.length === 0 && (
            <p className="py-8 text-center text-sm font-medium text-zinc-500">Belum ada tautan yang dibagikan dari halaman ini.</p>
          )}

          {!loading && !error && items.map((item) => {
            const revoked = item.revoked_at !== null
            const isDrive = item.akses === TAUTAN_AKSES.DRIVE
            return (
              <div key={item.id} className="space-y-2 rounded-2xl border border-brand-border bg-bg-surface px-4 py-3">
                <div className="flex flex-col-reverse gap-1.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-zinc-950">{item.judul}</p>
                    {item.keterangan && (
                      <p className="mt-0.5 line-clamp-2 text-xs font-medium text-zinc-600">{item.keterangan}</p>
                    )}
                    <p className="mt-1 text-[11px] font-medium text-zinc-500">
                      {`Dibuat ${formatDateTime(item.created_at)} · ${item.jumlah_dokumen} dokumen${isDrive ? '' : ` · dibuka ${item.jumlah_akses}×`}`}
                    </p>
                    {isDrive && <div className="mt-1"><DriveRiwayatStatus item={item} /></div>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end">
                    <span className={`${BADGE_CLASS} ${AKSES_BADGE_CLASS[item.akses]}`}>
                      {TAUTAN_AKSES_LABEL[item.akses]}
                    </span>
                    <span className={revoked
                      ? `${BADGE_CLASS} border-zinc-200 bg-zinc-50 text-zinc-500`
                      : `${BADGE_CLASS} border-emerald-200 bg-emerald-50 text-emerald-700`}
                    >
                      {revoked ? 'Dicabut' : 'Aktif'}
                    </span>
                  </div>
                </div>
                {!revoked && (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      {!isDrive && item.path && <TautanUrlField url={resolveTautanUrl(item.path, publicBaseUrl, currentOrigin())} compact />}
                      {isDrive && item.drive_status === 'SIAP' && item.drive_url && (
                        <TautanUrlField
                          url={item.drive_url}
                          compact
                          copyLabel="Salin link Drive"
                          openLabel="Buka di Drive"
                          ariaLabel="Link Google Drive"
                        />
                      )}
                    </div>
                    <div className="flex shrink-0 gap-2">
                      {isDrive && (
                        <Button
                          type="button"
                          variant="outline"
                          className={`${DIALOG_SECONDARY_BUTTON_CLASS} ${COMPACT_ACTION_BUTTON_CLASS}`}
                          aria-expanded={rincianId === item.id}
                          onClick={() => setRincianId(current => (current === item.id ? null : item.id))}
                        >
                          <ChevronDown size={14} className={`${ACTION_BUTTON_ICON_CLASS} transition-transform ${rincianId === item.id ? 'rotate-180' : ''}`} />
                          Rincian
                        </Button>
                      )}
                      {isDrive && item.drive_status === 'GAGAL' && (
                        <Button
                          type="button"
                          variant="outline"
                          className={`${DIALOG_SECONDARY_BUTTON_CLASS} ${COMPACT_ACTION_BUTTON_CLASS}`}
                          disabled={retryingId === item.id}
                          onClick={() => { void handleCobaLagi(item) }}
                        >
                          {retryingId === item.id
                            ? <Loader2 size={14} className="animate-spin" />
                            : <RotateCcw size={14} className={ACTION_BUTTON_ICON_CLASS} />}
                          Coba lagi
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        className={DANGER_ACTION_BUTTON_CLASS}
                        disabled={revokingId === item.id}
                        onClick={() => { void handleRevoke(item) }}
                      >
                        {revokingId === item.id ? <Loader2 size={14} className="animate-spin" /> : null}
                        Cabut
                      </Button>
                    </div>
                  </div>
                )}
                {!revoked && rincianId === item.id && (
                  <RincianTautanDrive tautanId={item.id} tanpaStatus />
                )}
              </div>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
