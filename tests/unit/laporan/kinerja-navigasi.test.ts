import { describe, expect, it } from 'vitest'

import { createMonitoringRealisasiHandlers, type MonitoringRealisasiSearch } from '#/components/kinerja/monitoringRealisasiNavigation'
import { NAV_CONFIG, menuTerlihat } from '#/config/navigation'
import { ROLE_NAMES, type RoleName } from '#/lib/constants/roles'
import { ROUTES } from '#/lib/constants/routes'

describe('menu Laporan Kinerja di menu Pegawai', () => {
  const menuPegawai = (pjKegiatan: boolean, roles: RoleName[]) => menuTerlihat('PEGAWAI', { pjKegiatan, roles })
  const grup = (pjKegiatan: boolean, roles: RoleName[], title: string) =>
    menuPegawai(pjKegiatan, roles).find(item => item.title === title)?.items.map(item => item.id)

  it('PJ Kegiatan mendapat grup lengkap, dengan Laporan Kinerja menggantikan Laporan Kegiatan', () => {
    const lengkap = ['penambahan_dokumen_tim', 'monitoring_dokumen_tim', 'laporan_kinerja', 'pembersihan_dokumen']
    expect(grup(true, ['PEGAWAI'], 'PJ Kegiatan')).toEqual(lengkap)
    expect(grup(true, ['PEGAWAI', 'KEPALA_SUB_BAGIAN_UMUM'], 'PJ Kegiatan')).toEqual(lengkap)
    expect(menuPegawai(true, ['PEGAWAI']).flatMap(item => item.items).find(item => item.id === 'laporan_kinerja'))
      .toMatchObject({ label: 'Laporan Kinerja', to: ROUTES.PEGAWAI.LAPORAN_KINERJA })
  })

  it('Kasubag yang bukan PJ Kegiatan hanya mendapat Laporan Kinerja, di grup "Laporan"', () => {
    expect(grup(false, ['PEGAWAI', 'KEPALA_SUB_BAGIAN_UMUM'], 'Laporan')).toEqual(['laporan_kinerja'])
    expect(grup(false, ['PEGAWAI', 'KEPALA_SUB_BAGIAN_UMUM'], 'PJ Kegiatan')).toBeUndefined()
  })

  it.each<[RoleName[]]>([[['PEGAWAI']], [['PEGAWAI', 'PPK']], [['PEGAWAI', 'PPSPM']]])('%j tanpa penugasan tidak melihat grupnya', (roles) => {
    expect(menuPegawai(false, roles).map(item => item.title)).toEqual(['GENERAL', 'MANAGEMENT', 'SYSTEM'])
  })

  it('menu peran lain tidak berubah', () => {
    for (const role of ROLE_NAMES.filter(nama => nama !== 'PEGAWAI')) {
      expect(menuTerlihat(role, { pjKegiatan: true, roles: [role] })).toEqual(NAV_CONFIG[role])
    }
  })
})

describe('saringan "Kegiatan yang saya pimpin" di URL', () => {
  function buka(search: MonitoringRealisasiSearch) {
    const tujuan: MonitoringRealisasiSearch[] = []
    return { tujuan, handlers: createMonitoringRealisasiHandlers(search, next => tujuan.push(next)) }
  }

  it('bertahan di setiap perpindahan tingkat dan pergantian periode', () => {
    const { tujuan, handlers } = buka({ kegiatan: 'saya', periode: 'SEMUA', fungsiId: 'f' })
    expect(handlers.kegiatanSaya).toBe(true)

    handlers.onSelectFungsi('f')
    handlers.onSelectFungsi(null)
    handlers.onSelectKegiatan('f', 'k')
    handlers.onSelectKegiatan('f', null)
    handlers.onSelectGroupBy('pegawai')
    handlers.onSelectPegawai('p')
    handlers.onSelectPeriode({ mode: 'TAHUNAN', tahun: 2026 })
    expect(tujuan).toHaveLength(7)
    expect(tujuan.map(search => search.kegiatan)).toEqual(Array(7).fill('saya'))
  })

  it('memasang dan melepasnya mempertahankan tingkat yang dibuka', () => {
    const { tujuan, handlers } = buka({ periode: 'SEMUA', fungsiId: 'f', kegiatanId: 'k' })
    expect(handlers.kegiatanSaya).toBe(false)
    handlers.onSelectKegiatanSaya(true)
    expect(tujuan[0]).toMatchObject({ kegiatan: 'saya', fungsiId: 'f', kegiatanId: 'k', periode: 'SEMUA' })

    const lepas = buka({ kegiatan: 'saya', periode: 'SEMUA' })
    lepas.handlers.onSelectKegiatanSaya(false)
    expect(lepas.tujuan[0]).not.toHaveProperty('kegiatan')
  })
})
