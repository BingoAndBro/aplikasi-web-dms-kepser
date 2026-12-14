// Bagikan Tautan, Riwayat Tautan, dan Unduh ZIP untuk dokumen yang sedang tampil di Laporan Kinerja.
import { useState } from 'react'
import { Download } from 'lucide-react'

import { ACTION_BUTTON_ICON_CLASS, TOOLBAR_ACTION_BUTTON_CLASS } from '#/components/laporan/actionButtonStyles'
import { BagikanTautanActions } from '#/components/laporan/BagikanTautan'
import { ExportZipDialog } from '#/components/laporan/ExportZipDialog'
import { CATATAN_KUNING_CLASS } from '#/components/laporan/tautan-ui'
import { Button } from '#/components/ui/button'
import type { LingkupKinerja } from '#/lib/laporan/lingkup-kinerja'
import { TAUTAN_SUMBER } from '#/lib/laporan/tautan-shared'

const PERINGATAN_TERPOTONG = 'Hanya dokumen yang tampil yang dimasukkan. Persempit periode agar lengkap.'

export function AksiLaporanKinerja({ lingkup, terpotong }: {
  lingkup: LingkupKinerja
  /** Data laporannya terpotong batas baris, jadi isinya belum lengkap. */
  terpotong: boolean
}) {
  const [zipTerbuka, setZipTerbuka] = useState(false)
  const { judul, keterangan, dokumenIds, manualArsipIds } = lingkup
  const peringatan = terpotong ? PERINGATAN_TERPOTONG : undefined

  return (
    <div className="flex flex-wrap items-center gap-2">
      <BagikanTautanActions
        sumber={TAUTAN_SUMBER.LAPORAN_KINERJA}
        dokumenIds={dokumenIds}
        manualArsipIds={manualArsipIds}
        defaultJudul={judul}
        keterangan={keterangan}
        peringatan={peringatan}
      />
      <Button
        type="button"
        variant="outline"
        className={TOOLBAR_ACTION_BUTTON_CLASS}
        disabled={dokumenIds.length + manualArsipIds.length === 0}
        onClick={() => setZipTerbuka(true)}
      >
        <Download size={15} className={ACTION_BUTTON_ICON_CLASS} />
        Unduh ZIP
      </Button>
      <ExportZipDialog
        open={zipTerbuka}
        onOpenChange={setZipTerbuka}
        endpoint="/api/laporan/kinerja/export-zip"
        body={{ dokumen_ids: dokumenIds, manual_arsip_ids: manualArsipIds }}
        title="Unduh ZIP"
        description={`Berisi dokumen yang sedang tampil. ${keterangan}`}
      >
        {peringatan && <p className={CATATAN_KUNING_CLASS}>{peringatan}</p>}
      </ExportZipDialog>
    </div>
  )
}
