import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { ArsipDriveCard } from '#/components/admin/ArsipDriveCard'
import type { RingkasanArsip } from '#/lib/google-drive/shared'

vi.mock('#/components/ui/AppToast', () => ({ useAppToast: () => ({ showToast: vi.fn() }) }))

const sehat: RingkasanArsip = {
  terunggah: 1234,
  menunggu: 0,
  gagal: 0,
  file_tidak_tersedia: 0,
  perlu_tinjauan_sejak: null,
  robot: { email: 'robot@proyek.iam.gserviceaccount.com', masalah: null },
  pemeriksaan: {
    berjalan: false,
    terakhir_pada: '2026-12-13T12:04:00.000Z',
    berikutnya_pada: '2026-12-14T12:00:00.000Z',
    galat: null,
    hasil: { item_diperiksa: 5000, dokumen_diantrekan: 0, diperbaiki: 0, hilang: 0 },
  },
}
const tampil = (ubah: Partial<RingkasanArsip> = {}, pemeriksaan: Partial<RingkasanArsip['pemeriksaan']> = {}, bisaDijalankan = true) =>
  renderToStaticMarkup(
    createElement(ArsipDriveCard, {
      arsip: { ...sehat, ...ubah, pemeriksaan: { ...sehat.pemeriksaan, ...pemeriksaan } },
      emailAkun: 'kantor@contoh.test',
      bisaDijalankan,
      onBerubah: async () => undefined,
      pesanGalat: () => '',
    }),
  )

describe('ArsipDriveCard', () => {
  it('arsip sehat: angka, "Semua sesuai.", dan hanya tombol Periksa sekarang', () => {
    const html = tampil()
    expect(html).toContain('1.234')
    expect(html).toContain('Semua sesuai.')
    expect(html).toContain('Periksa sekarang')
    expect(html).not.toContain('Coba lagi')
    expect(html).not.toContain('Buat ulang')
  })

  it('ada yang gagal atau file tidak ada di server: Coba lagi tampil', () => {
    expect(tampil({ gagal: 2 })).toContain('Coba lagi')
    expect(tampil({ file_tidak_tersedia: 1 })).toContain('Coba lagi')
  })

  it('rem pengaman: jumlah hilang, penjelasan, dan Buat ulang', () => {
    const html = tampil({ perlu_tinjauan_sejak: '2026-12-13T12:04:00.000Z' }, { hasil: { ...sehat.pemeriksaan.hasil!, hilang: 340 } })
    expect(html).toContain('340 item arsip hilang dari Google Drive')
    expect(html).toContain('belum membuat ulang apa pun')
    expect(html).toContain('Buat ulang')
    expect(html).not.toContain('dan dibuat ulang')
  })

  it('akun robot: diam bila sehat, menjelaskan langkahnya bila folder belum dibagikan', () => {
    expect(tampil()).not.toContain('robot')
    const html = tampil({ robot: { email: 'robot@proyek.iam.gserviceaccount.com', masalah: 'BELUM_DIBAGIKAN' } })
    for (const teks of ['kantor@contoh.test', 'robot@proyek.iam.gserviceaccount.com', 'Bagikan', 'Editor', 'Salin email robot']) {
      expect(html).toContain(teks)
    }
    for (const masalah of ['BELUM_DIPASANG', 'TIDAK_TERBACA'] as const) {
      expect(tampil({ robot: { email: null, masalah } })).toContain('DMS_DRIVE_ROBOT_KEY_FILE')
    }
    expect(tampil({ robot: { email: 'r@x.test', masalah: 'KUNCI_DITOLAK' } })).toContain('jam komputer server')
  })

  it('sedang memeriksa, gagal, dan belum pernah diperiksa', () => {
    expect(tampil({}, { berjalan: true })).toContain('Sedang memeriksa arsip...')
    const gagal = tampil({}, { galat: 'SEMENTARA' })
    expect(gagal).toContain('Pemeriksaan terakhir gagal: Gangguan sementara saat menghubungi Google Drive.')
    expect(gagal).toContain('Dicoba lagi')
    expect(tampil({}, { terakhir_pada: null, hasil: null })).toContain('Belum pernah diperiksa.')
  })

  it('akun perlu dihubungkan ulang: tombolnya nonaktif', () => {
    expect(tampil({ gagal: 1 }, {}, false).match(/ disabled=""/g)).toHaveLength(2)
  })
})
