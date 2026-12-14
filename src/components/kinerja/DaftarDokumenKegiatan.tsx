// Daftar dokumen satu kegiatan (Laporan Kinerja) atau satu komponen (Nominal Realisasi).
import type { ReactNode } from 'react'
import { useMemo, useState } from 'react'
import { Banknote, ChevronRight, ClipboardList, FileText, FolderOpen, Search } from 'lucide-react'

import { JudulDokumenBerlabel } from '#/components/dokumen/JudulDokumenBerlabel'
import { LabelKetuaTim } from '#/components/dokumen/LabelKetuaTim'
import { LampiranDibersihkanBadge } from '#/components/dokumen/LampiranDibersihkanBadge'
import { FilterLanjutanDokumen } from '#/components/kinerja/FilterLanjutanDokumen'
import {
  ChevronActionButton,
  DateCell,
  InfoTile,
  ReportBackHeader,
  SummaryCard,
  TABLE_HEAD_CLASS,
  detailTotalNominal,
  formatCurrency,
  formatNullableCurrency,
} from '#/components/kinerja/bagian-laporan'
import {
  FilterToolbar,
  PembuatFilterSelect,
  ToolbarFilterField,
  ToolbarSelectField,
  buildPersonOptions,
} from '#/components/laporan/FilterToolbar'
import { PegawaiPanel } from '#/components/pegawai/PegawaiPagePrimitives'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/EmptyState'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import {
  jumlahFilterLanjutan,
  kosongkanFilterLanjutan,
  pilihanKomponen,
  type DetailFilterValue,
  type DetailSortMode,
} from '#/lib/laporan/filter-dokumen-kinerja'
import { BERKAS_DIMUSNAHKAN_NOMINAL_NOTE } from '#/lib/laporan/kegiatan-scope'
import type { FungsiRow, KegiatanRow, LaporanKinerjaRow } from '#/lib/laporan/monitoring-rows'
import { LAPORAN_STATUS_FILTER_OPTIONS, laporanStatusLabel } from '#/lib/laporan/status-laporan'

export type DocumentGroup = {
  level: 'kegiatan' | 'komponen'
  nama: string
  dokumen: LaporanKinerjaRow[]
  totalNominal: number
}

const DETAIL_SORT_OPTIONS: { value: DetailSortMode; label: string }[] = [
  { value: 'newest', label: 'Tanggal terbaru' },
  { value: 'oldest', label: 'Tanggal terlama' },
  { value: 'title_asc', label: 'Judul A-Z' },
  { value: 'submitter_asc', label: 'Pembuat A-Z' },
  { value: 'nominal_desc', label: 'Nominal terbesar' },
]

export function KegiatanDocumentView({
  fungsi,
  kegiatan,
  group,
  dokumen,
  totalDokumen,
  limit,
  search,
  onSearchChange,
  filter,
  onFilterChange,
  sortBy,
  onSortChange,
  onBack,
  onOpenDocument,
  filterLanjutan,
  actions,
}: {
  fungsi: FungsiRow
  kegiatan: KegiatanRow
  group: DocumentGroup
  dokumen: LaporanKinerjaRow[]
  totalDokumen: number
  limit: number | null
  search: string
  onSearchChange: (value: string) => void
  filter: DetailFilterValue
  onFilterChange: (value: DetailFilterValue) => void
  sortBy: DetailSortMode
  onSortChange: (value: DetailSortMode) => void
  onBack: () => void
  onOpenDocument: (dokumen: LaporanKinerjaRow) => void
  /** Tampilkan panel Filter Lanjutan (hanya Laporan Kinerja). */
  filterLanjutan: boolean
  actions?: ReactNode
}) {
  const pembuatOptions = useMemo(
    () => buildPersonOptions(group.dokumen, row => row.pengaju_id, row => row.pengaju_nama || 'Tidak diketahui'),
    [group.dokumen],
  )
  const isKegiatanLevel = group.level === 'kegiatan'

  return (
    <>
      <ReportBackHeader
        title={group.nama}
        subtitle={isKegiatanLevel ? `${fungsi.nama} / Detail Kegiatan` : `${fungsi.nama} / ${kegiatan.nama} / Detail Komponen`}
        description={isKegiatanLevel ? 'Daftar dokumen dalam kegiatan terpilih.' : 'Daftar dokumen dalam komponen terpilih.'}
        onBack={onBack}
        backLabel={isKegiatanLevel ? 'Kembali ke daftar kegiatan' : 'Kembali ke detail komponen'}
      />
      <DocumentGroupCards
        label={isKegiatanLevel ? 'Nama Kegiatan' : 'Nama Komponen'}
        nama={group.nama}
        detail={isKegiatanLevel ? fungsi.nama : `${kegiatan.nama} · ${fungsi.nama}`}
        dokumen={group.dokumen}
        totalNominal={group.totalNominal}
      />
      <KegiatanDetailToolbar
        search={search}
        onSearchChange={onSearchChange}
        filter={filter}
        onFilterChange={onFilterChange}
        pembuatOptions={pembuatOptions}
        sortBy={sortBy}
        onSortChange={onSortChange}
        komponenOptions={filterLanjutan ? pilihanKomponen(group.dokumen) : undefined}
        resultLabel={`${dokumen.length} dari ${totalDokumen} dokumen ditampilkan`}
        actions={actions}
      />
      {dokumen.length === 0 ? (
        <EmptyState
          title="Tidak ada dokumen yang cocok"
          description="Ubah kata kunci atau filter untuk melihat dokumen lain dalam kegiatan ini."
          icon={<Search size={20} />}
        />
      ) : (
        <DocumentTable
          dokumen={dokumen}
          totalLimit={limit}
          onOpenDocument={onOpenDocument}
        />
      )}
    </>
  )
}

function DocumentGroupCards({
  label,
  nama,
  detail,
  dokumen,
  totalNominal,
}: {
  label: string
  nama: string
  detail: string
  dokumen: LaporanKinerjaRow[]
  totalNominal: number
}) {
  const materialDokumen = dokumen.filter(row => row.status === 'COMPLETED')
  const belumDiberkaskan = materialDokumen.filter(row => !row.is_diberkaskan).length
  const sudahDiberkaskan = materialDokumen.filter(row => row.is_diberkaskan).length

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <SummaryCard
        label={label}
        value={nama}
        detail={detail}
        icon={<FolderOpen size={16} />}
        tone="neutral"
      />
      <SummaryCard
        label="Belum Diberkaskan"
        value={belumDiberkaskan.toLocaleString('id-ID')}
        detail="Menunggu Pemberkasan"
        icon={<ClipboardList size={16} />}
        tone="gold"
      />
      <SummaryCard
        label="Sudah Diberkaskan"
        value={sudahDiberkaskan.toLocaleString('id-ID')}
        detail="Sudah Masuk Berkas"
        icon={<FileText size={16} />}
        tone="orange"
      />
      <SummaryCard
        label="Total Nominal Realisasi"
        value={formatCurrency(totalNominal)}
        detail={detailTotalNominal(dokumen)}
        icon={<Banknote size={16} />}
        tone="money"
      />
    </div>
  )
}

function KegiatanDetailToolbar({
  search,
  onSearchChange,
  filter,
  onFilterChange,
  pembuatOptions,
  komponenOptions,
  sortBy,
  onSortChange,
  resultLabel,
  actions,
}: {
  search: string
  onSearchChange: (value: string) => void
  filter: DetailFilterValue
  onFilterChange: (value: DetailFilterValue) => void
  pembuatOptions: { id: string; nama: string }[]
  /** Pilihan komponen di Filter Lanjutan; `undefined` = tanpa Filter Lanjutan. */
  komponenOptions?: { id: string; nama: string }[]
  sortBy: DetailSortMode
  onSortChange: (value: DetailSortMode) => void
  resultLabel: string
  actions?: ReactNode
}) {
  const [panelTerbuka, setPanelTerbuka] = useState(false)

  return (
    <FilterToolbar
      search={{
        value: search,
        onChange: onSearchChange,
        placeholder: 'Cari berdasarkan judul dokumen, jenis, atau pengaju...',
        label: 'Cari dokumen kegiatan',
      }}
      fields={(
        <>
          <PembuatFilterSelect
            value={filter.pengajuId}
            options={pembuatOptions}
            onChange={(pengajuId) => onFilterChange({ ...filter, pengajuId })}
          />
          <ToolbarFilterField
            label="Status"
            allLabel="Semua Status"
            value={filter.status === 'ALL' ? undefined : filter.status}
            options={[...LAPORAN_STATUS_FILTER_OPTIONS]}
            onChange={(status) => onFilterChange({ ...filter, status: (status ?? 'ALL') as DetailFilterValue['status'] })}
          />
          <ToolbarSelectField
            label="Urutkan"
            srLabel="dokumen kegiatan"
            value={sortBy}
            options={DETAIL_SORT_OPTIONS.map(option => ({ id: option.value, nama: option.label }))}
            onChange={(value) => onSortChange(value as DetailSortMode)}
          />
        </>
      )}
      advanced={komponenOptions && {
        open: panelTerbuka,
        onOpenChange: setPanelTerbuka,
        activeCount: jumlahFilterLanjutan(filter),
        onReset: () => onFilterChange(kosongkanFilterLanjutan(filter)),
        children: (
          <FilterLanjutanDokumen
            value={filter}
            onChange={(lanjutan) => onFilterChange({ ...filter, ...lanjutan })}
            komponenOptions={komponenOptions}
          />
        ),
      }}
      resultLabel={resultLabel}
      actions={actions}
    />
  )
}

function DocumentTable({
  dokumen,
  totalLimit,
  onOpenDocument,
}: {
  dokumen: LaporanKinerjaRow[]
  totalLimit: number | null
  onOpenDocument: (dokumen: LaporanKinerjaRow) => void
}) {
  return (
    <>
      <div className="hidden overflow-hidden rounded-[26px] border border-zinc-200/80 bg-bg-surface shadow-[0_3px_14px_rgba(15,23,42,0.07)] md:block">
        <Table className="text-left">
          <TableHeader>
            <TableRow className="border-neutral-200 bg-neutral-100 hover:bg-neutral-100">
              <TableHead className={TABLE_HEAD_CLASS}>Judul Dokumen</TableHead>
              <TableHead className={TABLE_HEAD_CLASS}>Tanggal Dokumen</TableHead>
              <TableHead className={TABLE_HEAD_CLASS}>Status</TableHead>
              <TableHead className={`text-center ${TABLE_HEAD_CLASS}`}>Nominal Realisasi</TableHead>
              <TableHead className={`w-20 text-right ${TABLE_HEAD_CLASS}`}>Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="divide-y divide-zinc-100 text-[13px]">
            {dokumen.map(row => (
              <TableRow
                key={row.id}
                className="group cursor-pointer border-zinc-100 bg-bg-surface transition-colors hover:bg-brand-surface/70"
                onClick={() => onOpenDocument(row)}
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onOpenDocument(row)
                  }
                }}
                aria-label={`Metadata dokumen ${row.judul}`}
              >
                <TableCell className="max-w-[460px] px-6 py-5">
                  <JudulDokumenBerlabel judul={row.judul} jalur={row.jalur} className="line-clamp-2" />
                  <p className="mt-1 text-xs font-medium text-zinc-500">
                    Pembuat: {row.pengaju_nama || 'Tidak diketahui'}
                    {row.sumber === 'MANUAL' ? ' · Penambahan Dokumen (KSBU)' : ''}
                  </p>
                </TableCell>
                <TableCell className="px-6 py-5">
                  <DateCell value={row.tanggal} />
                </TableCell>
                <TableCell className="px-6 py-5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ReportStatusBadge status={row.status} />
                    <LampiranDibersihkanBadge
                      lampiranDibersihkanAt={row.lampiran_dibersihkan_at}
                      lampiranDibersihkanAlasan={row.lampiran_dibersihkan_alasan}
                    />
                  </div>
                </TableCell>
                <TableCell className="px-6 py-5 text-center font-mono text-sm font-bold text-zinc-950">
                  <DocumentNominal row={row} />
                </TableCell>
                <TableCell className="px-6 py-5 text-right">
                  <ChevronActionButton label={`Metadata dokumen ${row.judul}`} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="border-t border-zinc-100 px-6 py-3 text-xs font-medium text-zinc-500">
          Menampilkan {dokumen.length}{totalLimit ? ` dari maksimal ${totalLimit}` : ''} dokumen.
        </div>
      </div>

      <div className="space-y-3 md:hidden">
        {dokumen.map((row, idx) => (
          <PegawaiPanel
            key={row.id}
            className="group cursor-pointer space-y-3 border-zinc-200/80 p-4 shadow-[0_2px_10px_rgba(15,23,42,0.06)] transition hover:border-brand-border hover:bg-bg-surface"
            onClick={() => onOpenDocument(row)}
            tabIndex={0}
            role="button"
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onOpenDocument(row)
              }
            }}
            aria-label={`Metadata dokumen ${row.judul}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.16em] text-brand-solid-active/70">Dokumen #{idx + 1}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h2 className="line-clamp-2 text-sm font-semibold text-zinc-950">{row.judul}</h2>
                  <LabelKetuaTim jalur={row.jalur} />
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                <ReportStatusBadge status={row.status} />
                <LampiranDibersihkanBadge
                  lampiranDibersihkanAt={row.lampiran_dibersihkan_at}
                  lampiranDibersihkanAlasan={row.lampiran_dibersihkan_alasan}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs text-zinc-600">
              <InfoTile label="Tanggal" value={<DateCell value={row.tanggal} className="mt-1" />} className="col-span-2" />
              <InfoTile
                label="Pembuat"
                value={row.sumber === 'MANUAL' ? `${row.pengaju_nama || 'Tidak diketahui'} · Penambahan Dokumen (KSBU)` : (row.pengaju_nama || 'Tidak diketahui')}
                className="col-span-2"
              />
              {row.berkas_dimusnahkan && (
                <InfoTile label="Nominal Realisasi" value={<DocumentNominal row={row} />} className="col-span-2 font-mono font-bold" />
              )}
            </div>
            <div className="border-t border-zinc-100 pt-3">
              <Button variant="outline" size="sm" className="w-full gap-1.5" onClick={() => onOpenDocument(row)}>
                Detail Metadata
                <ChevronRight size={14} />
              </Button>
            </div>
          </PegawaiPanel>
        ))}
      </div>
    </>
  )
}

/** D-30: status final sebagai jenis dokumen (Material / Non-Material). */
function ReportStatusBadge({ status }: { status: LaporanKinerjaRow['status'] }) {
  return (
    <span className={[
      'inline-flex w-fit items-center rounded-md border px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.08em] text-nowrap',
      status === 'COMPLETED'
        ? 'border-emerald-200/80 bg-emerald-50/80 text-emerald-700'
        : 'border-zinc-200 bg-zinc-50 text-zinc-600',
    ].join(' ')}>
      {laporanStatusLabel(status)}
    </span>
  )
}

function DocumentNominal({ row }: { row: LaporanKinerjaRow }) {
  if (!row.berkas_dimusnahkan) return <>{formatNullableCurrency(row.nominal_realisasi)}</>

  return (
    <span className="inline-flex flex-col items-center gap-0.5">
      <span className="text-zinc-400 line-through">{formatNullableCurrency(row.nominal_realisasi)}</span>
      <span className="font-sans text-[11px] font-bold text-danger-text">{BERKAS_DIMUSNAHKAN_NOMINAL_NOTE}</span>
    </span>
  )
}
