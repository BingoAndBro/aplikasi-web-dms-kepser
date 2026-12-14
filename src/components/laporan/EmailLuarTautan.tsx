/**
 * Email orang di luar pegawai yang boleh membuka satu tautan Google Drive. Dipakai sebelum tautan dibuat
 * (daftarnya masih di layar) dan di rincian tautan (langsung tersimpan).
 */
import { useState, type FormEvent } from 'react'
import { Loader2, Mail, Plus, X } from 'lucide-react'

import { DIALOG_INPUT_CLASS, DIALOG_SECONDARY_BUTTON_CLASS } from '#/components/laporan/actionButtonStyles'
import { JUDUL_BAGIAN_CLASS, errorMessage } from '#/components/laporan/tautan-ui'
import { Button } from '#/components/ui/button'
import { ConfirmDialog } from '#/components/ui/ConfirmDialog'
import { Input } from '#/components/ui/input'
import { TAUTAN_EMAIL_LUAR_MAKS, type TautanEmailLuar } from '#/lib/google-drive/shared'
import { emailLuarSchema } from '#/lib/schemas/google-drive'

type Baris = Pick<TautanEmailLuar, 'id' | 'email'> & { status?: TautanEmailLuar['status'] }

export function EmailLuarTautan({ emails, draf, onDraf, onTambah, onHapus, disabled = false, bisaTambah = true }: {
  emails: readonly Baris[]
  /** Isi kolom yang belum ditambahkan; dipegang pemanggil supaya bisa diingatkan sebelum tautan dibuat. */
  draf: string
  onDraf: (draf: string) => void
  onTambah: (email: string) => void | Promise<void>
  onHapus: (email: Baris) => void | Promise<void>
  disabled?: boolean
  bisaTambah?: boolean
}) {
  const [galat, setGalat] = useState<string | null>(null)
  const [konfirmasi, setKonfirmasi] = useState<string | null>(null)
  const [bekerja, setBekerja] = useState<string | null>(null)
  const penuh = emails.length >= TAUTAN_EMAIL_LUAR_MAKS
  const nonaktif = disabled || bekerja !== null

  function periksa(event: FormEvent) {
    event.preventDefault()
    const hasil = emailLuarSchema.safeParse(draf)
    if (!hasil.success) return setGalat(hasil.error.issues[0].message)
    if (emails.some(({ email }) => email === hasil.data)) return setGalat('Email ini sudah ditambahkan')
    setGalat(null)
    setKonfirmasi(hasil.data)
  }

  async function jalankan(kunci: string, aksi: () => void | Promise<void>, gagal: string) {
    setBekerja(kunci)
    setGalat(null)
    try {
      await aksi()
      return true
    } catch (error) {
      setGalat(errorMessage(error, gagal))
      return false
    } finally {
      setBekerja(null)
    }
  }

  async function tambah(email: string) {
    if (await jalankan('TAMBAH', () => onTambah(email), 'Email belum ditambahkan. Coba lagi.')) onDraf('')
    setKonfirmasi(null)
  }

  return (
    <section className="space-y-2">
      <div>
        <h4 className={JUDUL_BAGIAN_CLASS}>Email di luar pegawai (opsional)</h4>
        <p className="mt-0.5 text-xs font-medium text-zinc-600">
          Pegawai yang punya akses arsip tidak perlu ditambahkan. Paling banyak {TAUTAN_EMAIL_LUAR_MAKS} email.
        </p>
      </div>

      {emails.length > 0 && (
        <ul className="space-y-1.5">
          {emails.map(row => (
            <li key={row.id} className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-bg-surface py-1.5 pl-3 pr-1.5">
              <Mail size={14} className="shrink-0 text-zinc-500" />
              <div className="min-w-0 flex-1">
                <p className="break-all text-sm font-semibold text-zinc-900">{row.email}</p>
                {row.status === 'MENUNGGU' && <p className="text-xs font-medium text-info-text">Akses sedang disiapkan</p>}
                {row.status === 'DITOLAK' && (
                  <p className="text-xs font-semibold text-red-700">Ditolak Google. Hapus, lalu tambahkan email yang benar.</p>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                className="size-9 shrink-0 rounded-lg p-0 text-zinc-500 hover:bg-red-50 hover:text-red-700"
                aria-label={`Hapus ${row.email}`}
                disabled={nonaktif}
                onClick={() => { void jalankan(row.id, () => onHapus(row), 'Email belum dihapus. Coba lagi.') }}
              >
                {bekerja === row.id ? <Loader2 size={15} className="animate-spin" /> : <X size={15} />}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {bisaTambah && !penuh && (
        <form onSubmit={periksa} noValidate className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="email"
            aria-label="Email di luar pegawai"
            placeholder="nama@gmail.com"
            value={draf}
            disabled={nonaktif}
            aria-invalid={galat !== null}
            onChange={(event) => { onDraf(event.target.value); setGalat(null) }}
            className={`h-10 ${DIALOG_INPUT_CLASS}`}
          />
          <Button type="submit" variant="outline" className={DIALOG_SECONDARY_BUTTON_CLASS} disabled={nonaktif || !draf.trim()}>
            <Plus size={14} />
            Tambah
          </Button>
        </form>
      )}
      {!bisaTambah && (
        <p className="text-xs font-semibold text-zinc-600">Akun Google Drive kantor sudah diganti. Buat tautan baru untuk menambah email.</p>
      )}
      {galat && <p role="alert" className="text-xs font-semibold text-red-700">{galat}</p>}

      <ConfirmDialog
        open={konfirmasi !== null}
        onOpenChange={(open) => { if (!open && bekerja === null) setKonfirmasi(null) }}
        title="Beri akses ke email ini?"
        tone="warning"
        icon={<Mail className="size-6" />}
        confirmLabel="Ya, beri akses"
        cancelLabel="Periksa lagi"
        pending={bekerja === 'TAMBAH'}
        onConfirm={() => (konfirmasi ? tambah(konfirmasi) : undefined)}
      >
        <p className="break-all rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-center text-base font-extrabold text-zinc-950">{konfirmasi}</p>
        <p className="text-center text-sm leading-6 text-zinc-600">
          Ini dokumen negara. Pastikan emailnya benar: penerima bisa melihat dan mengunduh semua dokumen di tautan ini.
        </p>
      </ConfirmDialog>
    </section>
  )
}
