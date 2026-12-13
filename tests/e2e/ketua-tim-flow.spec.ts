// Dijalankan lewat `npx tsx tests/e2e/jalankan-terisolasi.ts`, yang menyiapkan basis data
// sekali pakai. Tanpa itu tes ini dilewati, supaya tidak menulis ke basis data pengembangan.
import { readdirSync } from 'node:fs'

import { expect as baseExpect, test, type Page } from '@playwright/test'
import { Client } from 'pg'

const KATA_SANDI = process.env.E2E_KATA_SANDI ?? ''
const JUDUL = 'E2E Honor Petugas'

// Server dev menyusun tiap halaman saat pertama dibuka, jadi lebih lambat dari batas bawaan 5 detik.
const expect = baseExpect.configure({ timeout: 30_000 })

test.skip(!KATA_SANDI, 'Jalankan lewat tests/e2e/jalankan-terisolasi.ts')
test.use({
  ignoreHTTPSErrors: true,
  viewport: { width: 1440, height: 1000 },
  actionTimeout: 30_000,
  navigationTimeout: 60_000,
  channel: process.env.E2E_CHANNEL || undefined,
})
test.describe.configure({ mode: 'serial', timeout: 240_000 })

async function kueri<T>(sql: string, nilai: unknown[]): Promise<T[]> {
  const client = new Client({ connectionString: process.env.E2E_DATABASE_URL })
  await client.connect()
  try {
    return (await client.query(sql, nilai)).rows as T[]
  } finally {
    await client.end()
  }
}

async function dokumenDiDatabase(judul: string) {
  const [row] = await kueri<{ id: string; status: string; jalur: string; nominal: string }>(
    'select id, status, jalur, nominal_realisasi as nominal from dokumen.dokumen_transaksi where judul = $1',
    [judul],
  )
  return row
}

async function aksiDokumen(id: string) {
  const rows = await kueri<{ aksi: string }>(
    'select aksi from dokumen.log_aktivitas where dokumen_id = $1 order by timestamp',
    [id],
  )
  return rows.map(row => row.aksi)
}

async function masuk(page: Page, username: string) {
  await page.context().clearCookies()
  await page.goto('/login')
  await page.evaluate(() => localStorage.clear())
  await page.goto('/login')
  // Tombol lihat kata sandi baru muncul setelah React aktif; sebelum itu isian bisa hilang.
  await expect(async () => {
    await page.getByPlaceholder('Masukkan password').fill('')
    await page.getByPlaceholder('Masukkan password').fill(KATA_SANDI)
    await expect(page.getByRole('button', { name: 'Lihat password' })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 60_000 })
  await page.getByPlaceholder('Masukkan username/NIP').fill(username)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await page.waitForURL(url => url.pathname !== '/login')
}

/** Total nominal yang dihitung Nominal Realisasi, dibaca lewat API dengan sesi PPK. */
async function totalRealisasi(page: Page) {
  const response = await page.request.get('/api/laporan/kinerja')
  expect(response.status()).toBe(200)
  const { dokumen } = await response.json() as { dokumen: { judul: string; jalur: string; nominal_realisasi: number }[] }
  return dokumen.filter(row => row.judul === JUDUL)
}

test('PJ Kegiatan menambah, PPK mengembalikan, dikirim ulang, lalu Kasubag mengklasifikasikan', async ({ page }) => {
  const dialog = page.getByRole('alertdialog')

  await test.step('PJ Kegiatan menambahkan dokumen: langsung Selesai', async () => {
    await masuk(page, 'e2e.ketua')
    await page.goto('/pegawai/penambahan-dokumen')
    await page.getByRole('button', { name: /Dev Fungsi/ }).click()
    await page.getByText('-- Pilih Komponen --').click()
    await page.getByRole('option', { name: 'Dev Komponen' }).click()
    await page.getByLabel(/Nama Dokumen/).fill(JUDUL)
    await page.getByLabel(/Nominal Realisasi/).fill('8000000')
    await page.getByLabel(/Keterangan/).fill('Dibayar langsung di lapangan.')
    await page.getByRole('button', { name: 'Lanjut ke Lampiran' }).click()
    await page.getByRole('button', { name: 'Tambah Dokumen Pendukung' }).click()
    await page.getByPlaceholder(/Nama dokumen/).fill('Kuitansi')
    await page.getByRole('button', { name: 'Simpan', exact: true }).click()
    await page.locator('input[type=file]').last().setInputFiles({
      name: 'kuitansi.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
    })
    await expect(page.getByText('1/1 diunggah')).toBeVisible()
    await page.getByRole('button', { name: 'Lanjut ke Tinjauan' }).click()
    await page.getByRole('button', { name: 'Simpan Dokumen' }).click()
    await dialog.getByRole('button', { name: 'Simpan Dokumen' }).click()
    await expect(page.getByText('Dokumen Ditambahkan')).toBeVisible()

    expect(await dokumenDiDatabase(JUDUL)).toMatchObject({ status: 'COMPLETED', jalur: 'KETUA_TIM', nominal: '8000000.00' })
    // File masuk ke penyimpanan sementara, bukan folder storage yang asli.
    expect(readdirSync(process.env.E2E_STORAGE_ROOT!, { recursive: true }).some(nama => String(nama).endsWith('.pdf'))).toBe(true)

    await page.goto('/pegawai/laporan/kegiatan')
    await page.getByRole('row', { name: /Dev Kegiatan/ }).click()
    await expect(page.locator('table').getByText('Ditambahkan PJ Kegiatan')).toBeVisible()
    await expect(page.getByText(/termasuk Rp8\.000\.000 ditambahkan PJ Kegiatan/)).toBeVisible()

    await page.goto('/pegawai/laporan/saya')
    await expect(page.locator('table').getByText('Ditambahkan PJ Kegiatan')).toBeVisible()
  })

  const { id } = await dokumenDiDatabase(JUDUL)

  await test.step('PPK melihatnya di Nominal Realisasi, lalu mengembalikan', async () => {
    await masuk(page, 'e2e.ppk')
    expect(await totalRealisasi(page)).toMatchObject([{ jalur: 'KETUA_TIM', nominal_realisasi: 8_000_000 }])
    await page.goto('/ppk/monitoring-realisasi')
    await expect(page.getByText('termasuk Rp8.000.000 ditambahkan PJ Kegiatan')).toBeVisible()

    await page.goto(`/ppk/dokumen/${id}`)
    // Nama file unduhan memakai nama dokumen, bukan komponennya.
    await page.getByRole('button', { name: 'Lampiran', exact: true }).click()
    const unduhan = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Unduh Kuitansi' }).click()
    expect((await unduhan).suggestedFilename()).toMatch(/^Kuitansi_E2E[_ ]Honor[_ ]Petugas_Dev[_ ]Kegiatan_/)

    await page.getByRole('button', { name: 'Kembalikan Dokumen' }).click()
    // Alasan cepat bisa dipilih lebih dari satu, lalu dilengkapi.
    await dialog.getByRole('button', { name: 'Lampiran tidak lengkap' }).click()
    await page.keyboard.type('SPJ belum ada.')
    await dialog.getByRole('button', { name: 'Nominal tidak sesuai' }).click()
    await expect(dialog.getByRole('textbox')).toHaveValue('Lampiran tidak lengkap: SPJ belum ada.\nNominal tidak sesuai: ')
    await dialog.getByRole('textbox').fill('Nominal tidak sesuai kuitansi.')
    await dialog.getByRole('button', { name: 'Kembalikan Dokumen' }).click()
    await expect(page.getByText('Dokumen dikembalikan').first()).toBeVisible()

    expect((await dokumenDiDatabase(JUDUL)).status).toBe('NEED_REVISION')
    expect(await totalRealisasi(page)).toHaveLength(0)
  })

  await test.step('PJ Kegiatan memperbaiki dan mengirim ulang: langsung Selesai lagi', async () => {
    await masuk(page, 'e2e.ketua')
    await page.goto('/pegawai/revisi')
    await page.getByRole('row', { name: new RegExp(JUDUL) }).click()
    await expect(page.getByText('"Nominal tidak sesuai kuitansi."')).toBeVisible()
    await page.getByRole('button', { name: 'Metadata & Lampiran' }).click()
    // Isian kosong tidak bisa dikirim: pesannya tampil di tab yang harus dilengkapi.
    await page.getByLabel(/Nominal Realisasi/).fill('')
    await page.getByRole('button', { name: 'Metadata & Ringkasan Revisi' }).click()
    await page.getByRole('button', { name: 'Kirim Ulang', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Lengkapi semua isian' })).toBeVisible()
    await page.getByLabel(/Nominal Realisasi/).fill('7500000')
    await page.getByRole('button', { name: 'Kirim Ulang', exact: true }).click()
    await dialog.getByRole('button', { name: 'Kirim Ulang' }).click()
    await page.waitForURL(url => url.pathname === `/pegawai/dokumen/${id}`)

    expect(await dokumenDiDatabase(JUDUL)).toMatchObject({ id, status: 'COMPLETED', nominal: '7500000.00' })
  })

  await test.step('Kasubag mengklasifikasikan; sesudahnya tidak bisa dikembalikan', async () => {
    await masuk(page, 'e2e.kasubag')
    await page.goto('/kasubag/inbox')
    await page.getByRole('row', { name: new RegExp(JUDUL) }).click()
    await page.locator('select').selectOption('2026')
    await page.getByText('Pilih Cara Pembayaran / Klasifikasi').click()
    await page.getByPlaceholder('Cari nama atau kode jenis pembayaran').fill('Dev')
    await page.getByRole('button', { name: /Dev Klasifikasi/ }).click()
    await page.getByRole('button', { name: 'Klasifikasikan Dokumen' }).click()
    await dialog.getByRole('button', { name: 'Klasifikasikan Dokumen' }).click()
    await expect.poll(async () => (await kueri('select 1 from arsip.berkas_arsip_item where dokumen_id = $1', [id])).length).toBe(1)

    await masuk(page, 'e2e.ppk')
    await page.goto(`/ppk/dokumen/${id}`)
    await expect(page.getByText(/jadi tidak bisa dikembalikan/)).toBeVisible()
    const ditolak = await page.request.post(`/api/ppk/dokumen/${id}/kembalikan-ketua-tim`, {
      data: { catatan: 'Nominal tidak sesuai kuitansi.' },
      headers: { origin: new URL(page.url()).origin },
    })
    expect(ditolak.status()).toBe(409)
  })

  expect(await aksiDokumen(id)).toEqual(expect.arrayContaining([
    'TAMBAH_KETUA_TIM', 'PPK_KEMBALIKAN_KETUA_TIM', 'RESUBMIT_KETUA_TIM',
  ]))
})

test('Pegawai membatalkan dokumen yang ditolak PPK', async ({ page }) => {
  const judul = 'E2E Salah Ajuan'
  const dialog = page.getByRole('alertdialog')
  const { id } = await dokumenDiDatabase(judul)

  await masuk(page, 'e2e.ppk')
  await page.goto(`/ppk/dokumen/${id}`)
  await page.getByRole('button', { name: 'Tolak', exact: true }).click()
  await dialog.getByRole('button', { name: 'Kegiatan atau komponen salah' }).click()
  await page.keyboard.type('seharusnya kegiatan lain.')
  await expect(dialog.getByRole('textbox')).toHaveValue('Kegiatan atau komponen salah: seharusnya kegiatan lain.')
  await dialog.getByRole('button', { name: 'Tolak Dokumen' }).click()
  await expect.poll(async () => (await dokumenDiDatabase(judul)).status).toBe('NEED_REVISION')

  await masuk(page, 'e2e.pegawai')
  await page.goto('/pegawai/revisi')
  await page.getByRole('row', { name: new RegExp(judul) }).click()
  await page.getByRole('button', { name: 'Batalkan Dokumen' }).click()
  await dialog.getByRole('textbox').fill('Salah memilih kegiatan, diajukan ulang.')
  await dialog.getByRole('button', { name: 'Batalkan Dokumen' }).click()
  await expect.poll(async () => (await dokumenDiDatabase(judul)).status).toBe('DIBATALKAN')

  // Hanya pembuatnya yang masih bisa membaca dokumen yang dibatalkan.
  expect((await page.request.get(`/api/dokumen/${id}`)).status()).toBe(200)
  await masuk(page, 'e2e.ppk')
  expect((await page.request.get(`/api/dokumen/${id}`)).status()).toBe(403)
})
