import { createFileRoute } from '@tanstack/react-router'
import { ROLES } from '#/lib/constants/roles'
import { buatHandlerKembalikanKetuaTim } from '#/lib/dokumen/kembalikan-ketua-tim'

// POST /api/ppk/dokumen/$id/kembalikan-ketua-tim — PPK mengembalikan dokumen yang ditambahkan PJ Kegiatan
export const Route = createFileRoute('/api/ppk/dokumen/$id/kembalikan-ketua-tim')({
  server: {
    handlers: {
      POST: buatHandlerKembalikanKetuaTim(ROLES.PPK),
    },
  },
})
