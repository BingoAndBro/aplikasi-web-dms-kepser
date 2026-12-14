/**
 * Pilihan siapa yang bisa membuka tautan, dipakai dialog Bagikan Tautan laporan dan berkas: Link DMS wajib
 * login, Link DMS tanpa login, dan Link Google Drive beserta isian emailnya.
 */
import { useEffect, useRef, useState } from 'react'

import { FormulirEmailArsip } from '#/components/google-drive/FormulirEmailArsip'
import { useArsipPegawai } from '#/components/google-drive/arsip-pegawai'
import { DIALOG_SECONDARY_BUTTON_CLASS } from '#/components/laporan/actionButtonStyles'
import { EmailLuarTautan } from '#/components/laporan/EmailLuarTautan'
import { CATATAN_KUNING_CLASS, CATATAN_MERAH_CLASS, JUDUL_BAGIAN_CLASS } from '#/components/laporan/tautan-ui'
import { Button } from '#/components/ui/button'
import { ApiError, apiFetch } from '#/lib/api-client'
import { GOOGLE_DRIVE_API } from '#/lib/constants/routes'
import { DRIVE_ALASAN_TIDAK_TERSEDIA, type DriveAlasan, type GoogleDriveStatusResponse } from '#/lib/google-drive/shared'
import { TAUTAN_AKSES, TAUTAN_AKSES_LABEL, type LaporanTautanAkses } from '#/lib/laporan/tautan-shared'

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

type DriveInfo = { tersedia: boolean; alasan: DriveAlasan | null; gagalMuat: boolean }

/** Isian satu dialog. Setiap kali dialog dibuka pilihannya kembali ke Wajib login; yang lain dipilih lagi dengan sadar. */
export function usePilihanAkses(open: boolean) {
  const [akses, setAkses] = useState<LaporanTautanAkses>(TAUTAN_AKSES.LOGIN)
  const [driveInfo, setDriveInfo] = useState<DriveInfo | null>(null)
  const [emailPembuatSiap, setEmailPembuatSiap] = useState(false)
  const [emailLuar, setEmailLuar] = useState<string[]>([])
  const [draf, setDraf] = useState('')

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setAkses(TAUTAN_AKSES.LOGIN)
    setEmailPembuatSiap(false)
    setEmailLuar([])
    setDraf('')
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

  const isDrive = akses === TAUTAN_AKSES.DRIVE
  const driveTersedia = driveInfo?.tersedia === true
  return {
    akses,
    setAkses,
    driveTersedia,
    driveHint: driveInfo === null
      ? 'Memeriksa ketersediaan Google Drive...'
      : driveTersedia
        ? undefined
        : driveInfo.alasan
          ? DRIVE_ALASAN_TIDAK_TERSEDIA[driveInfo.alasan]
          : STATUS_DRIVE_GAGAL_DIMUAT,
    /** Isian untuk jenis yang dipilih sudah lengkap. */
    siap: !isDrive || (driveTersedia && emailPembuatSiap),
    setEmailPembuatSiap,
    /** Email luar yang ikut dikirim; kosong untuk Link DMS. */
    emailLuar: isDrive ? emailLuar : [],
    setEmailLuar,
    draf,
    setDraf,
    /** Email yang sudah diketik tetapi belum ditambahkan. */
    galatDraf: isDrive && draf.trim()
      ? `Email ${draf.trim()} belum ditambahkan. Tekan Tambah dulu, atau kosongkan kolomnya.`
      : null,
    /** 409 + kode: Drive berhenti tersedia sejak dialog dibuka (mis. akun diputus Admin). */
    tanggapiGalat(error: unknown) {
      const alasan = driveAlasanFromError(error)
      if (!alasan) return
      setDriveInfo({ tersedia: false, alasan, gagalMuat: false })
      setAkses(TAUTAN_AKSES.LOGIN)
    },
  }
}

export function PilihanAkses({ pilihan, disabled, onUbah, sudahAktif = [] }: {
  pilihan: ReturnType<typeof usePilihanAkses>
  disabled: boolean
  onUbah: () => void
  /** Jenis yang sudah punya tautan aktif: tetap bisa dipilih, tetapi tanpa isian baru. */
  sudahAktif?: readonly LaporanTautanAkses[]
}) {
  const { akses } = pilihan
  const aktif = (jenis: LaporanTautanAkses) => sudahAktif.includes(jenis)
  const opsi = (jenis: LaporanTautanAkses) => ({
    selected: akses === jenis,
    onSelect: () => { pilihan.setAkses(jenis); onUbah() },
  })
  const HINT_AKTIF = 'Sudah dibagikan'

  return (
    <>
      <fieldset disabled={disabled}>
        <legend className="sr-only">Siapa yang dapat membuka</legend>
        <div role="radiogroup" aria-label="Jenis akses tautan" className="space-y-3">
          <div className="space-y-1.5">
            <p className={JUDUL_BAGIAN_CLASS}>Link DMS (hanya dari jaringan kantor)</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <AksesOption
                {...opsi(TAUTAN_AKSES.LOGIN)}
                title="Wajib login"
                description="Semua pengguna DMS."
                hint={aktif(TAUTAN_AKSES.LOGIN) ? HINT_AKTIF : undefined}
              />
              <AksesOption
                {...opsi(TAUTAN_AKSES.PUBLIK)}
                title="Tanpa login"
                description="Siapa saja di jaringan kantor yang memegang tautannya."
                hint={aktif(TAUTAN_AKSES.PUBLIK) ? HINT_AKTIF : undefined}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <p className={JUDUL_BAGIAN_CLASS}>Link Google Drive (bisa dari mana saja)</p>
            <AksesOption
              {...opsi(TAUTAN_AKSES.DRIVE)}
              title={TAUTAN_AKSES_LABEL.DRIVE}
              description="Pegawai yang punya akses arsip, dan email luar yang Anda tambahkan."
              disabled={!pilihan.driveTersedia && !aktif(TAUTAN_AKSES.DRIVE)}
              hint={aktif(TAUTAN_AKSES.DRIVE) ? HINT_AKTIF : pilihan.driveHint}
            />
          </div>
        </div>
      </fieldset>
      {akses === TAUTAN_AKSES.PUBLIK && !aktif(akses) && (
        <p className={CATATAN_KUNING_CLASS}>
          Dokumennya dapat dilihat dan diunduh tanpa login dan tanpa jejak siapa yang membuka. Bila server DMS
          sedang dibuka ke internet, misalnya lewat ngrok, tautan ini benar-benar terbuka untuk siapa saja.
          Bagikan hanya ke pihak yang berhak.
        </p>
      )}
      {akses === TAUTAN_AKSES.DRIVE && !aktif(akses) && (
        <>
          <p className={CATATAN_KUNING_CLASS}>
            Semua pegawai yang punya akses arsip bisa melihat judul dan isi tautan ini di Google Drive.
          </p>
          <EmailPembuat onSiap={pilihan.setEmailPembuatSiap} />
          <EmailLuarTautan
            emails={pilihan.emailLuar.map(email => ({ id: email, email }))}
            draf={pilihan.draf}
            onDraf={(draf) => { pilihan.setDraf(draf); onUbah() }}
            disabled={disabled}
            onTambah={email => pilihan.setEmailLuar(current => [...current, email])}
            onHapus={({ email }) => pilihan.setEmailLuar(current => current.filter(row => row !== email))}
          />
        </>
      )}
    </>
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

/** Satu kartu pilihan. */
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
