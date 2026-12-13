import { createFileRoute } from '@tanstack/react-router'
import { ROLES } from '#/lib/constants/roles'
import { buatHandlerKembalikanKetuaTim } from '#/lib/dokumen/kembalikan-ketua-tim'

// POST /api/ppspm/dokumen/$id/kembalikan-ketua-tim — PPSPM mengembalikan dokumen yang ditambahkan PJ Kegiatan
export const Route = createFileRoute('/api/ppspm/dokumen/$id/kembalikan-ketua-tim')({
  server: {
    handlers: {
      POST: buatHandlerKembalikanKetuaTim(ROLES.PPSPM),
    },
  },
})
