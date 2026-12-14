/**
 * "Bagikan Tautan" di halaman laporan (Laporan Saya dan Laporan Kinerja): membuat satu
 * tautan permanen berisi dokumen yang sedang ditampilkan. Dua link DMS (Wajib login, Tanpa login) hanya
 * bisa dibuka dari jaringan kantor; link Google Drive bisa dibuka dari mana saja oleh pegawai yang punya
 * akses arsip dan email luar yang ditambahkan pembuatnya.
 * Lihat src/lib/laporan/tautan.ts untuk aturan aksesnya.
 */
import { useEffect, useState } from 'react'
import { History, Link2, Loader2 } from 'lucide-react'

import {
  ACTION_BUTTON_ICON_CLASS,
  DIALOG_INPUT_CLASS,
  DIALOG_PRIMARY_BUTTON_CLASS,
  DIALOG_SECONDARY_BUTTON_CLASS,
  TOOLBAR_ACTION_BUTTON_CLASS,
} from '#/components/laporan/actionButtonStyles'
import { PilihanAkses, usePilihanAkses } from '#/components/laporan/PilihanAkses'
import { RincianTautanDrive } from '#/components/laporan/RincianTautanDrive'
import { RiwayatTautanDialog } from '#/components/laporan/RiwayatTautanDialog'
import {
  CATATAN_KUNING_CLASS,
  CATATAN_MERAH_CLASS,
  JUDUL_BAGIAN_CLASS,
  TautanUrlField,
  currentOrigin,
  errorMessage,
} from '#/components/laporan/tautan-ui'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { apiMutation } from '#/lib/api-mutation'
import { TAUTAN_API } from '#/lib/constants/routes'
import {
  TAUTAN_AKSES,
  TAUTAN_JUDUL_MAX_LENGTH,
  TAUTAN_MAX_DOKUMEN,
  resolveTautanUrl,
  type LaporanTautanAkses,
  type LaporanTautanSumber,
  type TautanCreateResponse,
} from '#/lib/laporan/tautan-shared'

export function BagikanTautanActions({
  sumber,
  dokumenIds,
  manualArsipIds = [],
  defaultJudul,
  keterangan,
  peringatan,
}: {
  sumber: LaporanTautanSumber
  dokumenIds: string[]
  manualArsipIds?: string[]
  defaultJudul: string
  keterangan: string
  /** Catatan kuning sebelum membuat tautan, mis. data laporannya terpotong. */
  peringatan?: string
}) {
  const [shareOpen, setShareOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const documentCount = dokumenIds.length + manualArsipIds.length

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={TOOLBAR_ACTION_BUTTON_CLASS}
        disabled={documentCount === 0}
        onClick={() => setShareOpen(true)}
      >
        <Link2 size={15} className={ACTION_BUTTON_ICON_CLASS} />
        Bagikan Tautan
      </Button>
      <Button
        type="button"
        variant="outline"
        className={TOOLBAR_ACTION_BUTTON_CLASS}
        onClick={() => setHistoryOpen(true)}
      >
        <History size={15} className={ACTION_BUTTON_ICON_CLASS} />
        Riwayat Tautan
      </Button>

      <BagikanTautanDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        sumber={sumber}
        dokumenIds={dokumenIds}
        manualArsipIds={manualArsipIds}
        defaultJudul={defaultJudul}
        keterangan={keterangan}
        peringatan={peringatan}
      />
      <RiwayatTautanDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        alamat={TAUTAN_API.riwayat(sumber)}
        keterangan="Tautan yang pernah Anda bagikan dari halaman ini."
      />
    </>
  )
}

type TautanDibuat = {
  id: string
  /** null untuk tautan Google Drive (tidak punya alamat DMS). */
  url: string | null
  akses: LaporanTautanAkses
  jumlahDokumen: number
  jumlahDiabaikan: number
}

const KETERANGAN_DIBUAT: Record<LaporanTautanAkses, string> = {
  LOGIN: 'Salin tautan ini ke aplikasi lain. Pembukanya wajib login ke DMS dari jaringan kantor.',
  PUBLIK: 'Salin tautan ini ke aplikasi lain. Siapa pun di jaringan kantor yang memegangnya bisa membuka tanpa login.',
  DRIVE: 'Bisa dibuka dari mana saja oleh pegawai yang punya akses arsip dan email yang Anda tambahkan.',
}

function BagikanTautanDialog({
  open,
  onOpenChange,
  sumber,
  dokumenIds,
  manualArsipIds,
  defaultJudul,
  keterangan,
  peringatan,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  sumber: LaporanTautanSumber
  dokumenIds: string[]
  manualArsipIds: string[]
  defaultJudul: string
  keterangan: string
  /** Catatan kuning sebelum membuat tautan, mis. data laporannya terpotong. */
  peringatan?: string
}) {
  const [judul, setJudul] = useState(defaultJudul)
  const pilihan = usePilihanAkses(open)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState<TautanDibuat | null>(null)
  const { akses } = pilihan
  const documentCount = dokumenIds.length + manualArsipIds.length
  // Batas tautan DMS mengikuti "Unduh Semua"; folder Google Drive tidak punya batas itu.
  const overLimit = akses !== TAUTAN_AKSES.DRIVE && documentCount > TAUTAN_MAX_DOKUMEN

  // Setiap kali dibuka: mulai dari langkah 1 dengan judul sesuai filter terkini.
  useEffect(() => {
    if (!open) return
    setJudul(defaultJudul)
    setError('')
    setCreated(null)
  }, [open, defaultJudul])

  const bisaDibuat = documentCount > 0 && Boolean(judul.trim()) && !overLimit && pilihan.siap

  async function handleCreate() {
    if (!bisaDibuat) return
    if (pilihan.galatDraf) {
      setError(pilihan.galatDraf)
      return
    }

    setPending(true)
    setError('')
    try {
      const result = await apiMutation<TautanCreateResponse>('/laporan/tautan', {
        body: {
          sumber,
          akses,
          judul: judul.trim(),
          keterangan,
          dokumen_ids: dokumenIds,
          manual_arsip_ids: manualArsipIds,
          email_luar: pilihan.emailLuar,
        },
      })
      setCreated({
        id: result.id,
        url: result.path ? resolveTautanUrl(result.path, result.public_base_url, currentOrigin()) : null,
        akses: result.akses,
        jumlahDokumen: result.jumlah_dokumen,
        jumlahDiabaikan: result.jumlah_diabaikan,
      })
    } catch (err) {
      pilihan.tanggapiGalat(err)
      setError(errorMessage(err, 'Gagal membuat tautan'))
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => {
      if (!pending) onOpenChange(nextOpen)
    }}>
      <DialogContent className="border-brand-border bg-bg-surface shadow-2xl shadow-zinc-950/10 sm:max-w-2xl sm:rounded-3xl">
        <DialogHeader>
          <DialogTitle>{created ? 'Tautan Dibuat' : 'Bagikan sebagai Tautan'}</DialogTitle>
          <DialogDescription>
            {created
              ? KETERANGAN_DIBUAT[created.akses]
              : 'Dokumen yang sedang ditampilkan dikunci ke dalam satu tautan. Tautan berlaku sampai Anda mencabutnya di Riwayat Tautan.'}
          </DialogDescription>
        </DialogHeader>

        {created ? (
          <div className="space-y-3 px-5 pb-2">
            {created.url && <TautanUrlField url={created.url} />}
            {created.jumlahDiabaikan > 0 && (
              <p className={CATATAN_KUNING_CLASS}>
                {created.jumlahDiabaikan} dokumen tidak dimasukkan karena di luar cakupan laporan ini.
              </p>
            )}
            {created.akses === TAUTAN_AKSES.DRIVE
              ? <RincianTautanDrive tautanId={created.id} />
              : <p className="text-xs font-semibold text-zinc-600">{created.jumlahDokumen} dokumen dimasukkan ke tautan.</p>}
          </div>
        ) : (
          <div className="space-y-4 px-5 pb-2">
            <label className="block space-y-1.5">
              <span className={JUDUL_BAGIAN_CLASS}>Judul Tautan</span>
              <Input
                value={judul}
                maxLength={TAUTAN_JUDUL_MAX_LENGTH}
                onChange={(event) => setJudul(event.target.value)}
                className={`h-10 ${DIALOG_INPUT_CLASS}`}
                disabled={pending}
              />
            </label>
            {keterangan && (
              <p className="rounded-xl border border-brand-border bg-brand-surface/40 px-4 py-2.5 text-xs font-semibold text-zinc-700">
                {keterangan}
              </p>
            )}
            {peringatan && <p className={CATATAN_KUNING_CLASS}>{peringatan}</p>}

            <PilihanAkses pilihan={pilihan} disabled={pending} onUbah={() => setError('')} />

            {overLimit ? (
              <p className={CATATAN_KUNING_CLASS}>
                Filter menghasilkan {documentCount} dokumen. Maksimal {TAUTAN_MAX_DOKUMEN} per tautan DMS. Persempit periode atau
                kegiatan, atau pakai link Google Drive.
              </p>
            ) : (
              <p className="rounded-xl border border-brand-border bg-bg-surface px-4 py-3 text-sm font-semibold text-zinc-700">
                {documentCount} dokumen akan dimasukkan ke tautan.
              </p>
            )}
            {error && (
              <p role="alert" className={CATATAN_MERAH_CLASS} ref={element => element?.scrollIntoView({ block: 'nearest' })}>{error}</p>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {created ? (
            <Button type="button" className={DIALOG_PRIMARY_BUTTON_CLASS} onClick={() => onOpenChange(false)}>
              Selesai
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                className={DIALOG_SECONDARY_BUTTON_CLASS}
                disabled={pending}
                onClick={() => onOpenChange(false)}
              >
                Batal
              </Button>
              <Button
                type="button"
                className={DIALOG_PRIMARY_BUTTON_CLASS}
                disabled={pending || !bisaDibuat}
                onClick={() => { void handleCreate() }}
              >
                {pending ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
                {pending ? 'Membuat Tautan...' : 'Buat Tautan'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
