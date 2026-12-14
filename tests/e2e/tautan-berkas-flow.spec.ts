// Tautan satu berkas: dibagikan selagi terbuka, isinya bertambah bersama berkasnya, dan "Unduh Semua"
// muncul setelah berkas ditutup. Dijalankan lewat `npx tsx tests/e2e/jalankan-terisolasi.ts tautan-berkas`.
import { readFile } from 'node:fs/promises'
import { test, type Page } from '@playwright/test'

import { KATA_SANDI, OPSI_HALAMAN, expect, isiZip, kueri, masuk } from './bantuan'

const GOOGLE = process.env.E2E_GOOGLE_URL ?? ''
const LUAR = 'pemeriksa@luar.test'

test.skip(!KATA_SANDI || !GOOGLE, 'Jalankan lewat tests/e2e/jalankan-terisolasi.ts tautan-berkas')
test.use({ ...OPSI_HALAMAN, acceptDownloads: true })
test.describe.configure({ timeout: 300_000 })

type Item = { id: string; name: string; shortcutDetails?: { targetId: string } }
const shortcut = async (page: Page) =>
  (await (await page.request.get(`${GOOGLE}/drive/v3/files`)).json() as { files: Item[] }).files.filter(item => item.shortcutDetails)
const pelihat = async (page: Page, id: string) =>
  (await (await page.request.get(`${GOOGLE}/drive/v3/files/${id}/permissions`)).json() as { permissions: { emailAddress?: string }[] })
    .permissions.map(izin => izin.emailAddress)

async function klasifikasikan(page: Page, judul: string) {
  await page.goto('/kasubag/inbox')
  await page.getByRole('row', { name: new RegExp(judul) }).click()
  await page.locator('select').selectOption('2026')
  await page.getByText('Pilih Cara Pembayaran / Klasifikasi').click()
  await page.getByPlaceholder('Cari nama atau kode jenis pembayaran').fill('Dev')
  await page.getByRole('button', { name: /Dev Klasifikasi/ }).click()
  await page.getByRole('button', { name: 'Klasifikasikan Dokumen' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Klasifikasikan Dokumen' }).click()
  await expect.poll(async () => (await kueri(
    'select 1 from arsip.berkas_arsip_item i join dokumen.dokumen_transaksi d on d.id = i.dokumen_id where d.judul = $1', [judul],
  )).length).toBe(1)
}

test('berkas terbuka dibagikan, bertambah isinya, lalu ditutup', async ({ page, browser }) => {
  await masuk(page, 'e2e.kasubag')
  await klasifikasikan(page, 'E2E Translok Budi')
  const [berkas] = await kueri<{ id: string }>('select id from arsip.berkas_arsip', [])
  const dialog = page.getByRole('dialog')
  const tamu = await (await browser.newContext({ ignoreHTTPSErrors: true, acceptDownloads: true })).newPage()
  let link = ''

  await test.step('Kasubag membuat Link DMS dan Google Drive selagi berkas terbuka', async () => {
    await page.goto(`/kasubag/berkas/${berkas.id}`)
    await page.getByRole('button', { name: 'Bagikan Tautan' }).click()
    await expect(dialog.getByText(/Berkas ini masih terbuka/)).toBeVisible()
    await dialog.getByRole('radio', { name: /Tanpa login/ }).click()
    await dialog.getByRole('button', { name: 'Buat Tautan' }).click()
    await expect(dialog.getByText(/Sudah dibagikan sejak/)).toBeVisible()
    const [tautan] = await kueri<{ token: string }>("select token from app.laporan_tautan where akses = 'PUBLIK'", [])
    link = `${new URL(page.url()).origin}/tautan/${tautan.token}`

    await dialog.getByRole('radio', { name: /Google Drive/ }).click()
    await dialog.getByLabel('Email di luar pegawai').fill(LUAR)
    await dialog.getByRole('button', { name: 'Tambah', exact: true }).click()
    await page.getByRole('button', { name: 'Ya, beri akses' }).click()
    await dialog.getByRole('button', { name: 'Buat Tautan' }).click()
    await expect(dialog.getByText('Link per dokumen')).toBeVisible()
    await expect.poll(async () => (await shortcut(page)).length).toBe(1)
  })

  await test.step('pembuka tanpa akun melihat isinya, belum bisa mengunduh semua', async () => {
    await tamu.goto(link)
    await expect(tamu.getByText('E2E Translok Budi').first()).toBeVisible()
    await expect(tamu.getByText('Masih terbuka, 1 dokumen')).toBeVisible()
    await expect(tamu.getByRole('button', { name: /Unduh semua/i })).toHaveCount(0)
  })

  await test.step('dokumen baru muncul di link yang sama dan di Google Drive', async () => {
    await klasifikasikan(page, 'E2E Translok Sari')
    await tamu.reload()
    await expect(tamu.getByText('E2E Translok Sari').first()).toBeVisible()
    await expect(tamu.getByText('Masih terbuka, 2 dokumen')).toBeVisible()
    await expect.poll(async () => (await shortcut(page)).length).toBe(2)
    for (const item of await shortcut(page)) await expect.poll(() => pelihat(page, item.shortcutDetails!.targetId)).toContain(LUAR)
  })

  await test.step('berkas ditutup: Unduh semua muncul dan ZIP-nya memuat kedua dokumen', async () => {
    await page.goto(`/kasubag/berkas/${berkas.id}`)
    await page.getByRole('button', { name: /Tutup Berkas/ }).first().click()
    await page.getByLabel(/Nomor SPM/).fill('00123/E2E')
    await page.getByRole('combobox', { name: /Masa Simpan/ }).click()
    await page.getByRole('option').first().click()
    await page.getByRole('button', { name: /Simpan Metadata/ }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Tutup Berkas' }).click()
    await expect.poll(async () => (await kueri<{ s: string }>('select status_berkas s from arsip.berkas_arsip', []))[0].s).toBe('CLOSED')

    await tamu.reload()
    await expect(tamu.getByText('Ditutup, Nomor SPM 00123/E2E, 2 dokumen')).toBeVisible()
    await tamu.getByRole('button', { name: /Unduh semua/i }).click()
    const unduhan = tamu.waitForEvent('download')
    await tamu.getByRole('button', { name: 'Ekspor Sekarang' }).click()
    const isi = isiZip(await readFile(await (await unduhan).path()))
    expect(isi.filter(nama => /Translok.*\.pdf$/.test(nama))).toHaveLength(2)
  })
})
