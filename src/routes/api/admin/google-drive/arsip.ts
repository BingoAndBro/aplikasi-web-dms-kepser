import { createFileRoute } from '@tanstack/react-router'

import { driveRouteError, parseDriveBody, requireDriveAdmin, requireDriveConfig } from '#/lib/google-drive/admin-route'
import { muatAkunAktif } from '#/lib/google-drive/akun-repository'
import { cobaLagiArsip, mintaPemeriksaan, setujuiBuatUlang } from '#/lib/google-drive/arsip-admin'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { aksiArsipRequestSchema } from '#/lib/schemas/google-drive'

const tolak = (kode: string, error: string) => Response.json({ error, kode }, { status: 409 })

// POST /api/admin/google-drive/arsip -- ADMIN. Aksi kartu arsip: periksa sekarang, coba lagi yang
// gagal, dan buat ulang (hanya saat rem pengaman aktif). Semuanya hanya mengantrekan pekerjaan.
export const Route = createFileRoute('/api/admin/google-drive/arsip')({
  ssr: false,
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const session = await requireDriveAdmin(request)
        if (session instanceof Response) return session
        const config = requireDriveConfig()
        if (config instanceof Response) return config
        const body = await parseDriveBody(request, aksiArsipRequestSchema)
        if (body instanceof Response) return body

        try {
          const akun = await muatAkunAktif()
          if (!akun) return tolak('BELUM_ADA_AKUN', 'Belum ada akun Google Drive terhubung')
          if (akun.perluHubungUlangSejak) return tolak('PERLU_HUBUNG_ULANG', 'Hubungkan ulang akun Google Drive lebih dulu')

          const input = { akunId: akun.id, now: new Date() }
          let jumlah: number | undefined
          if (body.aksi === 'PERIKSA_SEKARANG') await mintaPemeriksaan(input)
          if (body.aksi === 'COBA_LAGI') jumlah = await cobaLagiArsip(input)
          if (body.aksi === 'BUAT_ULANG' && !await setujuiBuatUlang(input)) {
            return tolak('TIDAK_PERLU', 'Tidak ada yang perlu dibuat ulang. Muat ulang halaman ini')
          }
          console.info('[admin/google-drive] aksi arsip', { actor: session.user.id, akunId: akun.id, aksi: body.aksi })
          triggerDriveRunner()
          return Response.json({ success: true, jumlah })
        } catch (error) {
          return driveRouteError(error, 'arsip')
        }
      },
    },
  },
})
