/** Bagian "Arsip Kantor di Google Drive" di Profil. Tidak dirender untuk ADMIN. */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FolderOpen, Loader2, Mail } from 'lucide-react'

import { HASH_EMAIL_ARSIP, HASH_GANTI_EMAIL } from '#/components/dashboard/KartuArsipDrive'
import { CekBukaArsip, TombolBukaArsip, useArsipPegawai } from '#/components/google-drive/arsip-pegawai'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { ConfirmDialog } from '#/components/ui/ConfirmDialog'
import { Input } from '#/components/ui/input'
import { ApiError, apiMutation } from '#/lib/api-mutation'
import { GOOGLE_DRIVE_API } from '#/lib/constants/routes'
import { emailArsipRequestSchema } from '#/lib/schemas/google-drive'

const TOMBOL_KEDUA = 'h-10 rounded-xl px-4 text-sm font-bold'
const pesanGalat = (error: unknown) =>
  error instanceof ApiError && error.message ? error.message : 'Email belum tersimpan. Coba lagi.'

export function EmailArsipSection({ onEmailBerubah }: { onEmailBerubah: (email: string | null) => void }) {
  const { showToast } = useAppToast()
  const { arsip, gagal, muat } = useArsipPegawai()
  const [mengubah, setMengubah] = useState(false)
  const [email, setEmail] = useState<string | null>(null)
  const [galat, setGalat] = useState<string | null>(null)
  const [konfirmasi, setKonfirmasi] = useState<'SIMPAN' | 'KOSONGKAN' | null>(null)
  const [menyimpan, setMenyimpan] = useState(false)
  const bagianRef = useRef<HTMLElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  // Datang dari Beranda: bagian ini langsung terlihat dan kolomnya siap diketik.
  const termuat = arsip !== null
  useEffect(() => {
    const hash = window.location.hash.slice(1)
    if (!termuat || (hash !== HASH_EMAIL_ARSIP && hash !== HASH_GANTI_EMAIL)) return
    if (hash === HASH_GANTI_EMAIL) setMengubah(true)
    bagianRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
  }, [termuat])

  if (gagal && !arsip) return null
  const formulir = arsip !== null && (mengubah || !arsip.email || arsip.keadaan === 'DITOLAK')
  const isian = email ?? arsip?.email_awal ?? ''

  function bukaFormulir() {
    setMengubah(true)
    setGalat(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  function periksa(event: FormEvent) {
    event.preventDefault()
    const hasil = emailArsipRequestSchema.safeParse({ email: isian })
    if (!hasil.success || !hasil.data.email) {
      setGalat(hasil.success ? 'Email wajib diisi' : hasil.error.issues[0].message)
      inputRef.current?.focus()
      return
    }
    setGalat(null)
    setEmail(hasil.data.email)
    setKonfirmasi('SIMPAN')
  }

  async function simpan(tujuan: string) {
    setMenyimpan(true)
    try {
      await apiMutation(GOOGLE_DRIVE_API.ARSIP_EMAIL, { method: 'PUT', body: { email: tujuan } })
      onEmailBerubah(tujuan || null)
      await muat()
      setMengubah(false)
      setEmail(null)
      showToast({
        title: 'Berhasil',
        description: tujuan ? 'Email tersimpan.' : 'Email dikosongkan dan aksesnya dicabut.',
        variant: 'success',
      })
    } catch (error) {
      setGalat(pesanGalat(error))
      if (!tujuan) showToast({ title: 'Gagal', description: pesanGalat(error), variant: 'error' })
    } finally {
      setMenyimpan(false)
      setKonfirmasi(null)
    }
  }

  return (
    <section
      ref={bagianRef}
      id={HASH_EMAIL_ARSIP}
      className="rounded-[24px] border border-brand-border bg-white p-6 shadow-[0_1px_8px_rgba(71,50,22,0.12)]"
    >
      <div className="flex items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-info-surface text-info-text">
          <FolderOpen size={18} />
        </div>
        <div>
          <h3 className="text-base font-black text-text-strong">Arsip Kantor di Google Drive</h3>
          <p className="mt-0.5 text-xs font-semibold text-text-muted">
            {arsip?.boleh_kosong
              ? 'Email Google untuk membuka arsip. Opsional, karena Anda juga bisa memakai akun kantor.'
              : 'Email Google yang Anda pakai untuk membuka semua dokumen yang sudah selesai.'}
          </p>
        </div>
      </div>

      {!arsip && <div className="mt-5 h-11 animate-pulse rounded-xl bg-bg-sunken" aria-hidden="true" />}

      {arsip && (
        <div className="mt-5 space-y-4">
          {arsip.keadaan === 'DITOLAK' && (
            <p role="alert" className="rounded-xl border border-danger-border bg-danger-surface px-4 py-3 text-sm font-semibold text-danger-text">
              Google menolak {arsip.email}. Pastikan emailnya akun Google, lalu simpan lagi atau isi email lain.
            </p>
          )}

          {formulir ? (
            <form onSubmit={periksa} noValidate className="space-y-2">
              <label htmlFor="email-arsip-input" className="block text-xs font-bold text-text-strong">Email Google</label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="email-arsip-input"
                  ref={inputRef}
                  type="email"
                  autoComplete="email"
                  placeholder="nama@gmail.com"
                  value={isian}
                  disabled={menyimpan}
                  aria-invalid={galat !== null}
                  aria-describedby={galat ? 'email-arsip-galat' : undefined}
                  onChange={(event) => { setEmail(event.target.value); setGalat(null) }}
                  className="h-10 sm:max-w-sm"
                />
                <Button type="submit" className="h-10 rounded-xl bg-brand-solid px-5 text-sm font-bold text-white hover:bg-brand-solid-hover" disabled={menyimpan}>
                  Simpan
                </Button>
                {mengubah && arsip.email && arsip.keadaan !== 'DITOLAK' && (
                  <Button type="button" variant="outline" className={TOMBOL_KEDUA} disabled={menyimpan} onClick={() => { setMengubah(false); setEmail(null); setGalat(null) }}>
                    Batal
                  </Button>
                )}
              </div>
              {galat && <p id="email-arsip-galat" role="alert" className="text-xs font-semibold text-danger-text">{galat}</p>}
            </form>
          ) : (
            <p className="flex items-center gap-2 break-all text-sm font-bold text-text-strong">
              <Mail size={15} className="shrink-0 text-text-muted" />
              {arsip.email}
            </p>
          )}

          <div aria-live="polite">
            {arsip.keadaan === 'DIPROSES' && (
              <p className="flex items-center gap-2 text-sm font-semibold text-info-text">
                <Loader2 size={14} className="animate-spin" />
                Akses sedang disiapkan, biasanya kurang dari satu menit.
              </p>
            )}
            {arsip.keadaan === 'BELUM_TERSEDIA' && (
              <p className="text-sm font-medium text-text-muted">
                Arsip belum tersedia, hubungi Admin.{arsip.email ? ' Akses Anda aktif sendiri setelah arsipnya siap.' : ''}
              </p>
            )}
          </div>

          {!formulir && (
            <div className="flex flex-wrap gap-2">
              {arsip.keadaan === 'SIAP' && arsip.url && <TombolBukaArsip url={arsip.url}>Buka Arsip Kantor di Drive</TombolBukaArsip>}
              <Button type="button" variant="outline" className={TOMBOL_KEDUA} onClick={bukaFormulir}>Ganti email</Button>
              {arsip.boleh_kosong && (
                <Button type="button" variant="outline" className={TOMBOL_KEDUA} onClick={() => setKonfirmasi('KOSONGKAN')}>Kosongkan</Button>
              )}
            </div>
          )}
          {!formulir && arsip.keadaan === 'SIAP' && !arsip.bisa_dibuka && (
            <CekBukaArsip
              onBisa={muat}
              tidakBisa={(
                <Button type="button" variant="outline" className="h-9 rounded-xl px-3 text-xs font-bold" onClick={bukaFormulir}>
                  Tidak bisa, ganti email
                </Button>
              )}
            />
          )}
        </div>
      )}

      <ConfirmDialog
        open={konfirmasi === 'SIMPAN'}
        onOpenChange={(open) => { if (!open && !menyimpan) setKonfirmasi(null) }}
        title="Email ini sudah benar?"
        tone="warning"
        icon={<Mail className="size-6" />}
        confirmLabel="Ya, simpan"
        cancelLabel="Periksa lagi"
        pending={menyimpan}
        onConfirm={() => simpan(isian)}
      >
        <p className="break-all rounded-xl border border-border-default bg-bg-sunken px-4 py-3 text-center text-base font-extrabold text-text-strong">{isian}</p>
        <p className="text-center text-sm leading-6 text-text-muted">
          Pemilik email ini bisa melihat dan mengunduh <strong className="text-text-strong">seluruh arsip dokumen kantor</strong>.
          Bila salah ketik, orang lain yang mendapat aksesnya.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={konfirmasi === 'KOSONGKAN'}
        onOpenChange={(open) => { if (!open && !menyimpan) setKonfirmasi(null) }}
        title="Kosongkan email?"
        description="Akses lewat email ini dicabut. Arsip tetap bisa dibuka dengan akun kantor."
        tone="warning"
        confirmLabel="Kosongkan"
        pending={menyimpan}
        onConfirm={() => simpan('')}
      />
    </section>
  )
}
