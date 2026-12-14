/** Bagian "Arsip Kantor di Google Drive" di Profil. Tidak dirender untuk ADMIN. */
import { useEffect, useRef, useState } from 'react'
import { FolderOpen, Loader2, Mail } from 'lucide-react'

import { HASH_EMAIL_ARSIP, HASH_GANTI_EMAIL } from '#/components/dashboard/KartuArsipDrive'
import { FormulirEmailArsip, pesanGalatEmail } from '#/components/google-drive/FormulirEmailArsip'
import { CekBukaArsip, TombolBukaArsip, useArsipPegawai } from '#/components/google-drive/arsip-pegawai'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { ConfirmDialog } from '#/components/ui/ConfirmDialog'
import { apiMutation } from '#/lib/api-mutation'
import { GOOGLE_DRIVE_API } from '#/lib/constants/routes'

const TOMBOL_KEDUA = 'h-10 rounded-xl px-4 text-sm font-bold'

export function EmailArsipSection({ onEmailBerubah }: { onEmailBerubah: (email: string | null) => void }) {
  const { showToast } = useAppToast()
  const { arsip, gagal, muat } = useArsipPegawai()
  const [mengubah, setMengubah] = useState(false)
  const [konfirmasi, setKonfirmasi] = useState(false)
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

  function bukaFormulir() {
    setMengubah(true)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  async function selesaiSimpan(email: string) {
    onEmailBerubah(email || null)
    await muat()
    setMengubah(false)
  }

  async function kosongkan() {
    setMenyimpan(true)
    try {
      await apiMutation(GOOGLE_DRIVE_API.ARSIP_EMAIL, { method: 'PUT', body: { email: '' } })
      await selesaiSimpan('')
      showToast({ title: 'Berhasil', description: 'Email dikosongkan dan aksesnya dicabut.', variant: 'success' })
    } catch (error) {
      showToast({ title: 'Gagal', description: pesanGalatEmail(error), variant: 'error' })
    } finally {
      setMenyimpan(false)
      setKonfirmasi(false)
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
            <FormulirEmailArsip
              awal={arsip.email ?? arsip.email_awal ?? ''}
              inputRef={inputRef}
              onTersimpan={selesaiSimpan}
              onBatal={mengubah && arsip.email && arsip.keadaan !== 'DITOLAK' ? () => setMengubah(false) : undefined}
            />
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
                <Button type="button" variant="outline" className={TOMBOL_KEDUA} onClick={() => setKonfirmasi(true)}>Kosongkan</Button>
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
        open={konfirmasi}
        onOpenChange={(open) => { if (!open && !menyimpan) setKonfirmasi(false) }}
        title="Kosongkan email?"
        description="Akses lewat email ini dicabut. Arsip tetap bisa dibuka dengan akun kantor."
        tone="warning"
        confirmLabel="Kosongkan"
        pending={menyimpan}
        onConfirm={kosongkan}
      />
    </section>
  )
}
