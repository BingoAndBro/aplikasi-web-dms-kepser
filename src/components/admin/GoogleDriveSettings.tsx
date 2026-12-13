/**
 * Admin → Pengaturan → bagian "Google Drive" (SPEC 10.3): menghubungkan,
 * mengganti, menghubungkan ulang, dan memutus akun Google tempat arsip kantor
 * disimpan, memantau arsipnya, serta menangani salinan yang perlu dihapus
 * manual di Drive.
 *
 * Berbeda dengan tema/identitas, aksi di sini TIDAK memaksa logout. ADMIN
 * tidak melihat daftar dokumen: yang tampil hanya judul tautan, nama folder,
 * email akun, dan jumlah dokumen.
 */
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { CloudUpload, ExternalLink, Loader2, RefreshCw, Unplug } from 'lucide-react'

import { ArsipDriveCard } from '#/components/admin/ArsipDriveCard'
import {
  adminDialogBodyClassName,
  adminDialogCancelButtonClassName,
  adminDialogContentClassName,
  adminDialogFooterClassName,
  adminDialogHeaderClassName,
  adminDialogSubmitButtonClassName,
  adminFormLabelClassName,
  adminPrimaryActionClassName,
  adminTextareaClassName,
  AdminConfirmationDialog,
} from '#/components/admin/AdminPagePrimitives'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { LoadingState } from '#/components/ui/LoadingState'
import { ApiError, apiFetch } from '#/lib/api-client'
import { apiMutation } from '#/lib/api-mutation'
import { GOOGLE_DRIVE_API } from '#/lib/constants/routes'
import {
  DRIVE_PESAN_GALAT,
  type DokumenPerluHapus,
  type GoogleDriveAdminResponse,
  type GoogleDriveAkunSummary,
  type MulaiHubungMode,
  type PerluHapusManualItem,
} from '#/lib/google-drive/shared'
import { cn } from '#/lib/utils'

const CARD_CLASS = 'space-y-4 rounded-[18px] border border-border-default bg-white p-5'
const SECONDARY_BUTTON_CLASS = 'h-10 rounded-full border-border-default bg-white px-4 text-sm font-bold text-text-strong hover:bg-slate-50'
const DANGER_BUTTON_CLASS = 'h-10 rounded-full border-danger-border bg-white px-4 text-sm font-bold text-danger-text hover:bg-danger-surface'
const BADGE_CLASS = 'rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.08em]'

const MODE_JUDUL: Record<MulaiHubungMode, string> = {
  HUBUNGKAN: 'Hubungkan akun Google',
  GANTI: 'Ganti akun',
  HUBUNGKAN_ULANG: 'Hubungkan ulang',
}

/** Selama arsip masih dikerjakan, angkanya diperbarui sendiri. */
const JEDA_PERBARUI_MS = 10_000

type HubungPanel = { mode: MulaiHubungMode; akunId?: string; email?: string }
type PutusTarget = { akun: GoogleDriveAkunSummary; permanen: boolean }

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const payload = error.payload
    if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') {
      return payload.error
    }
  }
  return error instanceof Error && error.message ? error.message : fallback
}

export function GoogleDriveSettings() {
  const { showToast } = useAppToast()
  const [data, setData] = useState<GoogleDriveAdminResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [panel, setPanel] = useState<HubungPanel | null>(null)
  const [authUrl, setAuthUrl] = useState<string | null>(null)
  const [alamat, setAlamat] = useState('')
  const [panelError, setPanelError] = useState('')
  const [mulaiPending, setMulaiPending] = useState(false)
  const [simpanPending, setSimpanPending] = useState(false)
  const alamatRef = useRef<HTMLTextAreaElement>(null)

  const [putusTarget, setPutusTarget] = useState<PutusTarget | null>(null)
  const [putusPending, setPutusPending] = useState(false)
  const [retryPending, setRetryPending] = useState(false)

  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const result = await apiFetch<GoogleDriveAdminResponse>(GOOGLE_DRIVE_API.ADMIN)
      if (mounted.current) setData(result)
    } catch (err) {
      if (mounted.current) setLoadError(errorMessage(err, 'Gagal memuat pengaturan Google Drive'))
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const arsipBerjalan = Boolean(data?.arsip && (data.arsip.menunggu > 0 || data.arsip.pemeriksaan.berjalan))
  useEffect(() => {
    if (!arsipBerjalan) return
    const timer = setInterval(() => { void load() }, JEDA_PERBARUI_MS)
    return () => clearInterval(timer)
  }, [arsipBerjalan, load])

  function openPanel(next: HubungPanel) {
    setPanel(next)
    setAuthUrl(null)
    setAlamat('')
    setPanelError('')
  }

  function closePanel() {
    if (mulaiPending || simpanPending) return
    setPanel(null)
    setAuthUrl(null)
    setAlamat('')
    setPanelError('')
  }

  // Langkah 1: minta URL login (state + PKCE dibuat server), buka di tab baru.
  async function handleMulai() {
    if (!panel) return
    setMulaiPending(true)
    setPanelError('')
    try {
      const { auth_url } = await apiMutation<{ auth_url: string }>(GOOGLE_DRIVE_API.MULAI_HUBUNG, {
        body: panel.mode === 'HUBUNGKAN_ULANG'
          ? { mode: panel.mode, akun_id: panel.akunId }
          : { mode: panel.mode },
      })
      setAuthUrl(auth_url)
      // Saat ADMIN kembali dari tab Google, kursor sudah di kolom tempel.
      alamatRef.current?.focus()
      window.open(auth_url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      setPanelError(errorMessage(err, 'Gagal membuka halaman login Google'))
    } finally {
      setMulaiPending(false)
    }
  }

  // Langkah 2: alamat 127.0.0.1 yang gagal dimuat ditempel; server menukar kodenya.
  async function handleSimpan() {
    if (!alamat.trim()) return
    setSimpanPending(true)
    setPanelError('')
    try {
      const result = await apiMutation<{ akun: { email: string } }>(GOOGLE_DRIVE_API.HUBUNGKAN, {
        body: { alamat: alamat.trim() },
      })
      showToast({ title: 'Akun terhubung', description: `Dokumen mulai disalin ke ${result.akun.email}. Kemajuannya tampil di Arsip dokumen.`, variant: 'success' })
      setSimpanPending(false)
      setPanel(null)
      setAuthUrl(null)
      setAlamat('')
      await load()
    } catch (err) {
      setPanelError(errorMessage(err, 'Gagal menghubungkan akun Google'))
      setSimpanPending(false)
    }
  }

  async function handlePutuskan() {
    if (!putusTarget) return
    setPutusPending(true)
    try {
      await apiMutation(GOOGLE_DRIVE_API.putuskan(putusTarget.akun.id), { body: { konfirmasi: true } })
      showToast({ title: 'Akun diputus', description: `${putusTarget.akun.email} tidak lagi dipakai aplikasi.`, variant: 'success' })
      setPutusTarget(null)
      await load()
    } catch (err) {
      showToast({ title: 'Gagal', description: errorMessage(err, 'Gagal memutus akun Google Drive'), variant: 'error' })
    } finally {
      setPutusPending(false)
    }
  }

  async function handleCobaLagiPenghapusan() {
    setRetryPending(true)
    try {
      const { jumlah } = await apiMutation<{ jumlah: number }>(GOOGLE_DRIVE_API.COBA_LAGI_PENGHAPUSAN)
      showToast({
        title: jumlah > 0 ? 'Penghapusan dijadwalkan ulang' : 'Tidak ada yang dicoba lagi',
        description: jumlah > 0
          ? `${jumlah} pekerjaan penghapusan dicoba lagi.`
          : 'Penghapusan yang tersisa tidak bisa dicoba lagi (mis. akunnya sudah diputus).',
        variant: jumlah > 0 ? 'success' : 'warning',
      })
      await load()
    } catch (err) {
      showToast({ title: 'Gagal', description: errorMessage(err, 'Gagal mencoba lagi penghapusan'), variant: 'error' })
    } finally {
      setRetryPending(false)
    }
  }

  return (
    <section className={CARD_CLASS} aria-labelledby="google-drive-settings-title">
      <div className="flex items-center gap-2">
        <CloudUpload size={16} className="text-brand-icon" />
        <h2 id="google-drive-settings-title" className="text-sm font-extrabold text-text-strong">Google Drive</h2>
      </div>
      <p className="text-xs font-medium text-text-muted">
        Akun Google tempat arsip dokumen kantor disimpan. Perubahan di bagian ini tidak membuat Anda keluar dari aplikasi.
      </p>

      {loading && !data ? (
        <LoadingState variant="list" label="Memuat pengaturan Google Drive" />
      ) : loadError && !data ? (
        <div className="space-y-3 rounded-[14px] border border-danger-border bg-danger-surface px-4 py-3">
          <p className="text-sm font-semibold text-danger-text">{loadError}</p>
          <Button type="button" variant="outline" className={SECONDARY_BUTTON_CLASS} onClick={() => { void load() }}>
            <RefreshCw size={14} />
            Muat ulang
          </Button>
        </div>
      ) : data && !data.dikonfigurasi ? (
        <div className="space-y-2 rounded-[14px] border border-info-border bg-info-surface px-4 py-3 text-info-text">
          <p className="text-sm font-semibold">Fitur Google Drive belum dikonfigurasi.</p>
          <p className="text-xs font-medium">
            Isi variabel <code className="font-mono">GOOGLE_OAUTH_CLIENT_ID</code>, <code className="font-mono">GOOGLE_OAUTH_CLIENT_SECRET</code>,
            {' '}dan <code className="font-mono">DMS_DRIVE_TOKEN_KEY</code> di berkas env server, lalu jalankan ulang aplikasi.
          </p>
        </div>
      ) : data ? (
        <div className="space-y-4">
          {loadError && (
            <p className="rounded-[14px] border border-danger-border bg-danger-surface px-4 py-2.5 text-xs font-semibold text-danger-text">{loadError}</p>
          )}

          {data.akun_aktif ? (
            <AkunAktifRow
              akun={data.akun_aktif}
              onGanti={() => openPanel({ mode: 'GANTI' })}
              onHubungkanUlang={(akun) => openPanel({ mode: 'HUBUNGKAN_ULANG', akunId: akun.id, email: akun.email })}
              onPutuskan={(akun) => setPutusTarget({ akun, permanen: false })}
            />
          ) : (
            <div className="flex flex-col gap-3 rounded-[14px] border border-border-default px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-semibold text-text-body">Belum ada akun Google Drive terhubung.</p>
              <Button
                type="button"
                className={adminPrimaryActionClassName}
                onClick={() => openPanel({ mode: 'HUBUNGKAN' })}
              >
                Hubungkan akun Google
              </Button>
            </div>
          )}

          {data.akun_aktif && data.arsip && (
            <ArsipDriveCard
              arsip={data.arsip}
              bisaDijalankan={!data.akun_aktif.perlu_hubung_ulang}
              onBerubah={load}
              pesanGalat={errorMessage}
            />
          )}

          {data.akun_lain.length > 0 && (
            <div className="space-y-2">
              <p className={adminFormLabelClassName}>Akun tidak aktif</p>
              {data.akun_lain.map((akun) => (
                <div
                  key={akun.id}
                  className="flex flex-col gap-3 rounded-[14px] border border-border-default px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-text-strong">{akun.email}</p>
                    <p className="text-xs font-medium text-text-muted">
                      {`${akun.jumlah_tautan_aktif} tautan Drive aktif · ${akun.jumlah_job_gagal} pekerjaan gagal`}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className={DANGER_BUTTON_CLASS}
                    onClick={() => setPutusTarget({ akun, permanen: true })}
                  >
                    <Unplug size={14} />
                    Putuskan permanen
                  </Button>
                </div>
              ))}
            </div>
          )}

          <PerluHapusManual
            items={data.perlu_hapus_manual}
            dokumen={data.dokumen_perlu_hapus}
            retryPending={retryPending}
            onRetry={() => { void handleCobaLagiPenghapusan() }}
          />
        </div>
      ) : null}

      {panel && (
        // Dialog, bukan panel di bawah tombol: langkahnya langsung terlihat dan tetap
        // terbuka saat ADMIN berpindah ke tab Google dan kembali.
        <Dialog open onOpenChange={(open) => { if (!open) closePanel() }} disablePointerDismissal>
          <DialogContent className={cn(adminDialogContentClassName, 'overflow-y-auto sm:max-w-[560px]')}>
            <DialogHeader className={adminDialogHeaderClassName}>
              <DialogTitle>{MODE_JUDUL[panel.mode]}</DialogTitle>
              <DialogDescription>Ikuti tiga langkah berikut. Jendela ini tetap terbuka saat Anda pindah tab.</DialogDescription>
            </DialogHeader>

            <div className={adminDialogBodyClassName}>
              {panel.mode === 'GANTI' && (
                <p className="rounded-[14px] border border-warning-border bg-warning-surface px-4 py-2.5 text-xs font-semibold text-warning-text">
                  Seluruh arsip akan diunggah ulang ke akun baru dan link dokumennya berubah. Link lama tetap menunjuk ke akun lama.
                </p>
              )}
              <ol className="space-y-5">
                <Langkah nomor={1} judul="Login ke Google">
                  <p className="text-xs font-medium text-text-muted">
                    {panel.email
                      ? <>Pilih akun <strong className="break-all text-text-strong">{panel.email}</strong>, akun yang sama seperti sebelumnya.</>
                      : 'Pilih akun Google yang akan menyimpan salinan dokumen.'}
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Button
                      type="button"
                      variant={authUrl ? 'outline' : 'default'}
                      className={authUrl ? SECONDARY_BUTTON_CLASS : adminDialogSubmitButtonClassName}
                      disabled={mulaiPending || simpanPending}
                      onClick={() => { void handleMulai() }}
                    >
                      {mulaiPending ? <Loader2 size={14} className="animate-spin" /> : <ExternalLink size={14} />}
                      Buka halaman login Google
                    </Button>
                    {authUrl && (
                      <a
                        href={authUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-semibold text-brand-text underline underline-offset-2"
                      >
                        Tab tidak terbuka? Klik di sini.
                      </a>
                    )}
                  </div>
                </Langkah>

                <Langkah nomor={2} judul="Klik Izinkan, lalu salin alamatnya">
                  <p className="text-xs font-medium text-text-muted">
                    Setelah itu tab Google akan menampilkan halaman <strong className="text-text-strong">gagal dimuat</strong>. Itu normal.
                    Salin seluruh alamat di bagian atas peramban, yang diawali{' '}
                    <code className="font-mono">http://127.0.0.1:53682</code>.
                  </p>
                </Langkah>

                <Langkah nomor={3} judul="Tempel alamat di sini">
                  <label htmlFor="google-drive-alamat" className="sr-only">Tempel alamat dari tab yang gagal dimuat</label>
                  <textarea
                    ref={alamatRef}
                    id="google-drive-alamat"
                    value={alamat}
                    onChange={(event) => setAlamat(event.target.value)}
                    maxLength={2048}
                    rows={3}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="http://127.0.0.1:53682/?state=...&code=..."
                    className={cn(adminTextareaClassName, 'font-mono text-xs')}
                    disabled={simpanPending}
                  />
                </Langkah>
              </ol>

              {panelError && (
                <p role="alert" className="rounded-[14px] border border-danger-border bg-danger-surface px-4 py-2.5 text-sm font-semibold text-danger-text">
                  {panelError}
                </p>
              )}
            </div>

            <DialogFooter className={adminDialogFooterClassName}>
              <Button
                type="button"
                variant="outline"
                className={adminDialogCancelButtonClassName}
                disabled={mulaiPending || simpanPending}
                onClick={closePanel}
              >
                Batal
              </Button>
              <Button
                type="button"
                className={adminDialogSubmitButtonClassName}
                disabled={!alamat.trim() || simpanPending || mulaiPending}
                onClick={() => { void handleSimpan() }}
              >
                {simpanPending && <Loader2 size={14} className="animate-spin" />}
                {simpanPending ? 'Menghubungkan...' : 'Hubungkan'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <AdminConfirmationDialog
        open={putusTarget !== null}
        onOpenChange={(open) => { if (!open && !putusPending) setPutusTarget(null) }}
        title={putusTarget?.permanen ? 'Putuskan permanen akun ini?' : 'Putuskan akun Google Drive?'}
        tone="destructive"
        icon={<Unplug size={18} />}
        confirmLabel={putusPending ? 'Memutus...' : (putusTarget?.permanen ? 'Putuskan permanen' : 'Putuskan')}
        cancelLabel="Batal"
        loading={putusPending}
        onCancel={() => { if (!putusPending) setPutusTarget(null) }}
        onConfirm={() => { void handlePutuskan() }}
      >
        {putusTarget && (
          <>
            Akun <strong className="break-all text-text-strong">{putusTarget.akun.email}</strong> memiliki
            {' '}<strong className="text-text-strong">{putusTarget.akun.jumlah_tautan_aktif} tautan Google Drive aktif</strong>.
            {' '}{putusTarget.permanen ? '' : 'Arsip dokumen berhenti diperbarui. '}
            Salinan yang sudah ada tetap di Google Drive, dan dokumen yang dihapus di DMS tidak ikut terhapus di sana sampai akun
            yang sama dihubungkan lagi. Arsipnya lalu dilanjutkan, tidak diunggah ulang dari awal.
            {!putusTarget.permanen && ' Tautan baru tujuan Google Drive juga tidak bisa dibuat sampai ada akun yang terhubung.'}
          </>
        )}
      </AdminConfirmationDialog>
    </section>
  )
}

function Langkah({ nomor, judul, children }: { nomor: number; judul: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden="true"
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-surface text-xs font-extrabold text-brand-text"
      >
        {nomor}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-extrabold leading-6 text-text-strong">{judul}</p>
        {children}
      </div>
    </li>
  )
}

function AkunAktifRow({
  akun,
  onGanti,
  onHubungkanUlang,
  onPutuskan,
}: {
  akun: GoogleDriveAkunSummary
  onGanti: () => void
  onHubungkanUlang: (akun: GoogleDriveAkunSummary) => void
  onPutuskan: (akun: GoogleDriveAkunSummary) => void
}) {
  return (
    <div className="space-y-3 rounded-[14px] border border-border-default px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 truncate text-sm font-bold text-text-strong">{akun.email}</p>
        <span className={akun.perlu_hubung_ulang
          ? `${BADGE_CLASS} border-warning-border bg-warning-surface text-warning-text`
          : `${BADGE_CLASS} border-success-border bg-success-surface text-success-text`}
        >
          {akun.perlu_hubung_ulang ? 'Perlu dihubungkan ulang' : 'Terhubung'}
        </span>
      </div>
      <p className="text-xs font-medium text-text-muted">
        {`${akun.jumlah_tautan_aktif} tautan Drive aktif · ${akun.jumlah_job_gagal} pekerjaan gagal`}
      </p>
      <div className="flex flex-wrap gap-2">
        {akun.perlu_hubung_ulang && (
          <Button
            type="button"
            className={adminPrimaryActionClassName}
            onClick={() => onHubungkanUlang(akun)}
          >
            Hubungkan ulang
          </Button>
        )}
        <Button type="button" variant="outline" className={SECONDARY_BUTTON_CLASS} onClick={onGanti}>
          Ganti akun
        </Button>
        <Button type="button" variant="outline" className={DANGER_BUTTON_CLASS} onClick={() => onPutuskan(akun)}>
          <Unplug size={14} />
          Putuskan
        </Button>
      </div>
    </div>
  )
}

function PerluHapusManual({
  items,
  dokumen,
  retryPending,
  onRetry,
}: {
  items: PerluHapusManualItem[]
  dokumen: DokumenPerluHapus[]
  retryPending: boolean
  onRetry: () => void
}) {
  if (items.length === 0 && dokumen.length === 0) return null

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className={adminFormLabelClassName}>Perlu dihapus manual di Drive</p>
        {items.length > 0 && (
          <Button type="button" variant="outline" className={SECONDARY_BUTTON_CLASS} disabled={retryPending} onClick={onRetry}>
            {retryPending ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            Coba lagi penghapusan yang gagal
          </Button>
        )}
      </div>
      <p className="text-[11px] font-medium text-text-muted">
        Penghapusan salinan di bawah ini gagal. Selama belum terhapus, link Google Drive-nya masih bisa dibuka.
        Hapus foldernya sendiri di Google Drive akun yang disebut, atau coba lagi.
      </p>
      <ul className="space-y-2">
        {dokumen.map((item) => (
          <li key={item.email_akun} className="rounded-[14px] border border-warning-border bg-warning-surface px-4 py-3 text-warning-text">
            <p className="text-sm font-bold">{item.jumlah} dokumen sudah dihapus di DMS, tetapi salinannya masih ada di Drive</p>
            <p className="mt-0.5 break-all text-xs font-medium">{item.email_akun}</p>
            <p className="mt-0.5 text-xs font-medium">
              Bila akun ini sudah diputus, hubungkan lagi supaya DMS menghapusnya. Bila masih terhubung, DMS mencoba lagi setiap hari.
            </p>
          </li>
        ))}
        {items.map((item) => (
          <li key={item.job_id} className="rounded-[14px] border border-warning-border bg-warning-surface px-4 py-3 text-warning-text">
            <p className="text-sm font-bold">{item.judul_tautan}</p>
            <p className="mt-0.5 text-xs font-medium">
              {`Folder "${item.nama_folder}" · ${item.email_akun}`}
            </p>
            <p className="mt-0.5 text-xs font-medium">
              {item.jumlah_file === null ? 'Seluruh folder' : `${item.jumlah_file} file di folder`}
              {' · '}
              {item.kategori ? DRIVE_PESAN_GALAT[item.kategori] : 'Penyebab tidak diketahui'}
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}
