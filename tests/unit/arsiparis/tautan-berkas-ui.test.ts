import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('#/hooks/useConfirm', () => ({ useConfirm: () => vi.fn() }))
vi.mock('#/components/ui/AppToast', () => ({ useAppToast: () => ({ showToast: vi.fn() }) }))

import { TautanBerkas } from '#/components/arsip/TautanBerkas'
import { KeadaanBerkas, bisaUnduhBerkas } from '#/components/laporan/IsiTautanBerkas'
import { PilihanAkses } from '#/components/laporan/PilihanAkses'
import type { TautanDetailBerkas } from '#/lib/laporan/tautan-shared'
import { buildBerkasHistoryItems } from '#/routes/kasubag/berkas/$id'

describe('pilihan jenis akses', () => {
  const render = (akses: 'LOGIN' | 'PUBLIK' | 'DRIVE', lain: Partial<ComponentProps<typeof PilihanAkses>> = {}, driveTersedia = false) =>
    renderToStaticMarkup(createElement(PilihanAkses, {
      pilihan: {
        akses, setAkses: vi.fn(), driveTersedia, driveHint: driveTersedia ? undefined : 'Belum ada akun Drive', siap: true,
        setEmailPembuatSiap: vi.fn(), emailLuar: [], setEmailLuar: vi.fn(), draf: '', setDraf: vi.fn(), galatDraf: null, tanggapiGalat: vi.fn(),
      },
      disabled: false,
      onUbah: vi.fn(),
      ...lain,
    }))

  it('Tanpa login diperingatkan sebelum dibuat, tidak lagi setelah tautannya ada', () => {
    expect(render('LOGIN')).not.toContain('tanpa login dan tanpa jejak')
    expect(render('PUBLIK')).toContain('tanpa login dan tanpa jejak')
    const aktif = render('PUBLIK', { sudahAktif: ['PUBLIK'] })
    expect(aktif).not.toContain('tanpa login dan tanpa jejak')
    expect(aktif).toContain('Sudah dibagikan')
  })

  it('Google Drive nonaktif beserta alasannya, kecuali sudah punya tautan yang perlu dikelola', () => {
    expect(render('LOGIN')).toMatch(/disabled=""[^>]*>.*Google Drive.*Belum ada akun Drive/)
    expect(render('LOGIN', { sudahAktif: ['DRIVE'] })).not.toContain('disabled=""')
    expect(render('DRIVE', {}, true)).toContain('Semua pegawai yang punya akses arsip bisa melihat judul')
    expect(render('DRIVE', { sudahAktif: ['DRIVE'] }, true)).not.toContain('Semua pegawai yang punya akses arsip bisa melihat judul')
  })
})

describe('tombol di rincian berkas', () => {
  const render = (dimusnahkan: boolean) => renderToStaticMarkup(createElement(TautanBerkas, {
    berkasId: 'x', terbuka: false, dimusnahkan, onBerubah: vi.fn(),
  }))

  it('berkas yang dimusnahkan tidak bisa dibagikan, dan alasannya tertulis; riwayatnya tetap bisa dibuka', () => {
    expect(render(false)).not.toContain('disabled=""')
    expect(render(true)).toContain('sudah dimusnahkan, jadi tidak bisa dibagikan lagi')
    expect(render(true).match(/ disabled=""/g)).toHaveLength(1)
  })
})

describe('halaman Link DMS', () => {
  const berkas = (nilai: Partial<TautanDetailBerkas>): TautanDetailBerkas => ({
    cara_pembayaran: 'LS', tahun_anggaran: 2026, status_berkas: 'OPEN', nomor_spm: null, dimusnahkan: false,
    jumlah_dokumen: 42, jumlah_cocok: 42, halaman: 1, jumlah_halaman: 1, ...nilai,
  })
  const render = (nilai: Partial<TautanDetailBerkas>) => renderToStaticMarkup(createElement(KeadaanBerkas, { berkas: berkas(nilai) }))

  it('menyebut keadaan berkas, dan Unduh semua hanya untuk berkas yang ditutup', () => {
    expect(render({})).toContain('Masih terbuka, 42 dokumen')
    expect(bisaUnduhBerkas(berkas({}))).toBe(false)

    const ditutup = { status_berkas: 'CLOSED' as const, nomor_spm: '00123' }
    expect(render(ditutup)).toContain('Ditutup, Nomor SPM 00123')
    expect(bisaUnduhBerkas(berkas(ditutup))).toBe(true)

    const dimusnahkan = { ...ditutup, dimusnahkan: true }
    expect(render(dimusnahkan)).toContain('File berkas ini sudah dimusnahkan')
    expect(bisaUnduhBerkas(berkas(dimusnahkan))).toBe(false)
  })
})

it('riwayat berkas menampilkan tautan yang dicabut setelah pemusnahan, dan tidak ada yang lain', () => {
  const event = (event_type: string, created_at: string) => ({
    activity_key: `${event_type}-${created_at}`, event_type, created_at, message: null, source_type: null, actor_display_name: 'Rina',
  })
  const items = buildBerkasHistoryItems({
    items: [],
    activity_events: [
      event('TAUTAN_BERKAS_DIBUAT', '2026-12-01T01:00:00.000Z'),
      event('BERKAS_DIMUSNAHKAN', '2026-12-02T01:00:00.000Z'),
      event('METADATA_ARSIP_AKTIF_DIPERBARUI', '2026-12-03T01:00:00.000Z'),
      event('TAUTAN_BERKAS_DICABUT', '2026-12-04T01:00:00.000Z'),
    ],
  } as unknown as Parameters<typeof buildBerkasHistoryItems>[0])
  expect(items.map(item => item.label)).toEqual(['Tautan berkas dibagikan', 'File berkas dibersihkan', 'Tautan berkas dicabut'])
})
