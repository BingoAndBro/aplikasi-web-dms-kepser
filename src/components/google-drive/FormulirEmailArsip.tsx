/** Kolom email Google pegawai beserta konfirmasinya; dipakai Profil dan dialog Bagikan Tautan. */
import { useState, type FormEvent, type Ref } from 'react'
import { Mail } from 'lucide-react'

import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { ConfirmDialog } from '#/components/ui/ConfirmDialog'
import { Input } from '#/components/ui/input'
import { ApiError, apiMutation } from '#/lib/api-mutation'
import { GOOGLE_DRIVE_API } from '#/lib/constants/routes'
import { emailArsipRequestSchema } from '#/lib/schemas/google-drive'

export const pesanGalatEmail = (error: unknown) =>
  error instanceof ApiError && error.message ? error.message : 'Email belum tersimpan. Coba lagi.'

export function FormulirEmailArsip({ awal, inputRef, onTersimpan, onBatal }: {
  awal: string
  inputRef: Ref<HTMLInputElement>
  onTersimpan: (email: string) => Promise<void>
  onBatal?: () => void
}) {
  const { showToast } = useAppToast()
  const [email, setEmail] = useState(awal)
  const [galat, setGalat] = useState<string | null>(null)
  const [konfirmasi, setKonfirmasi] = useState(false)
  const [menyimpan, setMenyimpan] = useState(false)

  function periksa(event: FormEvent) {
    event.preventDefault()
    const hasil = emailArsipRequestSchema.safeParse({ email })
    if (!hasil.success || !hasil.data.email) {
      setGalat(hasil.success ? 'Email wajib diisi' : hasil.error.issues[0].message)
      return
    }
    setGalat(null)
    setEmail(hasil.data.email)
    setKonfirmasi(true)
  }

  async function simpan() {
    setMenyimpan(true)
    try {
      await apiMutation(GOOGLE_DRIVE_API.ARSIP_EMAIL, { method: 'PUT', body: { email } })
      showToast({ title: 'Berhasil', description: 'Email tersimpan.', variant: 'success' })
      await onTersimpan(email)
    } catch (error) {
      setGalat(pesanGalatEmail(error))
    } finally {
      setMenyimpan(false)
      setKonfirmasi(false)
    }
  }

  return (
    <>
      <form onSubmit={periksa} noValidate className="space-y-2">
        <label htmlFor="email-arsip-input" className="block text-xs font-bold text-text-strong">Email Google</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="email-arsip-input"
            ref={inputRef}
            type="email"
            autoComplete="email"
            placeholder="nama@gmail.com"
            value={email}
            disabled={menyimpan}
            aria-invalid={galat !== null}
            aria-describedby={galat ? 'email-arsip-galat' : undefined}
            onChange={(event) => { setEmail(event.target.value); setGalat(null) }}
            className="h-10 sm:max-w-sm"
          />
          <Button type="submit" className="h-10 rounded-xl bg-brand-solid px-5 text-sm font-bold text-white hover:bg-brand-solid-hover" disabled={menyimpan}>
            Simpan
          </Button>
          {onBatal && (
            <Button type="button" variant="outline" className="h-10 rounded-xl px-4 text-sm font-bold" disabled={menyimpan} onClick={onBatal}>
              Batal
            </Button>
          )}
        </div>
        {galat && <p id="email-arsip-galat" role="alert" className="text-xs font-semibold text-danger-text">{galat}</p>}
      </form>

      <ConfirmDialog
        open={konfirmasi}
        onOpenChange={(open) => { if (!open && !menyimpan) setKonfirmasi(false) }}
        title="Email ini sudah benar?"
        tone="warning"
        icon={<Mail className="size-6" />}
        confirmLabel="Ya, simpan"
        cancelLabel="Periksa lagi"
        pending={menyimpan}
        onConfirm={simpan}
      >
        <p className="break-all rounded-xl border border-border-default bg-bg-sunken px-4 py-3 text-center text-base font-extrabold text-text-strong">{email}</p>
        <p className="text-center text-sm leading-6 text-text-muted">
          Pemilik email ini bisa melihat dan mengunduh <strong className="text-text-strong">seluruh arsip dokumen kantor</strong>.
          Bila salah ketik, orang lain yang mendapat aksesnya.
        </p>
      </ConfirmDialog>
    </>
  )
}
