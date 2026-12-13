/** Bagian yang dipakai bersama kartu Beranda dan bagian email di Profil. */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ExternalLink, Loader2 } from 'lucide-react'

import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { apiFetch } from '#/lib/api-client'
import { apiMutation } from '#/lib/api-mutation'
import { GOOGLE_DRIVE_API } from '#/lib/constants/routes'
import type { ArsipPegawaiResponse } from '#/lib/google-drive/shared'

/** Selama akses disiapkan, keadaannya diperiksa sendiri supaya pegawai tidak perlu memuat ulang halaman. */
const JEDA_PERBARUI_MS = 5_000

export function useArsipPegawai() {
  const [arsip, setArsip] = useState<ArsipPegawaiResponse | null>(null)
  const [gagal, setGagal] = useState(false)

  const muat = useCallback(async () => {
    try {
      setArsip(await apiFetch<ArsipPegawaiResponse>(GOOGLE_DRIVE_API.ARSIP_PEGAWAI))
      setGagal(false)
    } catch {
      setGagal(true)
    }
  }, [])
  useEffect(() => { void muat() }, [muat])

  const menunggu = arsip?.keadaan === 'DIPROSES'
  useEffect(() => {
    if (!menunggu) return
    const timer = setInterval(() => { void muat() }, JEDA_PERBARUI_MS)
    return () => clearInterval(timer)
  }, [menunggu, muat])

  return { arsip, gagal, muat }
}

export function TombolBukaArsip({ url, children }: { url: string; children: ReactNode }) {
  return (
    <Button
      nativeButton={false}
      render={<a href={url} target="_blank" rel="noopener noreferrer" />}
      className="h-10 gap-2 rounded-xl bg-brand-solid px-4 text-sm font-bold text-white hover:bg-brand-solid-hover"
    >
      <ExternalLink size={15} />
      {children}
    </Button>
  )
}

/** Google tidak memberi tahu bila pegawai salah akun, jadi ditanyakan sampai dijawab "Ya, bisa". */
export function CekBukaArsip({ onBisa, tidakBisa }: { onBisa: () => Promise<void>; tidakBisa: ReactNode }) {
  const { showToast } = useAppToast()
  const [menyimpan, setMenyimpan] = useState(false)

  async function jawabBisa() {
    setMenyimpan(true)
    try {
      await apiMutation(GOOGLE_DRIVE_API.ARSIP_BISA_DIBUKA)
      await onBisa()
    } catch {
      showToast({ title: 'Gagal', description: 'Jawaban belum tersimpan. Coba lagi.', variant: 'error' })
    } finally {
      setMenyimpan(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-semibold text-text-strong">Bisa dibuka?</span>
      <Button type="button" variant="outline" className="h-9 rounded-xl px-3 text-xs font-bold" disabled={menyimpan} onClick={() => { void jawabBisa() }}>
        {menyimpan && <Loader2 size={13} className="animate-spin" />}
        Ya, bisa
      </Button>
      {tidakBisa}
    </div>
  )
}
