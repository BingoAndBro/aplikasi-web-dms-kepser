/**
 * Isi satu tautan Google Drive milik pembuatnya: kemajuan, link folder, link tiap dokumen, dan email luar.
 * Dipakai setelah tautan dibuat dan di Riwayat Tautan.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, ExternalLink, Loader2, RotateCcw } from 'lucide-react'

import {
  ACTION_BUTTON_ICON_CLASS,
  COMPACT_ACTION_BUTTON_CLASS,
  DIALOG_SECONDARY_BUTTON_CLASS,
} from '#/components/laporan/actionButtonStyles'
import { EmailLuarTautan } from '#/components/laporan/EmailLuarTautan'
import { CATATAN_KUNING_CLASS, CATATAN_MERAH_CLASS, JUDUL_BAGIAN_CLASS, TautanUrlField, errorMessage } from '#/components/laporan/tautan-ui'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { useConfirm } from '#/hooks/useConfirm'
import { apiFetch } from '#/lib/api-client'
import { apiMutation } from '#/lib/api-mutation'
import { copyTextToClipboard } from '#/lib/clipboard'
import { TAUTAN_API } from '#/lib/constants/routes'
import { ALASAN_DILEWATI_LABEL, type TautanDriveDokumen, type TautanDriveRincianResponse } from '#/lib/google-drive/shared'
import { formatDate } from '#/lib/utils/format'

/** Jeda polling selama tautan atau akses email masih disiapkan. */
const RINCIAN_POLL_MS = 3000

const TOMBOL_RINGKAS = `${DIALOG_SECONDARY_BUTTON_CLASS} ${COMPACT_ACTION_BUTTON_CLASS}`
const sedangDisiapkan = (data: TautanDriveRincianResponse) => data.drive_status === 'MENUNGGU' || data.drive_status === 'MENGUNGGAH'

export function kemajuanTautan({ jumlah_siap: siap, jumlah_dokumen: semua, jumlah_dilewati: dilewati }: Pick<
  TautanDriveRincianResponse, 'jumlah_siap' | 'jumlah_dokumen' | 'jumlah_dilewati'
>): string {
  return `${siap} dari ${semua} dokumen siap${dilewati > 0 ? `, ${dilewati} dilewati` : ''}`
}

export function RincianTautanDrive({ tautanId, tanpaStatus = false, onMuat }: {
  tautanId: string
  /** Riwayat sudah menampilkan status dan link foldernya sendiri. */
  tanpaStatus?: boolean
  onMuat?: (data: TautanDriveRincianResponse) => void
}) {
  const confirm = useConfirm()
  const { showToast } = useAppToast()
  const [data, setData] = useState<TautanDriveRincianResponse | null>(null)
  const [galat, setGalat] = useState<string | null>(null)
  const [halaman, setHalaman] = useState(1)
  const [putaran, setPutaran] = useState(0)
  const [draf, setDraf] = useState('')
  const [bekerja, setBekerja] = useState<'SALIN' | 'COBA' | null>(null)
  const wadahRef = useRef<HTMLDivElement>(null)
  const hidup = useRef(true)
  const urutan = useRef(0)
  const onMuatRef = useRef(onMuat)
  onMuatRef.current = onMuat

  const muat = useCallback(async () => {
    // Jawaban yang tersalip permintaan lebih baru, atau tiba setelah ditutup, dibuang.
    const nomor = ++urutan.current
    try {
      const hasil = await apiFetch<TautanDriveRincianResponse>(TAUTAN_API.rincian(tautanId, halaman))
      if (!hidup.current || nomor !== urutan.current) return
      setData(hasil)
      setGalat(null)
      onMuatRef.current?.(hasil)
    } catch (error) {
      if (hidup.current && nomor === urutan.current) setGalat(errorMessage(error, 'Rincian tautan belum bisa dimuat'))
    } finally {
      if (hidup.current && nomor === urutan.current) setPutaran(nilai => nilai + 1)
    }
  }, [tautanId, halaman])

  useEffect(() => {
    hidup.current = true
    void muat()
    return () => { hidup.current = false }
  }, [muat])

  const berproses = galat !== null || (data !== null && (
    sedangDisiapkan(data) || data.email_luar.some(({ status }) => status === 'MENUNGGU')
  ))
  useEffect(() => {
    if (!berproses) return
    const timer = setTimeout(() => { void muat() }, RINCIAN_POLL_MS)
    return () => clearTimeout(timer)
  }, [berproses, putaran, muat])

  async function salin(teks: string, pesan: string) {
    const berhasil = await copyTextToClipboard(teks, { container: wadahRef.current })
    showToast(berhasil
      ? { title: 'Tersalin', description: pesan, variant: 'success' }
      : { title: 'Gagal menyalin', description: 'Buka linknya, lalu salin dari alamat browser.', variant: 'warning' })
    return berhasil
  }

  async function salinSemua(isi: TautanDriveRincianResponse) {
    setBekerja('SALIN')
    try {
      const dokumen: TautanDriveDokumen[] = []
      for (let nomor = 1; nomor <= isi.jumlah_halaman; nomor += 1) {
        dokumen.push(...(nomor === isi.halaman
          ? isi
          : await apiFetch<TautanDriveRincianResponse>(TAUTAN_API.rincian(tautanId, nomor))).dokumen)
      }
      // Dipisah tab: menjadi dua kolom bila ditempel ke Excel.
      const baris = dokumen.flatMap(({ nama, url }) => (url ? [`${nama ?? 'Dokumen'}\t${url}`] : []))
      await salin(baris.join('\n'), `${baris.length} link dokumen tersalin beserta namanya.`)
    } catch (error) {
      showToast({ title: 'Gagal', description: errorMessage(error, 'Daftar link belum bisa disalin'), variant: 'error' })
    } finally {
      setBekerja(null)
    }
  }

  async function cobaLagi() {
    setBekerja('COBA')
    try {
      await apiMutation(TAUTAN_API.cobaLagi(tautanId))
    } catch (error) {
      showToast({ title: 'Gagal', description: errorMessage(error, 'Tautan belum bisa dicoba lagi'), variant: 'error' })
    } finally {
      setBekerja(null)
    }
    await muat()
  }

  if (!data) {
    return galat
      ? <p role="alert" className={CATATAN_MERAH_CLASS}>{galat}</p>
      : <div className="h-24 animate-pulse rounded-xl bg-zinc-100" role="status" aria-label="Memuat rincian tautan" />
  }

  const menyiapkan = sedangDisiapkan(data)
  return (
    <div ref={wadahRef} className="space-y-4">
      {!tanpaStatus && (
        <div className="space-y-2" aria-live="polite">
          {data.drive_tertunda_akun && (
            <p className={CATATAN_KUNING_CLASS}>
              Tertunda: akun Drive perlu dihubungkan ulang oleh Admin. Setelah itu tautan dilanjutkan otomatis.
            </p>
          )}
          {menyiapkan && !data.drive_tertunda_akun && (
            <div className="rounded-xl border border-info-border bg-info-surface px-4 py-3 text-info-text">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Loader2 size={15} className="shrink-0 animate-spin" />
                Menyiapkan, {kemajuanTautan(data)}
              </p>
              <p className="mt-1 text-xs font-medium">Tetap berjalan bila dialog ditutup. Linknya nanti ada di Riwayat Tautan.</p>
            </div>
          )}
          {data.drive_status === 'GAGAL' && (
            <div className={`${CATATAN_MERAH_CLASS} flex flex-wrap items-center justify-between gap-2`}>
              <p>{`Gagal: ${data.drive_galat ?? 'tautan tidak selesai disiapkan'}`}</p>
              <Button type="button" variant="outline" className={TOMBOL_RINGKAS} disabled={bekerja !== null} onClick={() => { void cobaLagi() }}>
                {bekerja === 'COBA' ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} className={ACTION_BUTTON_ICON_CLASS} />}
                Coba lagi
              </Button>
            </div>
          )}
          {data.drive_url && (
            <>
              <TautanUrlField url={data.drive_url} copyLabel="Salin link Drive" openLabel="Buka di Drive" ariaLabel="Link Google Drive" />
              <p className="text-xs font-semibold text-zinc-700">Segera buka link ini untuk memastikan bisa diakses.</p>
            </>
          )}
        </div>
      )}
      {data.link_berubah_sejak && data.drive_url && (
        <p className={CATATAN_KUNING_CLASS}>
          Link folder berubah sejak {formatDate(data.link_berubah_sejak)}. Bagikan ulang link yang baru.
        </p>
      )}

      <section className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h4 className={JUDUL_BAGIAN_CLASS}>Link per dokumen</h4>
            <p className="mt-0.5 text-xs font-medium text-zinc-600">{kemajuanTautan(data)}</p>
          </div>
          {data.jumlah_siap > 0 && (
            <Button type="button" variant="outline" className={TOMBOL_RINGKAS} disabled={bekerja !== null} onClick={() => { void salinSemua(data) }}>
              {bekerja === 'SALIN' ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} className={ACTION_BUTTON_ICON_CLASS} />}
              Salin semua link
            </Button>
          )}
        </div>
        <ul className="max-h-64 divide-y divide-zinc-100 overflow-y-auto rounded-xl border border-zinc-200">
          {data.dokumen.map(dokumen => <BarisDokumen key={dokumen.id} dokumen={dokumen} onSalin={salin} />)}
        </ul>
        {data.jumlah_halaman > 1 && (
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-zinc-600">
            <Button type="button" variant="outline" className={TOMBOL_RINGKAS} disabled={data.halaman <= 1} onClick={() => setHalaman(data.halaman - 1)}>
              <ChevronLeft size={14} />
              Sebelumnya
            </Button>
            <span>Halaman {data.halaman} dari {data.jumlah_halaman}</span>
            <Button type="button" variant="outline" className={TOMBOL_RINGKAS} disabled={data.halaman >= data.jumlah_halaman} onClick={() => setHalaman(data.halaman + 1)}>
              Berikutnya
              <ChevronRight size={14} />
            </Button>
          </div>
        )}
      </section>

      <EmailLuarTautan
        emails={data.email_luar}
        draf={draf}
        onDraf={setDraf}
        bisaTambah={data.bisa_tambah_email}
        onTambah={async (email) => {
          await apiMutation(TAUTAN_API.tambahEmail(tautanId), { body: { email } })
          await muat()
        }}
        onHapus={async ({ id, email }) => {
          const setuju = await confirm({
            tone: 'destructive',
            title: 'Cabut akses email ini?',
            description: `${email} tidak bisa membuka tautan ini lagi.`,
            confirmLabel: 'Cabut Akses',
          })
          if (!setuju) return
          await apiMutation(TAUTAN_API.cabutEmail(tautanId, id))
          await muat()
        }}
      />
    </div>
  )
}

function BarisDokumen({ dokumen, onSalin }: {
  dokumen: TautanDriveDokumen
  onSalin: (teks: string, pesan: string) => Promise<boolean>
}) {
  const [tersalin, setTersalin] = useState(false)
  useEffect(() => {
    if (!tersalin) return
    const timer = setTimeout(() => setTersalin(false), 2000)
    return () => clearTimeout(timer)
  }, [tersalin])
  const nama = dokumen.nama ?? 'Dokumen yang sudah dihapus'

  return (
    <li className="flex items-center gap-2 py-2 pl-3 pr-2">
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold text-zinc-900">{nama}</p>
        {dokumen.status === 'MENUNGGU' && <p className="text-xs font-medium text-info-text">Menunggu masuk arsip</p>}
        {dokumen.alasan && (
          <p className="text-xs font-semibold text-amber-800">
            {dokumen.status === 'DILEWATI' ? 'Dilewati: ' : 'Kosong sementara: '}{ALASAN_DILEWATI_LABEL[dokumen.alasan]}
          </p>
        )}
        {dokumen.link_berubah_sejak && (
          <p className="text-xs font-semibold text-amber-800">Link berubah sejak {formatDate(dokumen.link_berubah_sejak)}</p>
        )}
      </div>
      {dokumen.url && (
        <div className="flex shrink-0 gap-1">
          <Button
            type="button"
            variant="ghost"
            className="size-9 rounded-lg p-0 text-zinc-600 hover:bg-brand-surface"
            aria-label={`Salin link ${nama}`}
            title="Salin link"
            onClick={() => { void onSalin(dokumen.url!, 'Link dokumen tersalin.').then(setTersalin) }}
          >
            {tersalin ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
          </Button>
          <Button
            nativeButton={false}
            render={<a href={dokumen.url} target="_blank" rel="noopener noreferrer" />}
            variant="ghost"
            className="size-9 rounded-lg p-0 text-zinc-600 hover:bg-brand-surface"
            aria-label={`Buka ${nama} di Drive`}
            title="Buka di Drive"
          >
            <ExternalLink size={15} />
          </Button>
        </div>
      )}
    </li>
  )
}
