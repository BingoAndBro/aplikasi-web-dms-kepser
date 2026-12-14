/**
 * Bagikan Tautan dan Riwayat Tautan di rincian berkas Kepala Sub Bagian Umum. Isi tautannya mengikuti isi
 * berkas, dan tiap jenis akses hanya punya satu tautan aktif: jenis yang sudah dibagikan menampilkan
 * tautannya, bukan tombol Buat. Server: src/lib/laporan/tautan-berkas.ts.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { History, Link2, Loader2 } from 'lucide-react'

import { DANGER_ACTION_BUTTON_CLASS, DIALOG_PRIMARY_BUTTON_CLASS, DIALOG_SECONDARY_BUTTON_CLASS } from '#/components/laporan/actionButtonStyles'
import { PilihanAkses, usePilihanAkses } from '#/components/laporan/PilihanAkses'
import { RincianTautanDrive } from '#/components/laporan/RincianTautanDrive'
import { RiwayatTautanDialog } from '#/components/laporan/RiwayatTautanDialog'
import { CATATAN_KUNING_CLASS, CATATAN_MERAH_CLASS, TautanUrlField, currentOrigin, errorMessage } from '#/components/laporan/tautan-ui'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { useCabutTautan } from '#/hooks/useCabutTautan'
import { ApiError, apiFetch } from '#/lib/api-client'
import { apiMutation } from '#/lib/api-mutation'
import { TAUTAN_API } from '#/lib/constants/routes'
import { resolveTautanUrl, type TautanBerkasDibuatResponse, type TautanBerkasResponse, type TautanListItem } from '#/lib/laporan/tautan-shared'
import { formatDate } from '#/lib/utils/format'

const PERINGATAN_MASIH_TERBUKA = 'Berkas ini masih terbuka. Dokumen yang ditambahkan nanti otomatis ikut terlihat oleh semua orang yang memegang link ini.'
const TOMBOL_CLASS = 'h-10 w-full gap-1.5 rounded-xl border-brand-border bg-bg-surface text-xs font-bold'

/** Berkasnya baru saja punya tautan jenis itu, mis. dibuat dari tab lain. */
const sudahAda = (error: unknown) => (
  error instanceof ApiError && error.status === 409
  && typeof error.payload === 'object' && error.payload !== null && 'tautan' in error.payload
)

export function TautanBerkas({ berkasId, terbuka, dimusnahkan, onBerubah }: {
  berkasId: string
  terbuka: boolean
  dimusnahkan: boolean
  /** Tautan dibuat atau dicabut: riwayat berkasnya bertambah. */
  onBerubah: () => void
}) {
  const [dialog, setDialog] = useState<'BAGIKAN' | 'RIWAYAT' | null>(null)
  const tutup = (open: boolean) => { if (!open) setDialog(null) }

  return (
    <>
      <Button type="button" size="lg" variant="outline" className={TOMBOL_CLASS} disabled={dimusnahkan} onClick={() => setDialog('BAGIKAN')}>
        <Link2 size={14} />
        Bagikan Tautan
      </Button>
      {dimusnahkan && (
        <p className="px-1 text-xs font-medium text-zinc-600">File berkas ini sudah dimusnahkan, jadi tidak bisa dibagikan lagi.</p>
      )}
      <Button type="button" size="lg" variant="outline" className={TOMBOL_CLASS} onClick={() => setDialog('RIWAYAT')}>
        <History size={14} />
        Riwayat Tautan
      </Button>

      <BagikanBerkasDialog open={dialog === 'BAGIKAN'} onOpenChange={tutup} berkasId={berkasId} terbuka={terbuka} onBerubah={onBerubah} />
      <RiwayatTautanDialog
        open={dialog === 'RIWAYAT'}
        onOpenChange={tutup}
        alamat={TAUTAN_API.berkas(berkasId)}
        keterangan="Semua tautan berkas ini, termasuk yang dibuat pejabat sebelumnya."
        onDicabut={onBerubah}
      />
    </>
  )
}

function BagikanBerkasDialog({ open, onOpenChange, berkasId, terbuka, onBerubah }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  berkasId: string
  terbuka: boolean
  onBerubah: () => void
}) {
  const { showToast } = useAppToast()
  const pilihan = usePilihanAkses(open)
  const [data, setData] = useState<TautanBerkasResponse | null>(null)
  const [gagalMuat, setGagalMuat] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const urutan = useRef(0)

  const muat = useCallback(async () => {
    // Jawaban yang tersalip permintaan lebih baru, atau tiba setelah dialog ditutup, dibuang.
    const nomor = ++urutan.current
    setGagalMuat('')
    try {
      const hasil = await apiFetch<TautanBerkasResponse>(TAUTAN_API.berkas(berkasId))
      if (nomor === urutan.current) setData(hasil)
    } catch (err) {
      if (nomor === urutan.current) setGagalMuat(errorMessage(err, 'Tautan berkas belum bisa dimuat'))
    }
  }, [berkasId])

  useEffect(() => {
    if (!open) return
    setData(null)
    setError('')
    void muat()
    return () => { urutan.current += 1 }
  }, [open, muat])

  const aktif = (data?.tautan ?? []).filter(item => item.revoked_at === null)
  const terpilih = aktif.find(item => item.akses === pilihan.akses)

  async function buat() {
    if (pilihan.galatDraf) {
      setError(pilihan.galatDraf)
      return
    }
    setPending(true)
    setError('')
    try {
      await apiMutation<TautanBerkasDibuatResponse>(TAUTAN_API.berkas(berkasId), {
        body: { akses: pilihan.akses, email_luar: pilihan.emailLuar },
      })
      showToast({
        title: 'Tautan dibuat',
        description: pilihan.akses === 'DRIVE'
          ? 'Folder Google Drive sedang disiapkan. Linknya muncul di sini setelah siap.'
          : 'Salin tautannya, lalu kirim ke yang memerlukan.',
        variant: 'success',
      })
      onBerubah()
      await muat()
    } catch (err) {
      pilihan.tanggapiGalat(err)
      setError(errorMessage(err, 'Gagal membuat tautan'))
      if (sudahAda(err)) await muat()
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(berikutnya) => { if (!pending) onOpenChange(berikutnya) }}>
      <DialogContent className="border-brand-border bg-bg-surface shadow-2xl shadow-zinc-950/10 sm:max-w-2xl sm:rounded-3xl">
        <DialogHeader>
          <DialogTitle>Bagikan Tautan Berkas</DialogTitle>
          <DialogDescription>
            {data ? `${data.judul}. ` : ''}Isi tautan selalu sama dengan isi berkas saat dibuka. Berlaku sampai dicabut.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-5 pb-2">
          {gagalMuat && !data ? (
            <div role="alert" className={`${CATATAN_MERAH_CLASS} flex flex-wrap items-center justify-between gap-2`}>
              <p>{gagalMuat}</p>
              <Button type="button" variant="outline" className={DIALOG_SECONDARY_BUTTON_CLASS} onClick={() => { void muat() }}>Coba lagi</Button>
            </div>
          ) : !data ? (
            <div className="h-40 animate-pulse rounded-xl bg-zinc-100" role="status" aria-label="Memuat tautan berkas" />
          ) : (
            <>
              <PilihanAkses pilihan={pilihan} disabled={pending} onUbah={() => setError('')} sudahAktif={aktif.map(item => item.akses)} />
              {terbuka && <p className={CATATAN_KUNING_CLASS}>{PERINGATAN_MASIH_TERBUKA}</p>}
              {error && (
                <p role="alert" className={CATATAN_MERAH_CLASS} ref={element => element?.scrollIntoView({ block: 'nearest' })}>{error}</p>
              )}
              {terpilih && (
                <TautanAktif
                  key={terpilih.id}
                  tautan={terpilih}
                  publicBaseUrl={data.public_base_url}
                  onDicabut={() => { onBerubah(); void muat() }}
                />
              )}
            </>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className={DIALOG_SECONDARY_BUTTON_CLASS} disabled={pending} onClick={() => onOpenChange(false)}>
            Tutup
          </Button>
          {data && !terpilih && (
            <Button type="button" className={DIALOG_PRIMARY_BUTTON_CLASS} disabled={pending || !pilihan.siap} onClick={() => { void buat() }}>
              {pending ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
              {pending ? 'Membuat Tautan...' : 'Buat Tautan'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Tautan yang sudah ada untuk jenis yang dipilih: salin, kelola email (Drive), atau cabut. */
function TautanAktif({ tautan, publicBaseUrl, onDicabut }: {
  tautan: TautanListItem
  publicBaseUrl: string | null
  onDicabut: () => void
}) {
  const { cabut, mencabutId } = useCabutTautan()
  const [akunDiganti, setAkunDiganti] = useState(false)
  const wadah = useRef<HTMLElement>(null)
  // Setelah dibuat, linknya bisa berada di bawah bagian dialog yang terlihat.
  useEffect(() => { wadah.current?.scrollIntoView({ block: 'nearest' }) }, [])

  return (
    <section ref={wadah} aria-label="Tautan yang sudah dibagikan" className="space-y-3 rounded-2xl border border-brand-border bg-brand-surface/30 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-zinc-950">Sudah dibagikan sejak {formatDate(tautan.created_at)}</p>
        <Button
          type="button"
          variant="outline"
          className={DANGER_ACTION_BUTTON_CLASS}
          disabled={mencabutId !== null}
          onClick={() => { void cabut(tautan).then((berhasil) => { if (berhasil) onDicabut() }) }}
        >
          {mencabutId ? <Loader2 size={14} className="animate-spin" /> : null}
          Cabut
        </Button>
      </div>
      {tautan.path
        ? <TautanUrlField url={resolveTautanUrl(tautan.path, publicBaseUrl, currentOrigin())} />
        : (
            <>
              {akunDiganti && (
                <p className={CATATAN_KUNING_CLASS}>
                  Akun Google Drive kantor sudah diganti, jadi dokumen baru tidak lagi masuk ke tautan ini. Cabut tautan ini, lalu buat yang baru.
                </p>
              )}
              <RincianTautanDrive tautanId={tautan.id} onMuat={rincian => setAkunDiganti(!rincian.bisa_tambah_email)} />
            </>
          )}
    </section>
  )
}
