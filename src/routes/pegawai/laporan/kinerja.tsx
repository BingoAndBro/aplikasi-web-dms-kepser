import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { z } from 'zod'

import { MonitoringRealisasiView } from '#/components/kinerja/MonitoringRealisasiView'
import { createMonitoringRealisasiHandlers } from '#/components/kinerja/monitoringRealisasiNavigation'

// Laporan Kinerja untuk PJ Kegiatan dan Kepala Sub Bagian Umum. Isinya sama dengan halaman PJ Kinerja;
// server yang menentukan siapa yang boleh membukanya.
export const Route = createFileRoute('/pegawai/laporan/kinerja')({
  validateSearch: z.object({
    fungsiId: z.string().optional(),
    kegiatanId: z.string().optional(),
    komponenId: z.string().optional(),
    groupBy: z.enum(['kegiatan', 'pegawai']).optional(),
    pegawaiId: z.string().optional(),
    periode: z.enum(['BULANAN', 'TRIWULAN', 'TAHUNAN', 'SEMUA', 'KUSTOM']).optional(),
    tahun: z.number().optional(),
    triwulan: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
    bulan: z.number().int().min(1).max(12).optional(),
    dari: z.string().optional(),
    sampai: z.string().optional(),
    kegiatan: z.literal('saya').optional(),
  }),
  component: LaporanKinerjaPage,
})

function LaporanKinerjaPage() {
  const navigate = useNavigate()
  const search = Route.useSearch()
  const handlers = createMonitoringRealisasiHandlers(search, (next) =>
    navigate({ to: '/pegawai/laporan/kinerja', search: next }),
  )

  return <MonitoringRealisasiView {...handlers} scope="laporan_kinerja" saringanKegiatan />
}
