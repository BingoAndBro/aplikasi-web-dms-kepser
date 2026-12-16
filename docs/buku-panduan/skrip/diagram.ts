/** Menggambar diagram alur untuk kedua buku. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

import { FOLDER_GAMBAR } from './potret'

const GAYA = `*{box-sizing:border-box;margin:0}body{font-family:'Segoe UI',Arial,sans-serif;color:#1c1917;background:#fff;width:1120px;padding:20px}
.baris{display:flex;align-items:stretch;gap:0}.k{flex:1;border:2px solid #fdba74;background:#fff7ed;border-radius:14px;padding:14px 12px;text-align:center}
.k b{display:block;font-size:20px;margin-bottom:5px}.k span{font-size:16px;line-height:1.35;color:#44403c;display:block}
.p{width:46px;display:flex;align-items:center;justify-content:center;font-size:30px;color:#c2410c;flex:none}
.h{border-color:#86efac;background:#f0fdf4}.b{border-color:#93c5fd;background:#eff6ff}.m{border-color:#fca5a5;background:#fef2f2}.a{border-color:#d6d3d1;background:#fafaf9}
h4{font-size:18px;color:#c2410c;margin:0 0 9px}.j{margin-top:24px}.kembali{margin-top:10px;font-size:16.5px;color:#b91c1c;background:#fef2f2;border-radius:10px;padding:9px 14px;line-height:1.45}`
const k = (judul: string, isi: string, kelas = '') => `<div class="k ${kelas}"><b>${judul}</b><span>${isi}</span></div>`
const p = '<div class="p">&#10132;</div>'

const DIAGRAM: Record<string, string> = {
  'umum/alur-dokumen': `
    <h4>Dokumen material (ada nominalnya)</h4>
    <div class="baris">${k('Pegawai', 'Mengajukan dokumen dan lampiran')}${p}${k('PPK', 'Memeriksa, lalu memvalidasi', 'b')}${p}${k('PPSPM', 'Memeriksa, lalu menyetujui', 'b')}${p}${k('Selesai', 'Nominal masuk realisasi', 'h')}${p}${k('Kasubag Umum', 'Memasukkan ke berkas')}</div>
    <div class="kembali">Ditolak PPK &rarr; kembali ke pegawai. &nbsp;&nbsp; Ditolak PPSPM &rarr; kembali ke PPK, yang memperbaiki atau meneruskannya ke pegawai.</div>
    <h4 class="j">Dokumen non-material (tanpa nominal)</h4>
    <div class="baris">${k('Pegawai', 'Mengajukan dokumen')}${p}${k('Tersimpan', 'Langsung tersimpan, tanpa PPK dan PPSPM', 'h')}<div style="flex:1.9"></div></div>
    <h4 class="j">Dokumen yang ditambahkan PJ Kegiatan</h4>
    <div class="baris">${k('PJ Kegiatan', 'Penambahan Dokumen')}${p}${k('Selesai', 'Nominal langsung masuk realisasi', 'h')}${p}${k('Kasubag Umum', 'Memasukkan ke berkas')}<div style="flex:.6"></div></div>
    <div class="kembali">Bila keliru, PPK, PPSPM, atau Kepala Sub Bagian Umum dapat mengembalikannya selama belum masuk berkas.</div>`,
  'admin/letak-data': `
    <div class="baris">${k('Komputer pegawai', 'Membuka DMS lewat peramban di jaringan kantor', 'a')}${p}
      <div class="k" style="flex:2.5;background:#fff"><b>Komputer server</b><div class="baris" style="margin-top:10px">${k('Aplikasi DMS', 'Jendela &ldquo;DMS Kepser&rdquo;')}${p}<div style="flex:1.3;display:flex;flex-direction:column;gap:10px">${k('Basis data', 'Akun, data dokumen, status, riwayat', 'b')}${k('Folder lampiran', 'File PDF, Word, Excel, foto', 'b')}</div></div></div>
      ${p}${k('Google Drive', 'Salinan dokumen yang sudah selesai saja', 'h')}</div>
    <div class="baris" style="margin-top:16px"><div style="flex:1.05"></div>${k('Cadangan di disk lain', 'Basis data + folder lampiran + .env, dibuat pada waktu yang sama. Inilah yang menyelamatkan DMS bila server rusak.', 'm')}<div style="flex:.75"></div></div>`,
}
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1120, height: 900 } })
for (const [nama, isi] of Object.entries(DIAGRAM)) {
  await page.setContent(`<!doctype html><style>${GAYA}</style><body>${isi}</body>`)
  mkdirSync(join(FOLDER_GAMBAR, nama, '..'), { recursive: true })
  await page.locator('body').screenshot({ path: join(FOLDER_GAMBAR, `${nama}.png`) })
}
await browser.close()
