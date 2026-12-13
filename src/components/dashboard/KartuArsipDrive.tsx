import type { ReactNode } from 'react'
import { FolderOpen, Loader2 } from 'lucide-react'

import { CekBukaArsip, TombolBukaArsip, useArsipPegawai } from '#/components/google-drive/arsip-pegawai'
import { Button } from '#/components/ui/button'
import { ROUTES } from '#/lib/constants/routes'
import type { ArsipPegawaiResponse } from '#/lib/google-drive/shared'

/** "Arsip Kantor di Google Drive" di lima beranda peran. Bukan pekerjaan utama, jadi tidak tampil bila gagal dimuat. */
export function KartuArsipDrive() {
  const { arsip, gagal, muat } = useArsipPegawai()
  if (!arsip) return gagal ? null : <div className="h-[88px] animate-pulse rounded-[22px] bg-bg-sunken" aria-hidden="true" />
  return <IsiKartuArsipDrive arsip={arsip} onBerubah={muat} />
}

export function IsiKartuArsipDrive({ arsip, onBerubah }: { arsip: ArsipPegawaiResponse; onBerubah: () => Promise<void> }) {
  const { keadaan, email, url } = arsip
  const keterangan: Record<ArsipPegawaiResponse['keadaan'], ReactNode> = {
    BELUM_DIISI: url
      ? 'Buka dengan akun Google kantor. Bila ingin memakai akun sendiri, isi email Google Anda.'
      : 'Isi email Google Anda untuk membuka semua dokumen yang sudah selesai.',
    DIPROSES: (
      <span className="inline-flex items-center gap-2">
        <Loader2 size={14} className="animate-spin" />
        Akses sedang disiapkan untuk {email}.
      </span>
    ),
    SIAP: <>Buka dengan akun Google <strong className="break-all text-text-strong">{email}</strong>.</>,
    DITOLAK: <>Email <strong className="break-all text-text-strong">{email}</strong> tidak bisa dipakai. Pastikan emailnya akun Google.</>,
    BELUM_TERSEDIA: 'Arsip belum tersedia, hubungi Admin.',
  }
  const keProfil = (label: string, hash: string, gaya: keyof typeof GAYA_TOMBOL) => (
    <Button
      nativeButton={false}
      render={<a href={`${ROUTES.PROFILE}#${hash}`} />}
      variant={gaya === 'UTAMA' ? 'default' : 'outline'}
      className={GAYA_TOMBOL[gaya]}
    >
      {label}
    </Button>
  )

  return (
    <section
      aria-label="Arsip Kantor di Google Drive"
      className="space-y-4 rounded-[22px] border border-zinc-200/80 bg-bg-surface p-5 shadow-[0_3px_14px_rgba(15,23,42,0.07)]"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl border border-brand-border bg-brand-surface text-brand-solid-active">
            <FolderOpen size={18} />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-extrabold text-zinc-950">Arsip Kantor di Google Drive</h2>
            <div aria-live="polite" className="text-sm font-medium leading-5 text-zinc-600">{keterangan[keadaan]}</div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 empty:hidden">
          {keadaan === 'SIAP' && url && <TombolBukaArsip url={url}>Buka Arsip Kantor</TombolBukaArsip>}
          {keadaan === 'BELUM_DIISI' && url && <TombolBukaArsip url={url}>Buka dengan akun kantor</TombolBukaArsip>}
          {keadaan === 'BELUM_DIISI' && keProfil('Isi email', HASH_EMAIL_ARSIP, url ? 'KEDUA' : 'UTAMA')}
          {keadaan === 'DITOLAK' && keProfil('Ganti email', HASH_GANTI_EMAIL, 'UTAMA')}
        </div>
      </div>
      {/* Sesudah tombol bukanya: baru bisa dijawab setelah dicoba. */}
      {keadaan === 'SIAP' && !arsip.bisa_dibuka && (
        <div className="border-t border-border-default pt-4">
          <CekBukaArsip onBisa={onBerubah} tidakBisa={keProfil('Tidak bisa, ganti email', HASH_GANTI_EMAIL, 'KECIL')} />
        </div>
      )}
    </section>
  )
}

const GAYA_TOMBOL = {
  UTAMA: 'h-10 rounded-xl bg-brand-solid px-4 text-sm font-bold text-white hover:bg-brand-solid-hover',
  KEDUA: 'h-10 rounded-xl px-4 text-sm font-bold',
  KECIL: 'h-9 rounded-xl px-3 text-xs font-bold',
}

/** Bagian tujuan di Profil; yang kedua langsung membuka formulirnya. */
export const HASH_EMAIL_ARSIP = 'email-arsip'
export const HASH_GANTI_EMAIL = 'ganti-email-arsip'
