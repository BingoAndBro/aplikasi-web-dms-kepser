import { useEffect, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronRight, Users } from 'lucide-react'
import { PageLayout } from '#/components/dashboard/PageLayout'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/EmptyState'
import { ErrorState } from '#/components/ui/ErrorState'
import { LoadingState } from '#/components/ui/LoadingState'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '#/components/ui/table'
import {
  WorkflowActionButton,
  WorkflowMobileCard,
  WorkflowMobileList,
  WorkflowPageHeader,
  WorkflowSearchPanel,
  WorkflowTableShell,
  WORKFLOW_TABLE_HEAD_CLASS,
} from '#/components/workflow/PpkPpspmPagePrimitives'
import { apiFetch } from '#/lib/api-client'
import { formatNominalRupiah } from '#/lib/archive/berkas-arsip-page-format'
import { labelPengembali, type PengembalianInfo } from '#/lib/dokumen/pengembalian'
import { cn } from '#/lib/utils'
import { formatDate, formatDateTime } from '#/lib/utils/format'

export type TabKetuaTim = 'selesai' | 'dikembalikan'

type Item = {
  id: string
  judul: string
  fungsi_nama: string
  kegiatan_nama: string
  nominal_realisasi: number
  created_at: string
  ditambahkan_oleh: string
  sudah_diklasifikasikan: boolean
  pengembalian: PengembalianInfo | null
}

const TABS: Array<{ key: TabKetuaTim; label: string; kosong: string }> = [
  { key: 'selesai', label: 'Selesai', kosong: 'Dokumen yang ditambahkan Ketua Tim akan muncul di sini.' },
  { key: 'dikembalikan', label: 'Dikembalikan', kosong: 'Tidak ada dokumen yang sedang diperbaiki Ketua Tim.' },
]

const HALAMAN_DETAIL = {
  ppk: '/ppk/dokumen/$id',
  ppspm: '/ppspm/dokumen/$id',
} as const

/** Dokumen yang ditambahkan Ketua Tim tanpa alur persetujuan, dipakai PPK dan PPSPM. */
export function DaftarDokumenKetuaTim({
  peran,
  tab,
  onTabChange,
}: {
  peran: 'ppk' | 'ppspm'
  tab: TabKetuaTim
  onTabChange: (tab: TabKetuaTim) => void
}) {
  const navigate = useNavigate()
  // Hasil disimpan bersama tabnya, supaya baris tab lama tidak tampil di tab baru.
  const [hasil, setHasil] = useState<{ tab: TabKetuaTim; items: Item[] | null } | null>(null)
  const [muatUlang, setMuatUlang] = useState(0)
  const [search, setSearch] = useState('')

  useEffect(() => {
    let dibatalkan = false
    setHasil(null)
    apiFetch<{ dokumen: Item[] }>(`/${peran}/dokumen-ketua-tim`, { query: { tab } })
      .then((json) => { if (!dibatalkan) setHasil({ tab, items: json.dokumen }) })
      .catch(() => { if (!dibatalkan) setHasil({ tab, items: null }) })
    return () => { dibatalkan = true }
  }, [peran, tab, muatUlang])

  const memuat = hasil?.tab !== tab
  const items = memuat ? [] : hasil.items ?? []
  const query = search.trim().toLowerCase()
  const filtered = items.filter((item) => !query
    || [item.judul, item.fungsi_nama, item.kegiatan_nama, item.ditambahkan_oleh]
      .some((teks) => teks.toLowerCase().includes(query)))

  const openDocument = (item: Item) => navigate({ to: HALAMAN_DETAIL[peran], params: { id: item.id } })

  return (
    <PageLayout>
      <div className="mx-auto w-full max-w-[1280px] space-y-7 px-7 pt-6 sm:px-8 lg:px-10">
        <WorkflowPageHeader
          variant="list"
          eyebrow={<Users size={22} />}
          title="Dokumen dari Ketua Tim"
          description="Dokumen yang ditambahkan Ketua Tim tanpa alur persetujuan dan sudah masuk realisasi. Kembalikan bila ada yang keliru."
        />

        <WorkflowSearchPanel
          search={search}
          onSearchChange={setSearch}
          placeholder="Cari judul, fungsi, kegiatan, atau nama..."
          resultLabel={memuat ? undefined : `Total ${filtered.length} Dokumen`}
        >
          <div className="flex w-fit gap-1 rounded-xl border border-brand-border bg-bg-surface p-1">
            {TABS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                aria-pressed={tab === key}
                onClick={() => onTabChange(key)}
                className={cn(
                  'min-h-8 rounded-lg px-4 text-xs font-bold transition',
                  tab === key ? 'bg-brand-surface text-brand-text' : 'text-zinc-500 hover:text-zinc-950',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </WorkflowSearchPanel>

        {memuat ? (
          <LoadingState variant="list" rows={4} />
        ) : hasil.items === null ? (
          <ErrorState
            title="Gagal memuat data"
            description="Periksa koneksi lalu coba lagi."
            variant="page"
            action={<Button variant="outline" size="sm" onClick={() => setMuatUlang((n) => n + 1)}>Coba Lagi</Button>}
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="Belum ada dokumen"
            description={query
              ? 'Tidak ada dokumen yang cocok dengan pencarian Anda.'
              : TABS.find(({ key }) => key === tab)?.kosong}
            icon={<Users size={20} />}
          />
        ) : (
          <>
            <WorkflowTableShell>
              <Table className="text-left">
                <TableHeader>
                  <TableRow className="border-neutral-200 bg-neutral-100 hover:bg-neutral-100">
                    <TableHead className={`w-16 text-center ${WORKFLOW_TABLE_HEAD_CLASS}`}>No</TableHead>
                    <TableHead className={WORKFLOW_TABLE_HEAD_CLASS}>Judul Dokumen</TableHead>
                    <TableHead className={WORKFLOW_TABLE_HEAD_CLASS}>Kegiatan</TableHead>
                    <TableHead className={WORKFLOW_TABLE_HEAD_CLASS}>Nominal Realisasi</TableHead>
                    <TableHead className={WORKFLOW_TABLE_HEAD_CLASS}>
                      {tab === 'selesai' ? 'Ditambahkan Oleh' : 'Dikembalikan Oleh'}
                    </TableHead>
                    <TableHead className={`w-20 text-right ${WORKFLOW_TABLE_HEAD_CLASS}`}>Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-zinc-100 text-[13px]">
                  {filtered.map((item, index) => (
                    <TableRow
                      key={item.id}
                      className="group cursor-pointer border-zinc-100 bg-bg-surface transition-colors hover:bg-brand-surface/70"
                      onClick={() => openDocument(item)}
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          openDocument(item)
                        }
                      }}
                      aria-label={`Buka dokumen ${item.judul}`}
                    >
                      <TableCell className="px-6 py-5 text-center text-sm font-normal text-zinc-950">{index + 1}</TableCell>
                      <TableCell className="max-w-[320px] px-6 py-5">
                        <p className="line-clamp-1 text-[15px] font-semibold tracking-tight text-zinc-950 transition-colors group-hover:text-brand-text">{item.judul}</p>
                        <p className="mt-1 line-clamp-1 text-xs font-medium text-zinc-500">{item.fungsi_nama}</p>
                        <KeteranganKlasifikasi item={item} />
                      </TableCell>
                      <TableCell className="max-w-[240px] px-6 py-5"><span className="block truncate text-sm font-normal text-zinc-900">{item.kegiatan_nama}</span></TableCell>
                      <TableCell className="px-6 py-5 font-mono text-sm font-bold text-zinc-950">{formatNominalRupiah(item.nominal_realisasi)}</TableCell>
                      <TableCell className="max-w-[280px] whitespace-normal px-6 py-5"><Pelaku item={item} tab={tab} /></TableCell>
                      <TableCell className="px-6 py-5 text-right">
                        <WorkflowActionButton label={`Buka dokumen ${item.judul}`} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </WorkflowTableShell>

            <WorkflowMobileList>
              {filtered.map((item) => (
                <WorkflowMobileCard
                  key={item.id}
                  title={item.judul}
                  subtitle={<>{item.fungsi_nama}<KeteranganKlasifikasi item={item} /></>}
                  meta={[
                    { label: 'Kegiatan', value: item.kegiatan_nama, wide: true },
                    { label: 'Nominal Realisasi', value: formatNominalRupiah(item.nominal_realisasi), wide: true },
                    {
                      label: tab === 'selesai' ? 'Ditambahkan Oleh' : 'Dikembalikan Oleh',
                      value: <Pelaku item={item} tab={tab} />,
                      wide: true,
                    },
                  ]}
                  action={
                    <Link to={HALAMAN_DETAIL[peran]} params={{ id: item.id }}>
                      <Button variant="outline" size="sm" className="w-full gap-1.5">
                        <ChevronRight size={14} />
                        Buka Dokumen
                      </Button>
                    </Link>
                  }
                />
              ))}
            </WorkflowMobileList>
          </>
        )}
      </div>
    </PageLayout>
  )
}

function KeteranganKlasifikasi({ item }: { item: Item }) {
  if (!item.sudah_diklasifikasikan) return null
  return <p className="mt-1 text-xs font-semibold text-success-text">Sudah diklasifikasikan</p>
}

function Pelaku({ item, tab }: { item: Item; tab: TabKetuaTim }) {
  if (tab === 'selesai') {
    return (
      <>
        <p className="text-sm font-medium text-zinc-900">{item.ditambahkan_oleh}</p>
        <p className="mt-1 text-xs text-zinc-500">{formatDate(item.created_at)}</p>
      </>
    )
  }
  if (!item.pengembalian) return <>-</>
  return (
    <>
      <p className="text-sm font-medium text-zinc-900">{labelPengembali(item.pengembalian)}</p>
      <p className="mt-1 text-xs text-zinc-500">{formatDateTime(item.pengembalian.waktu)}</p>
      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-700">{item.pengembalian.catatan}</p>
    </>
  )
}
