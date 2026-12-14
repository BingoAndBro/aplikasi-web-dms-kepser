// Arsip kantor di Google Drive, dari email pegawai sampai tautan dicabut ADMIN. Dijalankan lewat
// `npx tsx tests/e2e/jalankan-terisolasi.ts arsip-drive`; Google-nya tiruan (`google-tiruan.ts`).
import { test, type Page } from '@playwright/test'

import { KATA_SANDI, OPSI_HALAMAN, expect, kueri, masuk } from './bantuan'

const GOOGLE = process.env.E2E_GOOGLE_URL ?? ''
const EMAIL = 'e2e.pegawai@gmail.com'
const LUAR = 'mitra@luar.test'
const JUDUL = 'E2E Bukti Dukung TW 4'

test.skip(!KATA_SANDI || !GOOGLE, 'Jalankan lewat tests/e2e/jalankan-terisolasi.ts arsip-drive')
test.use(OPSI_HALAMAN)
test.describe.configure({ mode: 'serial', timeout: 240_000 })

type Item = { id: string; name: string; parents: string[]; shortcutDetails?: { targetId: string } }
const isiDrive = async (page: Page) =>
  (await (await page.request.get(`${GOOGLE}/drive/v3/files`)).json() as { files: Item[] }).files
const pelihat = async (page: Page, id: string) =>
  (await (await page.request.get(`${GOOGLE}/drive/v3/files/${id}/permissions`)).json() as { permissions: { role: string; emailAddress?: string }[] })
    .permissions.filter(izin => izin.role === 'reader').map(izin => izin.emailAddress).sort()
const folderDokumen = async (page: Page) =>
  (await isiDrive(page)).filter(item => /^2026-12-01 E2E Translok/.test(item.name) && !item.shortcutDetails)

test('pegawai mengisi email di Profil lalu membuka arsip dari Beranda', async ({ page }) => {
  await masuk(page, 'e2e.pegawai')
  const kartu = page.getByRole('region', { name: 'Arsip Kantor di Google Drive' })
  await kartu.getByRole('link', { name: 'Isi email' }).or(kartu.getByRole('button', { name: 'Isi email' })).click()
  await page.waitForURL(url => url.pathname === '/profile')
  await page.getByLabel('Email Google').fill(EMAIL)
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await page.getByRole('button', { name: 'Ya, simpan' }).click()

  const akar = (await isiDrive(page)).find(item => item.name === 'DMS Kepser')!
  await expect.poll(() => pelihat(page, akar.id)).toEqual([EMAIL])
  await page.goto('/pegawai')
  await expect(kartu.getByRole('link', { name: 'Buka Arsip Kantor' }).or(kartu.getByRole('button', { name: 'Buka Arsip Kantor' })))
    .toHaveAttribute('href', `https://drive.google.com/drive/folders/${akar.id}`)
  // Dokumen yang sudah selesai sebelum akun dihubungkan ikut tersalin.
  await expect.poll(async () => (await folderDokumen(page)).length).toBe(2)
})

test('pegawai membagikan tautan Google Drive kepada email di luar pegawai', async ({ page }) => {
  await masuk(page, 'e2e.pegawai')
  await page.goto('/pegawai/laporan/saya')
  await page.getByRole('button', { name: 'Bagikan Tautan' }).click()
  await page.getByLabel('Judul').fill(JUDUL)
  await page.getByRole('radio', { name: /Google Drive/ }).click()
  await page.getByLabel('Email di luar pegawai').fill(LUAR)
  await page.getByRole('button', { name: 'Tambah', exact: true }).click()
  await page.getByRole('button', { name: 'Ya, beri akses' }).click()
  await page.getByRole('button', { name: 'Buat Tautan' }).click()
  await expect(page.getByText('Link per dokumen')).toBeVisible()
  await expect(page.getByText('Segera buka link ini')).toBeVisible()

  const isi = await isiDrive(page)
  const dokumen = await folderDokumen(page)
  expect(isi.flatMap(item => item.shortcutDetails?.targetId ?? []).sort()).toEqual(dokumen.map(item => item.id).sort())
  for (const { id } of dokumen) await expect.poll(() => pelihat(page, id)).toContain(LUAR)
  // Email luar hanya bisa membuka dokumen di tautannya, bukan seluruh arsip.
  expect(await pelihat(page, isi.find(item => item.name === 'DMS Kepser')!.id)).toEqual([EMAIL])
})

test('ADMIN melihat tautannya tanpa isi dokumen, lalu mencabutnya', async ({ page }) => {
  await masuk(page, 'e2e.admin')
  await page.getByRole('link', { name: 'Tautan Dibagikan' }).or(page.getByRole('button', { name: 'Tautan Dibagikan' })).first().click()
  await page.waitForURL(url => url.pathname === '/admin/tautan')
  const baris = page.getByRole('row', { name: new RegExp(JUDUL) })
  await expect(baris).toContainText(LUAR)
  await expect(page.getByRole('main').last()).not.toContainText('Translok')

  await baris.getByRole('button', { name: /Cabut/ }).click()
  await page.getByRole('button', { name: 'Cabut Tautan' }).click()
  await expect(baris).toHaveCount(0)

  await expect.poll(async () => (await isiDrive(page)).filter(item => item.shortcutDetails || item.name.startsWith(JUDUL))).toEqual([])
  const dokumen = await folderDokumen(page)
  expect(dokumen).toHaveLength(2)
  for (const { id } of dokumen) await expect.poll(() => pelihat(page, id)).not.toContain(LUAR)
  const audit = await kueri<{ aksi: string }>("select aksi from audit.audit_log where aksi = 'TAUTAN_DICABUT_ADMIN'", [])
  expect(audit).toHaveLength(1)
})
