/**
 * "Bagikan Tautan" di halaman laporan (Laporan Saya dan Laporan Kinerja): membuat satu
 * tautan permanen berisi dokumen yang sedang ditampilkan. Dua link DMS (Wajib login, Tanpa login) hanya
 * bisa dibuka dari jaringan kantor; link Google Drive bisa dibuka dari mana saja oleh pegawai yang punya
 * akses arsip dan email luar yang ditambahkan pembuatnya.
 * Lihat src/lib/laporan/tautan.ts untuk aturan aksesnya.
 */
import { useEffect, useRef, useState } from 'react'
import { History, Link2, Loader2 } from 'lucide-react'

import { FormulirEmailArsip } from '#/components/google-drive/FormulirEmailArsip'
import { useArsipPegawai } from '#/components/google-drive/arsip-pegawai'
import {
  ACTION_BUTTON_ICON_CLASS,
  DIALOG_INPUT_CLASS,
  DIALOG_PRIMARY_BUTTON_CLASS,
  DIALOG_SECONDARY_BUTTON_CLASS,
  TOOLBAR_ACTION_BUTTON_CLASS,
} from '#/components/laporan/actionButtonStyles'
import { EmailLuarTautan } from '#/components/laporan/EmailLuarTautan'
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
import { ApiError, apiFetch } from '#/lib/api-client'
import { apiMutation } from '#/lib/api-mutation'
import { GOOGLE_DRIVE_API } from '#/lib/constants/routes'
import { DRIVE_ALASAN_TIDAK_TERSEDIA, type DriveAlasan, type GoogleDriveStatusResponse } from '#/lib/google-drive/shared'
import {
  TAUTAN_AKSES,
  TAUTAN_AKSES_LABEL,
  TAUTAN_JUDUL_MAX_LENGTH,
  TAUTAN_MAX_DOKUMEN,
  resolveTautanUrl,
  type LaporanTautanAkses,
  type LaporanTautanSumber,
  type TautanCreateResponse,
} from '#/lib/laporan/tautan-shared'

const STATUS_DRIVE_GAGAL_DIMUAT = 'Status Google Drive tidak dapat dimuat'

/** `kode` alasan pada 409 "Google Drive tidak tersedia" saat membuat tautan DRIVE. */
function driveAlasanFromError(err: unknown): DriveAlasan | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null
  const payload = err.payload
  if (payload && typeof payload === 'object' && 'kode' in payload && typeof payload.kode === 'string'
    && Object.hasOwn(DRIVE_ALASAN_TIDAK_TERSEDIA, payload.kode)) {
    return payload.kode as DriveAlasan
  }
  return null
}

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
      <RiwayatTautanDialog open={historyOpen} onOpenChange={setHistoryOpen} sumber={sumber} />
    </>
  )
}

type DriveInfo = { tersedia: boolean; alasan: DriveAlasan | null; gagalMuat: boolean }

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
  const [akses, setAkses] = useState<LaporanTautanAkses>(TAUTAN_AKSES.LOGIN)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [driveInfo, setDriveInfo] = useState<DriveInfo | null>(null)
  const [emailPembuatSiap, setEmailPembuatSiap] = useState(false)
  const [emailLuar, setEmailLuar] = useState<string[]>([])
  const [drafEmail, setDrafEmail] = useState('')
  const [created, setCreated] = useState<TautanDibuat | null>(null)
  const isDrive = akses === TAUTAN_AKSES.DRIVE
  const documentCount = dokumenIds.length + manualArsipIds.length
  // Batas tautan DMS mengikuti "Unduh Semua"; folder Google Drive tidak punya batas itu.
  const overLimit = !isDrive && documentCount > TAUTAN_MAX_DOKUMEN

  // Setiap kali dibuka: mulai dari langkah 1 dengan judul sesuai filter terkini.
  // Jenis akses selalu kembali ke Wajib login; yang lain harus dipilih lagi dengan sadar.
  useEffect(() => {
    if (!open) return
    setJudul(defaultJudul)
    setAkses(TAUTAN_AKSES.LOGIN)
    setError('')
    setCreated(null)
    setEmailPembuatSiap(false)
    setEmailLuar([])
    setDrafEmail('')
  }, [open, defaultJudul])

  // Ketersediaan kartu Google Drive dimuat ulang setiap dialog dibuka.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setDriveInfo(null)
    apiFetch<GoogleDriveStatusResponse>(GOOGLE_DRIVE_API.STATUS)
      .then((data) => {
        if (!cancelled) setDriveInfo({ tersedia: data.tersedia, alasan: data.alasan, gagalMuat: false })
      })
      .catch(() => {
        if (!cancelled) setDriveInfo({ tersedia: false, alasan: null, gagalMuat: true })
      })
    return () => { cancelled = true }
  }, [open])

  const driveTersedia = driveInfo?.tersedia === true
  const driveHint = driveInfo === null
    ? 'Memeriksa ketersediaan Google Drive...'
    : driveTersedia
      ? undefined
      : driveInfo.alasan
        ? DRIVE_ALASAN_TIDAK_TERSEDIA[driveInfo.alasan]
        : STATUS_DRIVE_GAGAL_DIMUAT
  const bisaDibuat = documentCount > 0 && Boolean(judul.trim()) && !overLimit && (!isDrive || (driveTersedia && emailPembuatSiap))

  async function handleCreate() {
    if (!bisaDibuat) return
    if (isDrive && drafEmail.trim()) {
      setError(`Email ${drafEmail.trim()} belum ditambahkan. Tekan Tambah dulu, atau kosongkan kolomnya.`)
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
          email_luar: isDrive ? emailLuar : [],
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
      // 409 + kode: Drive berhenti tersedia sejak dialog dibuka (mis. akun diputus Admin).
      const alasan = driveAlasanFromError(err)
      if (alasan) {
        setDriveInfo({ tersedia: false, alasan, gagalMuat: false })
        setAkses(TAUTAN_AKSES.LOGIN)
      }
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

            <fieldset disabled={pending}>
              <legend className="sr-only">Siapa yang dapat membuka</legend>
              <div role="radiogroup" aria-label="Jenis akses tautan" className="space-y-3">
                <div className="space-y-1.5">
                  <p className={JUDUL_BAGIAN_CLASS}>Link DMS (hanya dari jaringan kantor)</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <AksesOption
                      selected={akses === TAUTAN_AKSES.LOGIN}
                      onSelect={() => setAkses(TAUTAN_AKSES.LOGIN)}
                      title="Wajib login"
                      description="Semua pengguna DMS."
                    />
                    <AksesOption
                      selected={akses === TAUTAN_AKSES.PUBLIK}
                      onSelect={() => setAkses(TAUTAN_AKSES.PUBLIK)}
                      title="Tanpa login"
                      description="Siapa saja di jaringan kantor yang memegang tautannya."
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <p className={JUDUL_BAGIAN_CLASS}>Link Google Drive (bisa dari mana saja)</p>
                  <AksesOption
                    selected={isDrive}
                    onSelect={() => setAkses(TAUTAN_AKSES.DRIVE)}
                    title={TAUTAN_AKSES_LABEL.DRIVE}
                    description="Pegawai yang punya akses arsip, dan email luar yang Anda tambahkan."
                    disabled={!driveTersedia}
                    hint={driveHint}
                  />
                </div>
              </div>
            </fieldset>
            {akses === TAUTAN_AKSES.PUBLIK && (
              <p className={CATATAN_KUNING_CLASS}>
                Dokumennya dapat dilihat dan diunduh tanpa login dan tanpa jejak siapa yang membuka. Bila server DMS
                sedang dibuka ke internet, misalnya lewat ngrok, tautan ini benar-benar terbuka untuk siapa saja.
                Bagikan hanya ke pihak yang berhak.
              </p>
            )}
            {isDrive && (
              <>
                <p className={CATATAN_KUNING_CLASS}>
                  Semua pegawai yang punya akses arsip bisa melihat judul dan isi tautan ini di Google Drive.
                </p>
                <EmailPembuat onSiap={setEmailPembuatSiap} />
                <EmailLuarTautan
                  emails={emailLuar.map(email => ({ id: email, email }))}
                  draf={drafEmail}
                  onDraf={(draf) => { setDrafEmail(draf); setError('') }}
                  disabled={pending}
                  onTambah={email => setEmailLuar(current => [...current, email])}
                  onHapus={({ email }) => setEmailLuar(current => current.filter(row => row !== email))}
                />
              </>
            )}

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

/** Pembuat yang belum mengisi email Google-nya mengisinya di sini, supaya ia sendiri bisa membuka tautannya. */
function EmailPembuat({ onSiap }: { onSiap: (siap: boolean) => void }) {
  const { arsip, gagal, muat } = useArsipPegawai()
  const inputRef = useRef<HTMLInputElement>(null)
  const siap = arsip !== null && (arsip.email !== null || arsip.boleh_kosong)
  useEffect(() => { onSiap(siap) }, [siap, onSiap])

  if (siap) return null
  if (!arsip) {
    return gagal
      ? (
          <div role="alert" className={`${CATATAN_MERAH_CLASS} flex flex-wrap items-center justify-between gap-2`}>
            <p>Email Google Anda belum bisa diperiksa.</p>
            <Button type="button" variant="outline" className={DIALOG_SECONDARY_BUTTON_CLASS} onClick={() => { void muat() }}>Coba lagi</Button>
          </div>
        )
      : <div className="h-16 animate-pulse rounded-xl bg-zinc-100" role="status" aria-label="Memeriksa email Google Anda" />
  }
  return (
    <div className="space-y-3 rounded-xl border border-info-border bg-info-surface/50 px-4 py-3">
      <p className="text-sm font-bold text-zinc-950">Isi email Google Anda dulu supaya Anda bisa membuka tautan ini.</p>
      <FormulirEmailArsip awal={arsip.email_awal ?? ''} inputRef={inputRef} onTersimpan={muat} />
    </div>
  )
}

function AksesOption({
  selected,
  onSelect,
  title,
  description,
  disabled = false,
  hint,
}: {
  selected: boolean
  onSelect: () => void
  title: string
  description: string
  disabled?: boolean
  /** Alasan kartu nonaktif (mis. Google Drive belum dikonfigurasi). */
  hint?: string
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-disabled={disabled}
      disabled={disabled}
      onClick={onSelect}
      className={[
        'w-full rounded-xl border px-3 py-2.5 text-left outline-none transition focus-visible:ring-4 focus-visible:ring-brand-border/60',
        disabled
          ? 'cursor-not-allowed border-zinc-200 bg-zinc-50 opacity-70'
          : selected
            ? 'border-brand-solid bg-brand-surface ring-2 ring-brand-border'
            : 'border-zinc-200 bg-bg-surface hover:border-brand-border-strong hover:bg-brand-surface/60',
      ].join(' ')}
    >
      <span className="block text-sm font-bold text-zinc-950">{title}</span>
      <span className="mt-0.5 block text-xs font-medium text-zinc-600">{description}</span>
      {hint && <span className="mt-1 block text-[11px] font-semibold text-zinc-500">{hint}</span>}
    </button>
  )
}
