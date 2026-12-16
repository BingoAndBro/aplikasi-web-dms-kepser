/** Gambar untuk Buku Panduan Admin. Argumen = awalan nama adegan, kosong = semua. */
import type { Page } from '@playwright/test'

import type { GoogleDriveAdminResponse } from '../../../src/lib/google-drive/shared'
import { adegan, buka, dialog, foto, kotakPilihan, masuk, pilih, selesaiPotret, tombol, tutup } from './potret'

const p = await masuk('admin.dms')
const baris = (isi: string) => p.locator('tbody tr').filter({ hasText: isi }).first()
const klikAksi = async (isi: string, ke: number) => { await baris(isi).getByRole('button').nth(ke).click(); await p.waitForTimeout(700) }
const tutupDialog = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(500) }

await adegan('dashboard', async () => { await buka(p, '/admin', 950); await foto(p, 'admin/dashboard') })
await adegan('user', async () => {
  await buka(p, '/admin/master-data/user', 900, 1560)
  const aksi = baris('Sari Lestari').getByRole('button')
  await foto(p, 'admin/user', { potong: 'isi', sorot: [{ di: tombol(p, 'Tambah User'), no: 1 }, { di: p.getByPlaceholder(/Cari nama, username/).locator('xpath=ancestor::*[contains(@class,"rounded")][1]'), no: 2 },
    { di: aksi.nth(0), no: 3, sudut: 'atas' }, { di: aksi.nth(1), no: 4, sudut: 'bawah' }, { di: aksi.nth(2), no: 5, sudut: 'atas' }] })
  await p.setViewportSize({ width: 1280, height: 1200 })
  await tombol(p, 'Tambah User').click(); await p.waitForTimeout(700)
  const d = dialog(p)
  await d.locator('input').nth(0).fill('putri.amalia')
  await d.locator('input').nth(1).fill('Putri Amalia')
  await d.locator('input').nth(2).fill('199805062022032010')
  await d.locator('input[type=password]').nth(0).fill('Awal-2026')
  await d.locator('input[type=password]').nth(1).fill('Awal-2026')
  await foto(p, 'admin/user-tambah', { potong: d, sorot: [{ di: d.locator('input').nth(0), no: 1 }, { di: d.locator('input').nth(1), no: 2 }, { di: d.locator('input[type=password]').nth(0), no: 3 }, { di: d.getByText('Kepala Sub Bagian Umum').locator('xpath=ancestor::*[contains(@class,"grid")][1]'), no: 4 }, { di: tombol(d, 'Simpan'), no: 5 }] })
  await buka(p, '/admin/master-data/user', 1250)
  await klikAksi('Sari Lestari', 0)
  await foto(p, 'admin/user-ubah', { potong: dialog(p) })
  console.log((await dialog(p).innerText()).replace(/\n+/g, ' | '))
  await buka(p, '/admin/master-data/user', 900)
  await klikAksi('Sari Lestari', 1); await foto(p, 'admin/user-reset', { potong: dialog(p) })
  console.log((await dialog(p).innerText()).replace(/\n+/g, ' | '))
  await buka(p, '/admin/master-data/user', 900)
  await klikAksi('Sari Lestari', 2); await foto(p, 'admin/user-nonaktif', { potong: dialog(p) })
  console.log((await dialog(p).innerText()).replace(/\n+/g, ' | '))
})
await adegan('master', async () => {
  for (const [path, nama, tombolTambah] of [['fungsi', 'Tambah Fungsi', 1], ['kegiatan', 'Tambah Kegiatan', 0], ['komponen', 'Tambah Komponen', 0], ['jenis', 'Tambah Jenis', 0], ['kategori', 'Tambah Kategori', 0], ['detail', 'Tambah Detail', 0]] as const) {
    await buka(p, `/admin/master-data/${path}`, 800)
    await foto(p, `admin/${path}`, { potong: 'isi' })
    await tombol(p, nama).click(); await p.waitForTimeout(700)
    await foto(p, `admin/${path}-tambah`, { potong: dialog(p) })
    await tutupDialog()
    if (tombolTambah) {
      await klikAksi('Sosial', 1)
      await foto(p, 'admin/hapus-dipakai', { potong: dialog(p) })
      console.log((await dialog(p).innerText()).replace(/\n+/g, ' | '))
    }
  }
})
await adegan('kelengkapan', async () => {
  await buka(p, '/admin/master-data/kelengkapan', 1250)
  for (const [a, b] of [['fungsi', /^Sosial/], ['kegiatan', /^SAKERNAS/], ['komponen', /^Pengumpulan Data/], ['jenis', /^Perjalanan Dinas/], ['kategori', /^Translok/], ['detail', /< 8 Jam/]] as const) {
    await p.getByRole('button', { name: new RegExp(`^Pilih ${a}`, 'i') }).first().click()
    await p.waitForTimeout(300)
    await p.getByRole('button', { name: b }).filter({ visible: true }).last().click(); await p.waitForTimeout(600)
  }
  await p.waitForTimeout(1000)
  await foto(p, 'admin/kelengkapan', { potong: 'isi' })
  const t = p.getByRole('button', { name: /Tambah/ }).filter({ visible: true })
  console.log(JSON.stringify(await t.allInnerTexts()))
  await t.first().click(); await p.waitForTimeout(700)
  await foto(p, 'admin/kelengkapan-tambah', { potong: dialog(p) })
  console.log((await dialog(p).innerText()).replace(/\n+/g, ' | '))
})
await adegan('tautan', async () => {
  await buka(p, '/admin/tautan', 800, 1480)
  await foto(p, 'admin/tautan', { potong: 'isi' })
  await p.getByRole('button', { name: /^Cabut tautan/ }).first().click(); await p.waitForTimeout(700)
  await foto(p, 'admin/tautan-cabut', { potong: dialog(p) })
  console.log((await dialog(p).innerText()).replace(/\n+/g, ' | '))
})
await adegan('pengaturan', async () => {
  await buka(p, '/admin/settings', 1350)
  await p.locator('main input').nth(1).fill('Sensus Ekonomi 2026')
  await foto(p, 'admin/pengaturan-tampilan', { potong: 'isi', tinggiMaks: 760, sorot: [{ di: tombol(p, 'Simpan Identitas'), no: 1 }, { di: p.getByText('Sensus Ekonomi (SE)').locator('xpath=ancestor::*[contains(@class,"grid")][1]'), no: 2 }] })
  await p.getByText('Sensus Penduduk (SP)').click(); await p.waitForTimeout(800)
  if (await dialog(p).count()) { await foto(p, 'admin/pengaturan-tema', { potong: dialog(p) }); console.log((await dialog(p).innerText()).replace(/\n+/g, ' | ')) }
})

/** Menampilkan keadaan yang jarang terjadi dengan mengubah jawaban server di peramban saja. */
async function denganKeadaan(page: Page, ubah: (d: GoogleDriveAdminResponse) => void, jalankan: () => Promise<void>) {
  const pola = '**/api/admin/google-drive'
  await page.route(pola, async (route) => {
    const res = await route.fetch()
    const data = await res.json() as GoogleDriveAdminResponse
    ubah(data)
    await route.fulfill({ response: res, json: data })
  })
  try { await buka(page, '/admin/settings', 1700); await jalankan() } finally { await page.unroute(pola) }
}
const drive = () => p.locator('section[aria-labelledby=google-drive-settings-title]')
await adegan('drive', async () => {
  await denganKeadaan(p, () => {}, async () => {
    await foto(p, 'admin/drive', { potong: drive(), sorot: [{ di: tombol(p, 'Ganti akun'), no: 1 }, { di: tombol(p, 'Putuskan'), no: 2, sudut: 'kanan' }, { di: p.getByText('Dokumen terunggah').locator('xpath=ancestor::*[contains(@class,"grid")][1]'), no: 3 }, { di: tombol(p, 'Periksa sekarang'), no: 4 }] })
    await tombol(p, 'Ganti akun').click(); await p.waitForTimeout(600); await foto(p, 'admin/drive-ganti', { potong: dialog(p) }); await dialog(p).getByRole('button', { name: 'Batal' }).click(); await p.waitForTimeout(500)
    await tombol(p, 'Putuskan').click(); await p.waitForTimeout(600); await foto(p, 'admin/drive-putuskan', { potong: dialog(p) })
    console.log((await dialog(p).innerText()).replace(/\n+/g, ' | '))
  })
  await denganKeadaan(p, (d) => { d.akun_aktif = null; d.arsip = null }, async () => {
    await foto(p, 'admin/drive-belum', { potong: drive() })
    await tombol(p, 'Hubungkan akun Google').click(); await p.waitForTimeout(600)
    await foto(p, 'admin/drive-hubungkan', { potong: dialog(p) })
  })
  await denganKeadaan(p, (d) => { d.akun_aktif!.perlu_hubung_ulang = true }, () => foto(p, 'admin/drive-hubung-ulang', { potong: drive() }))
  await denganKeadaan(p, (d) => { d.arsip!.robot.masalah = 'BELUM_DIBAGIKAN'; d.arsip!.robot.email = 'dms-robot@dms-kepser.iam.gserviceaccount.com' }, () => foto(p, 'admin/drive-robot', { potong: drive() }))
  await denganKeadaan(p, (d) => { d.arsip!.perlu_tinjauan_sejak = new Date().toISOString(); d.arsip!.pemeriksaan.hasil = { item_diperiksa: 84, dokumen_diantrekan: 0, diperbaiki: 0, hilang: 36 } }, async () => {
    await foto(p, 'admin/drive-rem', { potong: drive() })
    console.log((await drive().innerText()).replace(/\n+/g, ' | '))
    await tombol(p, 'Buat ulang').click(); await p.waitForTimeout(600); await foto(p, 'admin/drive-rem-konfirmasi', { potong: dialog(p) })
    console.log((await dialog(p).innerText()).replace(/\n+/g, ' | '))
  })
  await denganKeadaan(p, (d) => { d.arsip!.gagal = 2; d.arsip!.file_tidak_tersedia = 3; d.perlu_hapus_manual = [{ job_id: 'x', judul_tautan: 'Laporan SAKERNAS TW3', nama_folder: 'Laporan SAKERNAS TW3 (2026-10-02)', email_akun: 'arsip.kantor@gmail.com', kategori: 'SEMENTARA' }] }, async () => {
    await foto(p, 'admin/drive-gagal', { potong: drive() })
    console.log((await drive().innerText()).replace(/\n+/g, ' | '))
  })
})
await tutup('admin.dms')
await selesaiPotret()
void kotakPilihan; void pilih
