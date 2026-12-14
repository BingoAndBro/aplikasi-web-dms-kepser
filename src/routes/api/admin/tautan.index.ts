import { createFileRoute } from '@tanstack/react-router'

import { NO_STORE, requireDriveAdmin } from '#/lib/google-drive/admin-route'
import { listTautanAktif } from '#/lib/laporan/tautan-repository'
import { labelTautan, umurHari, type TautanAdminResponse } from '#/lib/laporan/tautan-shared'

// GET /api/admin/tautan -- ADMIN. Semua tautan aktif dari semua pengguna. Token, link, dan daftar
// dokumen tidak pernah dikirim: ADMIN tidak membaca dokumen.
export const Route = createFileRoute('/api/admin/tautan/')({
  ssr: false,
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const session = await requireDriveAdmin(request)
        if (session instanceof Response) return session
        try {
          const now = new Date()
          const jumlah: TautanAdminResponse['jumlah_per_jenis'] = { LOGIN: 0, PUBLIK: 0, DRIVE: 0 }
          const tautan = (await listTautanAktif()).map((row) => {
            jumlah[row.akses] += 1
            const umur = umurHari(row.createdAt, now)
            return {
              id: row.id,
              sumber: row.sumber,
              judul: row.judul,
              pembuat: row.pembuat,
              akses: row.akses,
              jumlah_dokumen: row.jumlahDokumen,
              email_luar: row.emailLuar,
              created_at: row.createdAt.toISOString(),
              umur_hari: umur,
              label: labelTautan({ umur, pembuatAktif: row.pembuatAktif }),
            }
          })
          return Response.json({ tautan, jumlah_per_jenis: jumlah } satisfies TautanAdminResponse, { headers: NO_STORE })
        } catch (error) {
          console.error('[admin/tautan] gagal memuat daftar tautan', error instanceof Error ? error.name : 'galat')
          return Response.json({ error: 'Gagal memuat daftar tautan' }, { status: 500 })
        }
      },
    },
  },
})
