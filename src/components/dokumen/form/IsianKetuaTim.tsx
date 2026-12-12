import { useEffect, useState } from 'react'

import { Button } from '#/components/ui/button'
import { ErrorState } from '#/components/ui/ErrorState'
import { apiFetch } from '#/lib/api-client'
import {
  hariIniLokal,
  PENAMBAHAN_DOKUMEN_MAX_KETERANGAN,
  PENAMBAHAN_DOKUMEN_MAX_NOMINAL,
  PENAMBAHAN_DOKUMEN_MIN_KETERANGAN,
} from '#/lib/schemas/penambahan-dokumen'
import type { KomponenRow } from './dokumen-form-types'
import { StepFungsiTanggal } from './StepFungsiTanggal'
import { StepKomponen } from './StepKomponen'
import { StepNamaDokumen } from './StepNamaDokumen'

// Isian dokumen jalur KETUA_TIM, dipakai form penambahan dan form revisinya.

export type IsianKetuaTim = {
  namaDokumen: string
  tanggal: string
  nominal: number
  keterangan: string
}

export function tanggalMelewatiHariIni(tanggal: string): boolean {
  return tanggal > hariIniLokal()
}

export function isianKetuaTimLengkap({ namaDokumen, tanggal, nominal, keterangan }: IsianKetuaTim): boolean {
  return Boolean(
    namaDokumen.trim()
    && tanggal
    && !tanggalMelewatiHariIni(tanggal)
    && nominal > 0
    && keterangan.trim().length >= PENAMBAHAN_DOKUMEN_MIN_KETERANGAN,
  )
}

type PilihanKomponen = Pick<KomponenRow, 'id' | 'nama' | 'deskripsi'>

export function useKomponenKegiatan(kegiatanId: string) {
  const [list, setList] = useState<PilihanKomponen[]>([])
  const [memuat, setMemuat] = useState(false)
  const [gagal, setGagal] = useState(false)
  const [muatKe, setMuatKe] = useState(0)

  useEffect(() => {
    setList([])
    if (!kegiatanId) return
    let dibatalkan = false
    setMemuat(true)
    setGagal(false)
    apiFetch<PilihanKomponen[]>('/master-komponen', { query: { kegiatan_id: kegiatanId } })
      .then((data) => { if (!dibatalkan) setList(data) })
      .catch(() => { if (!dibatalkan) setGagal(true) })
      .finally(() => { if (!dibatalkan) setMemuat(false) })
    return () => { dibatalkan = true }
  }, [kegiatanId, muatKe])

  return { list, memuat, gagal, muatUlang: () => setMuatKe((angka) => angka + 1) }
}

export function PilihKomponenKetuaTim({
  kegiatanNama,
  komponen,
  komponenId,
  onChange,
}: {
  kegiatanNama: string
  komponen: ReturnType<typeof useKomponenKegiatan>
  komponenId: string
  onChange: (id: string) => void
}) {
  if (komponen.gagal) {
    return (
      <ErrorState
        variant="destructive"
        title="Daftar komponen gagal dimuat"
        description="Periksa koneksi lalu coba lagi."
        action={<Button type="button" variant="outline" size="sm" onClick={komponen.muatUlang}>Coba Lagi</Button>}
      />
    )
  }
  return (
    <StepKomponen
      grouped
      kegiatanNama={kegiatanNama}
      komponenId={komponenId}
      komponenList={komponen.list}
      loadingKomponen={komponen.memuat}
      canAdvanceFromKomponen
      onKomponenChange={onChange}
      onBack={() => {}}
      onNext={() => {}}
    />
  )
}

export function IsianDokumenKetuaTim({
  isian,
  onChange,
}: {
  isian: IsianKetuaTim
  onChange: (ubah: Partial<IsianKetuaTim>) => void
}) {
  const { namaDokumen, tanggal, nominal, keterangan } = isian

  function ubahNominal(value: string) {
    const angka = Number(value.replace(/\D/g, ''))
    if (angka <= PENAMBAHAN_DOKUMEN_MAX_NOMINAL) onChange({ nominal: angka })
  }

  return (
    <>
      <StepNamaDokumen
        grouped
        namaDokumen={namaDokumen}
        contoh="Contoh: Belanja Bahan Survei"
        canAdvanceFromStep3
        onNamaDokumenChange={(value) => onChange({ namaDokumen: value })}
        onBack={() => {}}
        onNext={() => {}}
      />

      <StepFungsiTanggal
        grouped
        showFungsi={false}
        labelTanggal="Tanggal Dokumen"
        fungsiId=""
        fungsiList={[]}
        loadingFungsi={false}
        tanggal={tanggal}
        tanggalError={tanggalMelewatiHariIni(tanggal) ? 'Tanggal tidak boleh melewati hari ini' : ''}
        tahun={Number(tanggal.slice(0, 4))}
        canAdvanceFromStep1
        onFungsiChange={() => {}}
        onTanggalChange={(value) => { if (value) onChange({ tanggal: value }) }}
        onNext={() => {}}
      />

      <div className="space-y-2">
        <label htmlFor="penambahan-nominal" className="text-[11px] font-bold text-zinc-700">
          Nominal Realisasi <span className="text-warning-solid">*</span>
        </label>
        <div className="flex min-h-10 items-center rounded-xl border border-brand-border bg-bg-surface px-4 focus-within:border-brand-solid focus-within:ring-2 focus-within:ring-brand-surface-strong">
          <span className="mr-2 text-xs font-medium text-zinc-400">Rp</span>
          <input
            id="penambahan-nominal"
            type="text"
            inputMode="numeric"
            value={nominal > 0 ? nominal.toLocaleString('id-ID') : ''}
            onChange={(event) => ubahNominal(event.target.value)}
            placeholder="Masukkan nominal realisasi"
            className="min-w-0 flex-1 bg-transparent py-2 text-sm font-semibold text-zinc-950 outline-none placeholder:font-normal placeholder:text-zinc-400"
          />
        </div>
      </div>

      <div className="space-y-2">
        <label htmlFor="penambahan-keterangan" className="text-[11px] font-bold text-zinc-700">
          Keterangan <span className="text-warning-solid">*</span>
        </label>
        <textarea
          id="penambahan-keterangan"
          value={keterangan}
          onChange={(event) => onChange({ keterangan: event.target.value })}
          maxLength={PENAMBAHAN_DOKUMEN_MAX_KETERANGAN}
          rows={4}
          aria-describedby="penambahan-keterangan-petunjuk"
          placeholder="Alasan dokumen tidak melalui alur pengajuan"
          className="w-full resize-none rounded-xl border border-brand-border bg-bg-surface px-4 py-3 text-sm leading-relaxed text-zinc-950 outline-none transition placeholder:text-zinc-400 focus:border-brand-solid focus:ring-2 focus:ring-brand-surface-strong"
        />
        <p id="penambahan-keterangan-petunjuk" className="text-[10px] text-zinc-500">
          Tulis alasan dokumen ini tidak melalui alur pengajuan, minimal {PENAMBAHAN_DOKUMEN_MIN_KETERANGAN} karakter.
        </p>
      </div>
    </>
  )
}
