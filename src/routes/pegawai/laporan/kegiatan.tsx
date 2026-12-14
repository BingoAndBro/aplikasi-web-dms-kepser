import { createFileRoute, redirect } from '@tanstack/react-router'

// Laporan Kegiatan sudah digabung ke Laporan Kinerja; penanda halaman lama tetap membuka isi yang sama.
export const Route = createFileRoute('/pegawai/laporan/kegiatan')({
  beforeLoad: () => {
    throw redirect({ to: '/pegawai/laporan/kinerja', search: { kegiatan: 'saya' } })
  },
})
