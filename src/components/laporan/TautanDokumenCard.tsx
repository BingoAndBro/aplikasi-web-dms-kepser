import { Clock3 } from 'lucide-react'

import { StreamedAttachmentViewer } from '#/components/dokumen/StreamedAttachmentViewer'
import { laporanStatusLabel } from '#/lib/laporan/status-laporan'
import { buildTautanDokumenFileUrl, buildTautanManualFileUrl, type TautanDokumenItem } from '#/lib/laporan/tautan-shared'
import { formatDate } from '#/lib/utils/format'

/** Satu dokumen beserta lampirannya di halaman /tautan/<token>. */
export function TautanDokumenCard({ token, dokumen }: { token: string; dokumen: TautanDokumenItem }) {
  const isManual = dokumen.sumber === 'MANUAL'
  const meta = [dokumen.kegiatan_nama, dokumen.fungsi_nama, dokumen.pengaju_nama].filter(Boolean).join(' · ')

  return (
    <article className="space-y-3 rounded-[22px] border border-zinc-200/80 bg-bg-surface p-4 shadow-[0_2px_10px_rgba(15,23,42,0.06)] sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-zinc-950">{dokumen.judul}</h2>
          {meta && <p className="mt-1 text-xs font-medium text-zinc-500">{meta}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.08em] text-zinc-600">
            {isManual ? 'Dokumen Tambahan KSBU' : laporanStatusLabel(dokumen.status ?? '')}
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
            <Clock3 size={14} aria-hidden="true" />
            {dokumen.tanggal ? formatDate(dokumen.tanggal) : '-'}
          </span>
        </div>
      </div>

      <StreamedAttachmentViewer
        unavailableMessage={dokumen.lampiran_tidak_tersedia}
        items={dokumen.lampiran.map(lampiran => ({
          key: lampiran.ref,
          nama: lampiran.nama,
          meta: lampiran.is_pdf ? 'PDF' : 'File',
          isPdf: lampiran.is_pdf,
          previewUrl: isManual
            ? buildTautanManualFileUrl(token, dokumen.id, lampiran.ref, 'preview')
            : buildTautanDokumenFileUrl(token, dokumen.id, Number(lampiran.ref), 'preview'),
          downloadUrl: isManual
            ? buildTautanManualFileUrl(token, dokumen.id, lampiran.ref, 'download')
            : buildTautanDokumenFileUrl(token, dokumen.id, Number(lampiran.ref), 'download'),
          fallbackFilename: lampiran.nama || 'lampiran',
          linkHref: lampiran.link_path,
        }))}
      />
    </article>
  )
}
