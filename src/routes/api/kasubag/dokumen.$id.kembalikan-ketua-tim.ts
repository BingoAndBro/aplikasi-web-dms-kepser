import { createFileRoute } from '@tanstack/react-router'
import { ROLES } from '#/lib/constants/roles'
import { buatHandlerKembalikanKetuaTim } from '#/lib/dokumen/kembalikan-ketua-tim'

// POST /api/kasubag/dokumen/$id/kembalikan-ketua-tim — Kasubag mengembalikan dokumen yang ditambahkan PJ Kegiatan
export const Route = createFileRoute('/api/kasubag/dokumen/$id/kembalikan-ketua-tim')({
  server: {
    handlers: {
      POST: buatHandlerKembalikanKetuaTim(ROLES.KEPALA_SUB_BAGIAN_UMUM),
    },
  },
})
