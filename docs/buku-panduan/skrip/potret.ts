/** Alat memotret: masuk sebagai pengguna contoh, memberi kotak dan nomor pada tombol, lalu memotong gambarnya. */
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { chromium, type Browser, type Locator, type Page } from '@playwright/test'

import { ALAMAT, KATA_SANDI } from './data-contoh'

export const FOLDER_GAMBAR = process.env.PANDUAN_GAMBAR ?? resolve('docs/buku-panduan/gambar')
export const LEBAR = 1280
export const TINGGI = 800

let browser: Browser | undefined
const sesi = new Map<string, Awaited<ReturnType<Browser['newContext']>>>()

async function konteks(username: string) {
  browser ??= await chromium.launch({ channel: existsSync(chromium.executablePath()) ? undefined : 'chrome' })
  const ada = sesi.get(username)
  if (ada) return ada
  const ctx = await browser.newContext({
    viewport: { width: LEBAR, height: TINGGI }, deviceScaleFactor: 2, locale: 'id-ID', timezoneId: 'Asia/Jakarta',
    reducedMotion: 'reduce', acceptDownloads: true,
  })
  ctx.setDefaultTimeout(15_000)
  sesi.set(username, ctx)
  return ctx
}

export const tamu = async () => (await konteks('tamu')).newPage()

/** `peran`: label di pilihan Role Aktif, untuk pengguna yang punya beberapa peran. */
export async function masuk(username: string, peran?: { kode: string; beranda: string }): Promise<Page> {
  const baru = !sesi.has(username)
  const ctx = await konteks(username)
  const page = ctx.pages()[0] ?? await ctx.newPage()
  if (baru) {
    await page.goto(`${ALAMAT}/login`)
    await page.waitForLoadState('networkidle')
    await page.getByPlaceholder('Masukkan username/NIP').fill(username)
    await page.getByPlaceholder('Masukkan password').fill(KATA_SANDI)
    await page.getByRole('button', { name: 'Masuk', exact: true }).click()
    await page.waitForURL(url => url.pathname !== '/login')
  }
  if (peran) {
    const sekarang = await page.evaluate(() => document.cookie)
    if (!sekarang.includes(`=${peran.kode}`)) {
      const res = await page.request.post(`${ALAMAT}/api/auth/role-switch`, { data: { activeRole: peran.kode }, headers: { origin: ALAMAT } })
      if (!res.ok()) throw new Error(`ganti peran: ${res.status()} ${await res.text()}`)
      await page.evaluate(() => localStorage.clear())
    }
  }
  return page
}

export async function tutup(username: string) {
  await sesi.get(username)?.close()
  sesi.delete(username)
}

export async function buka(page: Page, path: string, tinggi = TINGGI, lebar = LEBAR) {
  await page.setViewportSize({ width: lebar, height: tinggi })
  await page.goto(ALAMAT + path)
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(500)
}

export type Sorot = { di: Locator; no?: number; sudut?: 'kiri' | 'kanan' | 'atas' | 'bawah'; jarak?: number; hanyaNomor?: boolean }
type Opsi = { sorot?: Sorot[]; potong?: Locator | 'layar' | 'isi' | { x: number; y: number; width: number; height: number }; tepi?: number; sampaiBawah?: Locator; tinggiMaks?: number }

export async function foto(page: Page, nama: string, { sorot = [], potong = 'layar', tepi = 12, sampaiBawah, tinggiMaks }: Opsi = {}) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.())
  await page.mouse.move(2, 2)
  await page.waitForTimeout(450)
  const kotak = []
  for (const s of sorot) {
    await s.di.first().waitFor({ state: 'visible' })
    const b = await s.di.first().boundingBox()
    if (b) kotak.push({ ...b, no: s.no, sudut: s.sudut ?? 'kiri', jarak: s.jarak ?? 4, hanyaNomor: s.hanyaNomor ?? false })
  }
  await page.evaluate((daftar) => {
    const wadah = document.createElement('div')
    wadah.id = '__sorot'
    wadah.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;font-family:Arial,sans-serif'
    for (const b of daftar) {
      const x = b.x - b.jarak, y = b.y - b.jarak, w = b.width + b.jarak * 2, h = b.height + b.jarak * 2
      if (!b.hanyaNomor) {
        const k = document.createElement('div')
        k.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;border:2.5px solid #D92D20;border-radius:10px;box-sizing:border-box;box-shadow:0 0 0 2px rgba(255,255,255,.85)`
        wadah.append(k)
      }
      if (b.no !== undefined) {
        const [cx, cy] = { kiri: [x, y + Math.min(h / 2, 22)], kanan: [x + w, y + Math.min(h / 2, 22)], atas: [x + w / 2, y], bawah: [x + w / 2, y + h] }[b.sudut]!
        const n = document.createElement('div')
        n.textContent = String(b.no)
        n.style.cssText = `position:absolute;left:${cx - 12}px;top:${cy - 12}px;width:24px;height:24px;border-radius:50%;background:#D92D20;color:#fff;font-weight:700;font-size:14px;line-height:24px;text-align:center;box-shadow:0 0 0 2px #fff,0 1px 5px rgba(0,0,0,.35)`
        wadah.append(n)
      }
    }
    // Dialog modal menaruh isinya di akhir body; penanda harus sesudahnya.
    document.body.append(wadah)
  }, kotak)
  const layar = page.viewportSize()!
  // 'isi': halaman tanpa menu kiri dan bilah atas, berhenti di isi paling bawah.
  const isi = potong === 'isi' && await page.evaluate(() => {
    const kiri = document.querySelector('aside')?.getBoundingClientRect().right ?? 0
    const atas = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0
    const kaki = [...document.querySelectorAll('footer')].pop()?.getBoundingClientRect().top ?? innerHeight
    let bawah = atas
    for (const e of document.querySelectorAll('main *')) {
      if (e.closest('footer')) continue
      const r = e.getBoundingClientRect()
      const gaya = getComputedStyle(e)
      const berisi = (e.childElementCount === 0 && (e.textContent ?? '').trim()) || e.tagName === 'INPUT' || parseFloat(gaya.borderBottomWidth) > 0 || e.tagName === 'BUTTON'
      if (berisi && r.width > 0 && r.height > 0 && gaya.visibility !== 'hidden') bawah = Math.max(bawah, r.bottom)
    }
    return { x: kiri, y: atas, width: innerWidth - kiri, height: Math.min(bawah + 18, kaki) - atas }
  })
  let clip = isi ? isi : potong === 'layar' || potong === 'isi' ? { x: 0, y: 0, width: layar.width, height: layar.height }
    : 'boundingBox' in potong ? (await potong.first().boundingBox())! : potong
  if (potong !== 'layar' && potong !== 'isi') clip = { x: clip.x - tepi, y: clip.y - tepi, width: clip.width + tepi * 2, height: clip.height + tepi * 2 }
  if (sampaiBawah) { const b = (await sampaiBawah.first().boundingBox())!; clip.height = b.y + b.height + tepi - clip.y }
  if (tinggiMaks) clip.height = Math.min(clip.height, tinggiMaks)
  const x = Math.max(0, clip.x), y = Math.max(0, clip.y)
  clip = { x, y, width: Math.min(layar.width, clip.x + clip.width) - x, height: Math.min(layar.height, clip.y + clip.height) - y }
  const file = join(FOLDER_GAMBAR, `${nama}.png`)
  mkdirSync(dirname(file), { recursive: true })
  await page.screenshot({ path: file, clip, animations: 'disabled' })
  await page.evaluate(() => document.getElementById('__sorot')?.remove())
  console.log('ok', nama)
}

export const selesaiPotret = async () => { await browser?.close() }

export const PERAN = {
  PEGAWAI: { kode: 'PEGAWAI', beranda: '/pegawai' },
  PPK: { kode: 'PPK', beranda: '/ppk' },
  PPSPM: { kode: 'PPSPM', beranda: '/ppspm' },
  KASUBAG: { kode: 'KEPALA_SUB_BAGIAN_UMUM', beranda: '/kasubag' },
  PJK: { kode: 'PENANGGUNG_JAWAB_KINERJA', beranda: '/penanggung-jawab-kinerja' },
} as const

/** Menjalankan satu adegan; kegagalannya dicatat tanpa menghentikan adegan lain. */
const pilihan = process.argv.slice(2)
export async function adegan(nama: string, jalankan: () => Promise<void>) {
  if (pilihan.length && !pilihan.some(x => nama.startsWith(x))) return
  try { await jalankan() } catch (e) { console.log('!!', nama, String(e).split('\n').slice(0, 5).join(' / ')) }
}
export const tombol = (di: Page | Locator, name: string | RegExp, exact = typeof name === 'string') =>
  di.getByRole('button', { name, exact }).filter({ visible: true }).first()
export const teks = (di: Page | Locator, isi: string | RegExp) => di.getByText(isi).filter({ visible: true }).first()
export const dialog = (page: Page) => page.locator('[role=dialog],[role=alertdialog]').last()
/** Kartu terkecil berbingkai yang memuat teks ini. */
export const kartu = (page: Page, isi: string | RegExp, naik = 1) => teks(page, isi).locator(`xpath=ancestor::*[contains(@class,"rounded")][${naik}]`)
export async function pilih(page: Page, apa: string, opsi: string | RegExp) {
  await teks(page, apa).click()
  await page.getByRole('option', { name: opsi }).first().click()
  await page.waitForTimeout(500)
}
export async function bukaBaris(page: Page, isi?: string | RegExp) {
  const baris = page.locator('tbody tr').filter({ visible: true })
  await (isi ? baris.filter({ hasText: isi }) : baris).first().click()
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(900)
}

/** Kotak pilihan (select) yang sedang menampilkan teks ini. */
export const kotakPilihan = (page: Page, isi: string) => page.locator('[role=combobox],button[data-slot=select-trigger]').filter({ visible: true, hasText: isi }).first()
