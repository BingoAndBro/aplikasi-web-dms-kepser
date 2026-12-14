// Isi panel Filter Lanjutan di daftar dokumen satu kegiatan (Laporan Kinerja).
import { useEffect, useState } from 'react'

import { DatePicker } from '#/components/ui/date-picker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { apiFetch } from '#/lib/api-client'
import type { FilterLanjutan } from '#/lib/laporan/filter-dokumen-kinerja'

type Pilihan = { id: string; nama: string }

const LABEL_CLASS = 'block text-[11px] font-black uppercase tracking-[0.14em] text-zinc-500'
const SEMUA = '_all'

export function FilterLanjutanDokumen({
  value,
  onChange,
  komponenOptions,
}: {
  value: FilterLanjutan
  onChange: (value: FilterLanjutan) => void
  komponenOptions: Pilihan[]
}) {
  const jenisOptions = usePilihanMaster('/master-jenis')
  const kategoriOptions = usePilihanMaster('/master-kategori', 'jenis_id', value.jenisId)
  const detailOptions = usePilihanMaster('/master-detail', 'kategori_id', value.kategoriId)

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <PilihanFilter
        label="Komponen"
        allLabel="Semua Komponen"
        value={value.komponenId}
        options={komponenOptions}
        onChange={(komponenId) => onChange({ ...value, komponenId })}
      />
      <PilihanFilter
        label="Jenis Permintaan"
        allLabel="Semua Jenis"
        value={value.jenisId}
        options={jenisOptions}
        onChange={(jenisId) => onChange({ ...value, jenisId, kategoriId: undefined, detailId: undefined })}
      />
      <PilihanFilter
        label="Kategori Permintaan"
        allLabel="Semua Kategori"
        value={value.kategoriId}
        options={kategoriOptions}
        disabled={!value.jenisId}
        onChange={(kategoriId) => onChange({ ...value, kategoriId, detailId: undefined })}
      />
      <PilihanFilter
        label="Detail Permintaan"
        allLabel="Semua Detail"
        value={value.detailId}
        options={detailOptions}
        disabled={!value.kategoriId}
        onChange={(detailId) => onChange({ ...value, detailId })}
      />
      <label className="space-y-2">
        <span className={LABEL_CLASS}>Mulai Dari Tanggal</span>
        <DatePicker
          value={value.tanggalMulai ?? ''}
          onChange={(tanggal) => onChange({ ...value, tanggalMulai: tanggal || undefined })}
          placeholder="Pilih tanggal mulai"
        />
      </label>
      <label className="space-y-2">
        <span className={LABEL_CLASS}>Sampai Tanggal</span>
        <DatePicker
          value={value.tanggalAkhir ?? ''}
          onChange={(tanggal) => onChange({ ...value, tanggalAkhir: tanggal || undefined })}
          placeholder="Pilih tanggal selesai"
        />
      </label>
    </div>
  )
}

/** Pilihan data master. Bila `kunciInduk` diisi, daftar kosong sampai induknya dipilih. */
function usePilihanMaster(path: string, kunciInduk?: string, idInduk?: string): Pilihan[] {
  const [pilihan, setPilihan] = useState<Pilihan[]>([])

  useEffect(() => {
    setPilihan([])
    if (kunciInduk && !idInduk) return
    let aktif = true
    apiFetch<Pilihan[]>(path, kunciInduk ? { query: { [kunciInduk]: idInduk } } : undefined)
      .then((data) => { if (aktif) setPilihan(data) })
      .catch(() => { if (aktif) setPilihan([]) })
    return () => { aktif = false }
  }, [path, kunciInduk, idInduk])

  return pilihan
}

function PilihanFilter({
  label,
  allLabel,
  value,
  options,
  disabled = false,
  onChange,
}: {
  label: string
  allLabel: string
  value?: string
  options: Pilihan[]
  disabled?: boolean
  onChange: (value: string | undefined) => void
}) {
  return (
    <label className="space-y-2">
      <span className={LABEL_CLASS}>{label}</span>
      <Select
        value={value || SEMUA}
        onValueChange={(selected) => onChange(selected === SEMUA ? undefined : selected ?? undefined)}
        disabled={disabled}
      >
        <SelectTrigger className="min-h-10 w-full rounded-xl border-brand-border bg-bg-surface px-4 text-sm font-semibold hover:border-brand-border-strong disabled:opacity-60">
          <SelectValue placeholder={allLabel}>
            {selected => options.find(option => option.id === selected)?.nama ?? allLabel}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={SEMUA}>{allLabel}</SelectItem>
          {options.map(option => (
            <SelectItem key={option.id} value={option.id}>{option.nama}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  )
}
