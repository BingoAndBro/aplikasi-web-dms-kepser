import { describe, expect, it } from 'vitest'

import { NAV_CONFIG } from '#/config/navigation'
import { ROLE_DEFAULT_ROUTE, ROUTES } from '#/lib/constants/routes'
import { ROLE_DISPLAY, ROLE_NAMES, ROLES } from '#/lib/constants/roles'

describe('PENANGGUNG_JAWAB_KINERJA role foundation', () => {
  it('defines the canonical role and display label', () => {
    expect(ROLE_NAMES).toContain(ROLES.PENANGGUNG_JAWAB_KINERJA)
    expect(ROLE_DISPLAY[ROLES.PENANGGUNG_JAWAB_KINERJA]).toBe('Penanggung Jawab Kinerja')
  })

  it('keeps PPSPM internal value while displaying PPSPM', () => {
    expect(ROLES.PPSPM).toBe('PPSPM')
    expect(ROLE_DISPLAY[ROLES.PPSPM]).toBe('PPSPM')
  })

  it('uses the Penanggung Jawab Kinerja dashboard as the role default route', () => {
    expect(ROLE_DEFAULT_ROUTE[ROLES.PENANGGUNG_JAWAB_KINERJA]).toBe(
      ROUTES.PENANGGUNG_JAWAB_KINERJA.ROOT,
    )
  })

  it('exposes dashboard, Laporan Kinerja, and deferred system navigation for the role', () => {
    const groups = NAV_CONFIG[ROLES.PENANGGUNG_JAWAB_KINERJA]

    expect(groups).toHaveLength(3)
    expect(groups.find((group) => group.title === 'GENERAL')?.items).toContainEqual(
      expect.objectContaining({
        id: 'dashboard',
        label: 'Dashboard',
        to: ROUTES.PENANGGUNG_JAWAB_KINERJA.ROOT,
      }),
    )
    expect(groups.find((group) => group.title === 'KINERJA')?.items).toContainEqual(
      expect.objectContaining({
        id: 'laporan_kinerja',
        label: 'Laporan Kinerja',
        to: ROUTES.PENANGGUNG_JAWAB_KINERJA.LAPORAN_KINERJA,
      }),
    )
    expect(groups.find((group) => group.title === 'SYSTEM')?.items).toContainEqual(
      expect.objectContaining({
        id: 'profile',
        label: 'Profil',
        to: ROUTES.PROFILE,
      }),
    )
    const activityLogItem = groups
      .find((group) => group.title === 'SYSTEM')
      ?.items.find((item) => item.id === 'history')

    expect(activityLogItem).toEqual(expect.objectContaining({
      label: 'Log Aktivitas',
      to: ROUTES.PENANGGUNG_JAWAB_KINERJA.ACTIVITY_LOG,
    }))
  })

  // D-5: no menu item without a destination; Indonesian labels, unchanged paths.
  it('has no navigation item without a destination in any role', () => {
    for (const [role, groups] of Object.entries(NAV_CONFIG)) {
      for (const item of groups.flatMap((group) => group.items)) {
        expect(item.to, `${role} → ${item.id}`).toBeTruthy()
      }
    }
  })

  it('menampilkan Dokumen dari PJ Kegiatan hanya untuk PPK dan PPSPM', () => {
    const tujuan = Object.entries(NAV_CONFIG).flatMap(([role, groups]) => groups
      .flatMap((group) => group.items)
      .filter((item) => item.id === 'dokumen_ketua_tim')
      .map((item) => [role, item.label, item.to]))
    expect(tujuan).toEqual([
      [ROLES.PPK, 'Dokumen dari PJ Kegiatan', '/ppk/dokumen-ketua-tim'],
      [ROLES.PPSPM, 'Dokumen dari PJ Kegiatan', '/ppspm/dokumen-ketua-tim'],
    ])
  })

  it('shows Settings only for ADMIN, labelled Pengaturan Aplikasi', () => {
    for (const [role, groups] of Object.entries(NAV_CONFIG)) {
      const settings = groups.flatMap((group) => group.items).find((item) => item.id === 'settings')
      if (role === ROLES.ADMIN) {
        expect(settings).toEqual(expect.objectContaining({
          label: 'Pengaturan Aplikasi',
          to: ROUTES.ADMIN.SETTINGS,
        }))
      } else {
        expect(settings, role).toBeUndefined()
      }
    }
  })

  it('labels the history item Log Aktivitas for every role', () => {
    for (const [role, groups] of Object.entries(NAV_CONFIG)) {
      const history = groups.flatMap((group) => group.items).find((item) => item.id === 'history')
      expect(history?.label, role).toBe('Log Aktivitas')
    }
  })

  it('keeps ADMIN as a separate dedicated role', () => {
    expect(ROLES.ADMIN).toBe('ADMIN')
    expect(ROLES.ADMIN).not.toBe(ROLES.PENANGGUNG_JAWAB_KINERJA)
    expect(ROLE_DEFAULT_ROUTE[ROLES.ADMIN]).toBe(ROUTES.ADMIN.ROOT)
  })

  it('points Kepala Sub Bagian Umum active archive navigation to folder-first berkas page', () => {
    const pemberkasanGroup = NAV_CONFIG[ROLES.KEPALA_SUB_BAGIAN_UMUM].find((group) => group.title === 'PEMBERKASAN')

    expect(pemberkasanGroup?.items).toContainEqual(
      expect.objectContaining({
        id: 'arsip_aktif',
        label: 'Berkas Terbuka',
        to: ROUTES.KEPALA_SUB_BAGIAN_UMUM.BERKAS_AKTIF,
      }),
    )
    expect(pemberkasanGroup?.items).not.toContainEqual(
      expect.objectContaining({
        id: 'arsip_aktif',
        to: '/kasubag/aktif',
      }),
    )
    expect(ROUTES.KEPALA_SUB_BAGIAN_UMUM.BERKAS_AKTIF).toBe('/kasubag/berkas')
    expect(ROUTES.KEPALA_SUB_BAGIAN_UMUM).not.toHaveProperty('AKTIF')
  })

  it('applies RP-01 de-arsip labels and route add/remove/rename to KSBU navigation', () => {
    const pemberkasanGroup = NAV_CONFIG[ROLES.KEPALA_SUB_BAGIAN_UMUM].find((group) => group.title === 'PEMBERKASAN')
    const items = pemberkasanGroup?.items ?? []

    expect(items).toContainEqual(
      expect.objectContaining({ id: 'berkas_tertutup', label: 'Berkas Tertutup', to: '/kasubag/berkas/tertutup' }),
    )
    expect(items).toContainEqual(
      expect.objectContaining({ id: 'pembersihan', label: 'Pembersihan Berkas', to: '/kasubag/pembersihan' }),
    )

    // Removed / renamed surfaces must be gone.
    expect(items.some((item) => item.to === '/kasubag/inaktif')).toBe(false)
    expect(items.some((item) => item.to === '/kasubag/usul-musnah')).toBe(false)
    expect(items.some((item) => item.id === 'arsip_inaktif')).toBe(false)
    expect(ROUTES.KEPALA_SUB_BAGIAN_UMUM).not.toHaveProperty('INAKTIF')
    expect(ROUTES.KEPALA_SUB_BAGIAN_UMUM).not.toHaveProperty('USUL_MUSNAH')
    expect(ROUTES.KEPALA_SUB_BAGIAN_UMUM.BERKAS_TERTUTUP).toBe('/kasubag/berkas/tertutup')
    expect(ROUTES.KEPALA_SUB_BAGIAN_UMUM.PEMBERSIHAN).toBe('/kasubag/pembersihan')

    // Order per PB-6.
    expect(items.map((item) => item.id)).toEqual([
      'pemberkasan',
      'penambahan_arsip',
      'arsip_aktif',
      'berkas_tertutup',
      'pembersihan',
      'klasifikasi',
    ])
  })

  it('does not expose the legacy global archive search route in role navigation', () => {
    const allItems = Object.values(NAV_CONFIG).flatMap((groups) => groups.flatMap((group) => group.items))

    expect(allItems).not.toContainEqual(
      expect.objectContaining({
        label: 'Cari Arsip',
      }),
    )
    expect(allItems).not.toContainEqual(
      expect.objectContaining({
        label: 'Pencarian Arsip',
      }),
    )
    expect(allItems).not.toContainEqual(
      expect.objectContaining({
        to: '/kasubag/search',
      }),
    )
    expect(ROUTES.KEPALA_SUB_BAGIAN_UMUM).not.toHaveProperty('SEARCH')
  })

  it('does not expose the removed Laporan Klasifikasi archive report surface in role navigation', () => {
    const allItems = Object.values(NAV_CONFIG).flatMap((groups) => groups.flatMap((group) => group.items))

    expect(allItems).not.toContainEqual(
      expect.objectContaining({
        id: 'laporan_klasifikasi',
      }),
    )
    expect(allItems).not.toContainEqual(
      expect.objectContaining({
        label: 'Laporan Klasifikasi Arsip',
      }),
    )
    expect(allItems).not.toContainEqual(
      expect.objectContaining({
        to: '/kasubag/laporan-klasifikasi',
      }),
    )
    expect(ROUTES.KEPALA_SUB_BAGIAN_UMUM).not.toHaveProperty('LAPORAN_KLASIFIKASI')
  })
})
