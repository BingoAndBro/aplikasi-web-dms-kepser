import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { IsiKartuArsipDrive } from '#/components/dashboard/KartuArsipDrive'
import type { ArsipPegawaiResponse } from '#/lib/google-drive/shared'

vi.mock('#/components/ui/AppToast', () => ({ useAppToast: () => ({ showToast: vi.fn() }) }))

const URL_ARSIP = 'https://drive.google.com/drive/folders/akar'
const tampil = (ubah: Partial<ArsipPegawaiResponse>) => renderToStaticMarkup(createElement(IsiKartuArsipDrive, {
  arsip: { keadaan: 'BELUM_DIISI', email: null, email_awal: null, url: null, bisa_dibuka: false, boleh_kosong: false, ...ubah },
  onBerubah: async () => undefined,
}))

describe('kartu Arsip Kantor di Google Drive', () => {
  it('BELUM_DIISI: ajakan mengisi email', () => {
    const html = tampil({})
    expect(html).toContain('href="/profile#email-arsip"')
    expect(html).toContain('Isi email')
    expect(html).not.toContain('drive.google.com')
  })

  it('BELUM_DIISI untuk Kasubag: bisa langsung dibuka dengan akun kantor', () => {
    const html = tampil({ url: URL_ARSIP })
    expect(html).toContain('Buka dengan akun kantor')
    expect(html).toContain('Isi email')
  })

  it('DIPROSES dan BELUM_TERSEDIA: tanpa tombol', () => {
    const diproses = tampil({ keadaan: 'DIPROSES', email: 'budi@contoh.test' })
    expect(diproses).toContain('Akses sedang disiapkan')
    const belum = tampil({ keadaan: 'BELUM_TERSEDIA' })
    expect(belum).toContain('Arsip belum tersedia, hubungi Admin.')
    for (const html of [diproses, belum]) expect(html).not.toMatch(/<a |<button/)
  })

  it('SIAP: tombol buka di tab baru, email yang dipakai, dan cek buka sampai dijawab', () => {
    const html = tampil({ keadaan: 'SIAP', email: 'budi@contoh.test', url: URL_ARSIP })
    expect(html).toContain(`href="${URL_ARSIP}"`)
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('budi@contoh.test')
    expect(html.indexOf('Bisa dibuka?')).toBeGreaterThan(html.indexOf('Buka Arsip Kantor'))
    expect(html).toContain('href="/profile#ganti-email-arsip"')
    expect(tampil({ keadaan: 'SIAP', email: 'budi@contoh.test', url: URL_ARSIP, bisa_dibuka: true })).not.toContain('Bisa dibuka?')
  })

  it('DITOLAK: diminta mengganti email', () => {
    const html = tampil({ keadaan: 'DITOLAK', email: 'budi@contoh.test' })
    expect(html).toContain('tidak bisa dipakai')
    expect(html).toContain('Ganti email')
  })

  it('dipasang di lima beranda peran; Profil menyembunyikan bagian emailnya dari ADMIN', () => {
    for (const halaman of ['pegawai', 'ppk/index', 'ppspm/index', 'kasubag/index', 'penanggung-jawab-kinerja/index']) {
      expect(readFileSync(`src/routes/${halaman}.tsx`, 'utf8'), halaman).toContain('<KartuArsipDrive />')
    }
    expect(readFileSync('src/routes/admin.index.tsx', 'utf8')).not.toContain('KartuArsipDrive')
    expect(readFileSync('src/routes/profile.tsx', 'utf8')).toMatch(/!user\.roles\.includes\('ADMIN'\) && \(\s*<EmailArsipSection/)
  })
})
