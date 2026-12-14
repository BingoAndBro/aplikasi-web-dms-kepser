import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useState } from 'react'
import { Link2 } from 'lucide-react'

import {
  AdminConfirmationDialog,
  AdminFilterSelect,
  AdminPageHeader,
  AdminSearchPanel,
  AdminTableShell,
  adminContentStandardClassName,
  adminPageContainerClassName,
} from '#/components/admin/AdminPagePrimitives'
import { PageLayout } from '#/components/dashboard/PageLayout'
import { DANGER_ACTION_BUTTON_CLASS } from '#/components/laporan/actionButtonStyles'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/EmptyState'
import { LoadingState } from '#/components/ui/LoadingState'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '#/components/ui/table'
import { apiFetch } from '#/lib/api-client'
import { ApiError, apiMutation } from '#/lib/api-mutation'
import { TAUTAN_API } from '#/lib/constants/routes'
import {
  LABEL_TAUTAN,
  TAUTAN_AKSES_LABEL,
  TAUTAN_SUMBER_LABEL,
  type LabelTautan,
  type LaporanTautanAkses,
  type TautanAdminItem,
  type TautanAdminResponse,
} from '#/lib/laporan/tautan-shared'
import { formatDate } from '#/lib/utils/format'

export const Route = createFileRoute('/admin/tautan')({
  component: TautanDibagikanPage,
})

const PENANDA_CLASS = 'inline-block rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800'
const JENIS = Object.keys(TAUTAN_AKSES_LABEL) as LaporanTautanAkses[]

function TautanDibagikanPage() {
  const { showToast } = useAppToast()
  const [data, setData] = useState<TautanAdminResponse | null>(null)
  const [gagal, setGagal] = useState(false)
  const [cari, setCari] = useState('')
  const [label, setLabel] = useState<'' | LabelTautan>('')
  const [jenis, setJenis] = useState<'' | LaporanTautanAkses>('')
  const [dicabut, setDicabut] = useState<TautanAdminItem | null>(null)
  const [bekerja, setBekerja] = useState(false)

  const muat = useCallback(async () => {
    try {
      setData(await apiFetch<TautanAdminResponse>(TAUTAN_API.ADMIN))
      setGagal(false)
    } catch {
      setGagal(true)
    }
  }, [])
  useEffect(() => { void muat() }, [muat])

  async function cabut() {
    if (!dicabut) return
    setBekerja(true)
    try {
      await apiMutation(TAUTAN_API.cabutOlehAdmin(dicabut.id))
      showToast({ title: 'Berhasil', description: `Tautan "${dicabut.judul}" dicabut.`, variant: 'success' })
    } catch (error) {
      showToast({ title: 'Gagal', description: error instanceof ApiError ? error.message : 'Gagal mencabut tautan', variant: 'error' })
    } finally {
      setBekerja(false)
      setDicabut(null)
    }
    await muat()
  }

  const kata = cari.trim().toLowerCase()
  const tampil = (data?.tautan ?? []).filter(item => (
    (!label || item.label.includes(label))
    && (!jenis || item.akses === jenis)
    && (!kata || [item.judul, item.pembuat, ...item.email_luar].some(teks => teks.toLowerCase().includes(kata)))
  ))

  return (
    <PageLayout>
      <div className={adminPageContainerClassName}>
        <AdminPageHeader
          className={adminContentStandardClassName}
          icon={<Link2 />}
          eyebrow={<><span>Admin Sistem</span><span>/</span><span>Sistem</span></>}
          title="Tautan Dibagikan"
          description="Semua tautan laporan dan berkas yang masih aktif, dari semua pengguna. Tautan berlaku sampai dicabut."
        />

        {data && (
          <dl className={`${adminContentStandardClassName} grid grid-cols-3 gap-2 sm:gap-3`}>
            {JENIS.map(nama => (
              <div key={nama} className="rounded-2xl border border-brand-border bg-bg-surface px-3 py-3 sm:px-4">
                <dt className="text-xs font-semibold text-text-muted">{TAUTAN_AKSES_LABEL[nama]}</dt>
                <dd className="mt-1 text-2xl font-black tabular-nums text-text-strong">{data.jumlah_per_jenis[nama]}</dd>
              </div>
            ))}
          </dl>
        )}

        <AdminSearchPanel
          className={adminContentStandardClassName}
          id="tautan-search"
          label="Cari tautan"
          value={cari}
          onChange={setCari}
          placeholder="Cari judul, pembuat, atau email..."
          resultText={`Total ${tampil.length} Tautan`}
        >
          <AdminFilterSelect
            value={jenis}
            onChange={nilai => setJenis(nilai as typeof jenis)}
            ariaLabel="Filter jenis tautan"
            options={[{ value: '', label: 'Semua Jenis' }, ...JENIS.map(nama => ({ value: nama, label: TAUTAN_AKSES_LABEL[nama] }))]}
          />
          <AdminFilterSelect
            value={label}
            onChange={nilai => setLabel(nilai as typeof label)}
            ariaLabel="Filter penanda tautan"
            options={[{ value: '', label: 'Semua Penanda' }, ...Object.entries(LABEL_TAUTAN).map(([value, teks]) => ({ value, label: teks }))]}
          />
        </AdminSearchPanel>

        {!data ? (
          gagal
            ? (
                <EmptyState
                  title="Daftar tautan belum bisa dimuat"
                  description="Periksa koneksi, lalu coba lagi."
                  icon={<Link2 size={18} />}
                  action={<Button size="sm" variant="outline" onClick={() => { void muat() }}>Coba lagi</Button>}
                />
              )
            : <LoadingState variant="list" label="Memuat tautan" />
        ) : tampil.length === 0 ? (
          <EmptyState
            title={data.tautan.length === 0 ? 'Belum ada tautan aktif' : 'Tidak ada tautan yang cocok'}
            description={data.tautan.length === 0 ? 'Tautan yang dibagikan pengguna akan muncul di sini.' : 'Ubah pencarian atau filternya.'}
            icon={<Link2 size={18} />}
          />
        ) : (
          <AdminTableShell className={adminContentStandardClassName}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tautan</TableHead>
                  <TableHead>Jenis</TableHead>
                  <TableHead className="text-right">Dokumen</TableHead>
                  <TableHead>Email luar</TableHead>
                  <TableHead>Dibuat</TableHead>
                  <TableHead className="w-24 text-center">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tampil.map(item => (
                  <TableRow key={item.id}>
                    <TableCell className="min-w-56 whitespace-normal">
                      <p className="break-words text-sm font-semibold text-on-surface">{item.judul}</p>
                      <p className="text-xs text-on-surface-variant">{TAUTAN_SUMBER_LABEL[item.sumber]} · {item.pembuat}</p>
                      {item.label.length > 0 && (
                        <p className="mt-1 flex flex-wrap gap-1">
                          {item.label.map(kode => <span key={kode} className={PENANDA_CLASS}>{LABEL_TAUTAN[kode]}</span>)}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-xs font-semibold">{TAUTAN_AKSES_LABEL[item.akses]}</TableCell>
                    <TableCell className="text-right text-sm tabular-nums">{item.jumlah_dokumen}</TableCell>
                    <TableCell className="text-xs">
                      {item.email_luar.length === 0 ? '-' : item.email_luar.map(email => <p key={email}>{email}</p>)}
                    </TableCell>
                    <TableCell className="text-xs">
                      <p>{formatDate(item.created_at)}</p>
                      <p className="text-on-surface-variant">{item.umur_hari === 0 ? 'Hari ini' : `${item.umur_hari} hari lalu`}</p>
                    </TableCell>
                    <TableCell className="text-center">
                      <Button
                        type="button"
                        variant="outline"
                        className={DANGER_ACTION_BUTTON_CLASS}
                        aria-label={`Cabut tautan ${item.judul}`}
                        onClick={() => setDicabut(item)}
                      >
                        Cabut
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </AdminTableShell>
        )}
      </div>

      <AdminConfirmationDialog
        open={dicabut !== null}
        onOpenChange={(open) => { if (!open && !bekerja) setDicabut(null) }}
        title="Cabut tautan ini?"
        confirmLabel={bekerja ? 'Mencabut...' : 'Cabut Tautan'}
        onConfirm={cabut}
        loading={bekerja}
      >
        Tautan <strong className="text-text-strong">{dicabut?.judul}</strong> yang dibuat {dicabut?.pembuat} tidak akan bisa dibuka lagi,
        termasuk dari aplikasi lain yang sudah menyimpannya. Tindakan ini tidak dapat dibatalkan.
      </AdminConfirmationDialog>
    </PageLayout>
  )
}
