/** Mengisi dokumen contoh lewat API aplikasi, supaya riwayat dan filenya sama seperti pemakaian nyata. */
import { randomUUID } from 'node:crypto'

import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { Pool } from 'pg'

import { driveFolder, googleDriveAkun } from '../../../src/db/schema/app'
import { masterKlasifikasiArsip } from '../../../src/db/schema/arsip'
import {
  ketuaTimAssignments, masterDetailPermintaan, masterFungsi, masterJenisPermintaan, masterKategoriPermintaan,
  masterKegiatan, masterKelengkapanDokumen, masterKomponen,
} from '../../../src/db/schema/master'
import { encryptRefreshToken } from '../../../src/lib/google-drive/token-crypto'
import { ALAMAT, FUNGSI, KATA_SANDI, KOMPONEN, PERMINTAAN } from './data-contoh'
import { pdfContoh } from './pdf-contoh'

type Konteks = {
  db: NodePgDatabase
  pool: Pool
  id: Record<string, string>
  google: { drive: { createFolder: (i: never) => Promise<{ id: string }> } }
  kunciToken: Buffer
}

class Sesi {
  private cookie = ''
  constructor(readonly username: string) {}
  async masuk() {
    await this.kirim('POST', '/api/auth/login', { identifier: this.username, password: KATA_SANDI })
    return this
  }
  async kirim<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const form = body instanceof FormData
    const res = await fetch(ALAMAT + path, {
      method,
      headers: { origin: ALAMAT, cookie: this.cookie, ...(form || !body ? {} : { 'content-type': 'application/json' }) },
      body: form ? body : body ? JSON.stringify(body) : undefined,
    })
    const set = res.headers.getSetCookie().map(c => c.split(';')[0])
    if (set.length) this.cookie = set.join('; ')
    const teks = await res.text()
    if (!res.ok) throw new Error(`${this.username} ${method} ${path}: ${res.status} ${teks.slice(0, 400)}`)
    return (teks ? JSON.parse(teks) : null) as T
  }
  async unggah(nama: string, kelengkapanId: string, rincian: string[]) {
    const form = new FormData()
    form.set('file', new File([new Uint8Array(pdfContoh(nama, rincian))], `${nama.toLowerCase().replace(/\W+/g, '-')}.pdf`, { type: 'application/pdf' }))
    form.set('kelengkapan_id', kelengkapanId)
    form.set('nama_dokumen', nama)
    return this.kirim<{ url: string; nama: string; kelengkapan_id: string; uploaded_at: string }>('POST', '/api/upload', form)
  }
}

export async function isiData({ db, pool, id, google, kunciToken }: Konteks) {
  // --- Data master ---
  const fungsi: Record<string, string> = {}
  const kegiatan: Record<string, string> = {}
  const komponen: Record<string, string> = {}
  for (const [f, daftar] of Object.entries(FUNGSI)) {
    fungsi[f] = (await db.insert(masterFungsi).values({ nama: f, deskripsi: `Fungsi ${f}` }).returning())[0].id
    for (const k of daftar) {
      kegiatan[k] = (await db.insert(masterKegiatan).values({ fungsiId: fungsi[f], nama: k }).returning())[0].id
      for (const c of KOMPONEN) komponen[`${k}|${c}`] = (await db.insert(masterKomponen).values({ kegiatanId: kegiatan[k], nama: c }).returning())[0].id
    }
  }
  const rantai: Record<string, { jenis: string; kategori: string; detail: string }> = {}
  for (const [j, kats] of Object.entries(PERMINTAAN)) {
    const jenis = (await db.insert(masterJenisPermintaan).values({ nama: j }).returning())[0].id
    for (const [kt, dets] of Object.entries(kats)) {
      const kategori = (await db.insert(masterKategoriPermintaan).values({ jenisPermintaanId: jenis, nama: kt }).returning())[0].id
      for (const d of dets as readonly string[]) {
        const detail = (await db.insert(masterDetailPermintaan).values({ kategoriPermintaanId: kategori, nama: d }).returning())[0].id
        rantai[d] = { jenis, kategori, detail }
      }
    }
  }
  const LAMPIRAN = [['Surat Tugas', true], ['Laporan Perjalanan Dinas', true], ['Kuitansi', true], ['Dokumentasi Kegiatan', false]] as const
  const kelengkapan: Record<string, { id: string; nama: string; wajib: boolean }[]> = {}
  for (const k of Object.keys(kegiatan)) {
    for (const c of KOMPONEN) {
      for (const [d, r] of Object.entries(rantai)) {
        for (const ketua of [false, true]) {
          const daftar = ketua ? [['Kerangka Acuan Kerja', true] as const, ...LAMPIRAN] : LAMPIRAN
          const rows = await db.insert(masterKelengkapanDokumen).values(daftar.map(([nama, required]) => ({
            kegiatanId: kegiatan[k], isKetuaTim: ketua, namaDokumen: nama, required, komponenId: komponen[`${k}|${c}`],
            jenisPermintaanId: r.jenis, kategoriPermintaanId: r.kategori, detailPermintaanId: r.detail,
          }))).returning()
          kelengkapan[`${k}|${c}|${d}|${ketua}`] = rows.map(x => ({ id: x.id, nama: x.namaDokumen, wajib: x.required }))
        }
      }
    }
  }
  const klas: Record<string, string> = {}
  for (const [kode, nama, anak] of [
    ['LS', 'Langsung (LS)', [['LS.1', 'LS Bendahara'], ['LS.2', 'LS Pihak Ketiga']]],
    ['GUP', 'Ganti Uang Persediaan (GUP)', [['GUP.1', 'GUP 1'], ['GUP.2', 'GUP 2'], ['GUP.3', 'GUP 3']]],
    ['TUP', 'Tambahan Uang Persediaan (TUP)', [['TUP.1', 'TUP 1']]],
  ] as const) {
    const induk = (await db.insert(masterKlasifikasiArsip).values({ kode, nama }).returning())[0].id
    for (const [k, n] of anak) klas[k] = (await db.insert(masterKlasifikasiArsip).values({ kode: k, nama: n, parentId: induk }).returning())[0].id
  }
  for (const [u, k] of [
    ['budi.santoso', 'SAKERNAS'], ['budi.santoso', 'SUSENAS'], ['sari.lestari', 'Sensus Ekonomi 2026'], ['maya.putri', 'Survei Khusus Neraca Produksi'],
  ]) await db.insert(ketuaTimAssignments).values({ userId: id[u], kegiatanId: kegiatan[k], createdBy: id['admin.dms'] })

  // --- Sesi ---
  const s: Record<string, Sesi> = {}
  for (const u of ['rina.pratiwi', 'budi.santoso', 'sari.lestari', 'agus.wijaya', 'dewi.anggraini', 'hendra.kusuma', 'maya.putri', 'admin.dms']) s[u] = await new Sesi(u).masuk()
  const ppk = s['agus.wijaya']
  const ppspm = s['dewi.anggraini']
  const kasubag = s['hendra.kusuma']
  const fungsiDari = (k: string) => Object.entries(FUNGSI).find(([, d]) => (d as readonly string[]).includes(k))![0]

  const PJ: Record<string, string> = { SAKERNAS: 'budi.santoso', SUSENAS: 'budi.santoso', 'Sensus Ekonomi 2026': 'sari.lestari', 'Survei Khusus Neraca Produksi': 'maya.putri' }
  async function ajukan(u: string, k: string, c: string, d: string, tanggal: string, nominal: number) {
    const ketua = PJ[k] === u
    const lampiranUrls = []
    for (const item of kelengkapan[`${k}|${c}|${d}|${ketua}`].filter(x => x.wajib)) {
      lampiranUrls.push(await s[u].unggah(item.nama, item.id, [`Kegiatan   : ${k}`, `Komponen   : ${c}`, `Permintaan : ${d}`, `Tanggal    : ${tanggal}`]))
    }
    const r = rantai[d]
    const { dokumen } = await s[u].kirim('POST', '/api/dokumen/submit', {
      fungsiId: fungsi[fungsiDari(k)], kegiatanJenisId: kegiatan[k], isKetuaTim: ketua, tahun: Number(tanggal.slice(0, 4)), tanggal, lampiranUrls,
      nominal_realisasi: nominal, is_non_material: false, komponenId: komponen[`${k}|${c}`], jenisPermintaanId: r.jenis, kategoriPermintaanId: r.kategori, detailPermintaanId: r.detail,
    })
    return dokumen.id as string
  }
  async function nonMaterial(u: string, k: string, nama: string, tanggal: string, keterangan: string) {
    const url = await s[u].unggah(nama, `user-custom-${randomUUID()}`, [`Kegiatan   : ${k}`, `Tanggal    : ${tanggal}`])
    const { dokumen } = await s[u].kirim('POST', '/api/dokumen/submit', {
      fungsiId: fungsi[fungsiDari(k)], kegiatanJenisId: kegiatan[k], isKetuaTim: PJ[k] === u, tahun: Number(tanggal.slice(0, 4)), tanggal,
      lampiranUrls: [url], is_non_material: true, namaDokumen: nama, keteranganDetail: keterangan,
    })
    return dokumen.id as string
  }
  async function tambahPj(u: string, k: string, c: string, nama: string, tanggal: string, nominal: number) {
    const hasil = await s[u].kirim('POST', '/api/pegawai/penambahan-dokumen', {
      fungsiId: fungsi[fungsiDari(k)], kegiatanId: kegiatan[k], komponenId: komponen[`${k}|${c}`], namaDokumen: nama, tanggal, nominalRealisasi: nominal,
      keterangan: 'Dibayar langsung kepada petugas di lapangan.',
      lampiranUrls: [await s[u].unggah('Kuitansi', `user-custom-${randomUUID()}`, [`Kegiatan   : ${k}`, `Dokumen    : ${nama}`])],
    })
    return (hasil.dokumen?.id ?? hasil.id) as string
  }
  const setujuPpk = (d: string) => ppk.kirim('POST', `/api/ppk/dokumen/${d}/approve`, {})
  const setujuPpspm = (d: string) => ppspm.kirim('POST', `/api/ppspm/dokumen/${d}/approve`, {})
  const selesai = async (d: string) => { await setujuPpk(d); await setujuPpspm(d); return d }
  const berkaskan = (d: string, kode: string, tahun: number) => kasubag.kirim('POST', `/api/kasubag/dokumen/${d}/archive`, { klasifikasi_id: klas[kode], tahun_anggaran: tahun })
  const berkasId = async (kode: string, tahun: number) =>
    (await pool.query('select id from arsip.berkas_arsip where klasifikasi_id = $1 and tahun_anggaran = $2', [klas[kode], tahun])).rows[0].id as string
  async function tambahKasubag(nama: string, k: string, c: string, kode: string, tanggal: string, tahun: number, nominal: number) {
    const file = await kasubag.unggah('Kuitansi', `user-custom-${randomUUID()}`, [`Dokumen    : ${nama}`])
    await kasubag.kirim('POST', '/api/kasubag/manual-arsip', {
      nama, tanggal, keterangan: `${nama}, dibayar lewat bendahara.`, fungsi_id: fungsi[fungsiDari(k)], kegiatan_id: kegiatan[k], komponen_id: komponen[`${k}|${c}`],
      klasifikasi_id: klas[kode], tahun_anggaran: tahun, nominal_realisasi: nominal, attachments: [{ url: file.url, judul_lampiran: 'Kuitansi' }],
    })
  }
  /** Memundurkan waktu dokumen supaya daftar dan umurnya terlihat wajar. */
  async function mundurkan(d: string, hari: number) {
    for (const [tabel, kolom, kunci] of [
      ['dokumen.dokumen_transaksi', 'created_at', 'id'], ['dokumen.dokumen_transaksi', 'updated_at', 'id'], ['dokumen.log_aktivitas', 'timestamp', 'dokumen_id'],
    ]) await pool.query(`update ${tabel} set ${kolom} = ${kolom} - make_interval(days => $2) where ${kunci} = $1`, [d, hari])
  }

  // --- Berkas tahun lalu: ditutup, satu diusulkan dibersihkan, satu sudah dibersihkan ---
  const lama: string[] = []
  for (const [u, k, d, tgl, n, kode] of [
    ['rina.pratiwi', 'SAKERNAS', 'Translok < 8 Jam', '2025-02-11', 150000, 'GUP.1'],
    ['sari.lestari', 'Survei Harga Konsumen', 'Translok > 8 Jam', '2025-03-06', 300000, 'GUP.1'],
    ['budi.santoso', 'SUSENAS', 'Honor PML', '2025-03-18', 1800000, 'LS.1'],
    ['rina.pratiwi', 'SUSENAS', 'Honor PPL', '2025-04-08', 1500000, 'LS.1'],
    ['maya.putri', 'Survei Khusus Neraca Produksi', 'Dalam Provinsi', '2025-05-20', 900000, 'TUP.1'],
  ] as const) {
    const dok = await selesai(await ajukan(u, k, 'Pengumpulan Data', d, tgl, n))
    await berkaskan(dok, kode, 2025)
    lama.push(dok)
  }
  for (const [kode, spm, simpan, tutup] of [
    ['GUP.1', '00041/GUP/2025', '1 Tahun', '2025-04-30'], ['LS.1', '00057/LS/2025', '1 Tahun', '2025-05-30'], ['TUP.1', '00063/TUP/2025', '5 Tahun', '2025-06-30'],
  ]) await kasubag.kirim('POST', `/api/kasubag/berkas/${await berkasId(kode, 2025)}/close`, { nomor_spm: spm, retensi_aktif: simpan, closed_at: tutup })
  for (const kode of ['GUP.1', 'LS.1']) await kasubag.kirim('POST', `/api/kasubag/berkas/${await berkasId(kode, 2025)}/lifecycle`, { action: 'propose_destruction' })
  await kasubag.kirim('POST', `/api/kasubag/berkas/${await berkasId('GUP.1', 2025)}/lifecycle`, { action: 'approve_destruction', confirmation: 'BERSIHKAN FILE BERKAS' })
  for (const d of lama) await mundurkan(d, 560)

  // --- Tahun berjalan ---
  const selesaiDiberkas = [
    ['rina.pratiwi', 'SAKERNAS', 'Pengumpulan Data', 'Translok < 8 Jam', '2026-08-12', 150000, 'GUP.2'],
    ['rina.pratiwi', 'SUSENAS', 'Pengumpulan Data', 'Translok > 8 Jam', '2026-09-03', 300000, 'GUP.2'],
    ['sari.lestari', 'Survei Harga Konsumen', 'Pengumpulan Data', 'Translok < 8 Jam', '2026-09-15', 150000, 'GUP.2'],
    ['budi.santoso', 'SAKERNAS', 'Pelatihan Petugas', 'Konsumsi Rapat', '2026-08-04', 2450000, 'LS.2'],
    ['agus.wijaya', 'Dukungan Manajemen', 'Pengolahan Data', 'Konsumsi Rapat', '2026-10-06', 875000, 'LS.2'],
  ] as const
  for (const [u, k, c, d, tgl, n, kode] of selesaiDiberkas) {
    const dok = await selesai(await ajukan(u, k, c, d, tgl, n))
    await berkaskan(dok, kode, 2026)
    await mundurkan(dok, Math.max(3, Math.round((Date.parse('2026-12-15') - Date.parse(tgl)) / 864e5) - 4))
  }
  await tambahKasubag('Pembelian Alat Tulis Kantor', 'Dukungan Manajemen', 'Pengolahan Data', 'GUP.2', '2026-09-21', 2026, 640000)
  await tambahKasubag('Sewa Kapal Menuju Pulau Harapan', 'Sensus Ekonomi 2026', 'Pengumpulan Data', 'LS.2', '2026-10-13', 2026, 3500000)

  for (const [u, k, c, d, tgl, n] of [
    ['rina.pratiwi', 'SAKERNAS', 'Pengumpulan Data', 'Honor PPL', '2026-11-18', 1500000],
    ['sari.lestari', 'Sensus Ekonomi 2026', 'Pengumpulan Data', 'Translok > 8 Jam', '2026-11-24', 300000],
    ['andi', 'x', 'x', 'x', '', 0],
    ['maya.putri', 'Survei Khusus Neraca Produksi', 'Pengolahan Data', 'Dalam Provinsi', '2026-12-01', 950000],
  ] as const) {
    if (u === 'andi') continue
    await mundurkan(await selesai(await ajukan(u, k, c, d, tgl, n)), Math.max(2, Math.round((Date.parse('2026-12-14') - Date.parse(tgl)) / 864e5) - 3))
  }

  // PJ Kegiatan menambahkan langsung; satu dikembalikan PPK.
  await mundurkan(await tambahPj('budi.santoso', 'SAKERNAS', 'Pengumpulan Data', 'Honor Petugas Lapangan Pulau Tidung', '2026-11-27', 2400000), 12)
  await mundurkan(await tambahPj('sari.lestari', 'Sensus Ekonomi 2026', 'Pelatihan Petugas', 'Konsumsi Pelatihan Petugas SE2026', '2026-12-02', 1850000), 8)
  const kembali = await tambahPj('budi.santoso', 'SUSENAS', 'Pengumpulan Data', 'Sewa Perahu Pendataan', '2026-12-04', 1200000)
  await ppk.kirim('POST', `/api/ppk/dokumen/${kembali}/kembalikan-ketua-tim`, { catatan: 'Nominal tidak sesuai: kuitansi tertulis Rp1.100.000.' })
  await mundurkan(kembali, 2)

  // Sedang berjalan
  for (const [u, k, c, d, tgl, n, hari] of [
    ['rina.pratiwi', 'SAKERNAS', 'Pengumpulan Data', 'Translok < 8 Jam', '2026-12-09', 150000, 3],
    ['budi.santoso', 'SUSENAS', 'Pelatihan Petugas', 'Honor PML', '2026-12-10', 1800000, 2],
    ['sari.lestari', 'Survei Harga Konsumen', 'Pengumpulan Data', 'Translok < 8 Jam', '2026-12-11', 150000, 1],
    ['rina.pratiwi', 'SUSENAS', 'Pengolahan Data', 'Honor PPL', '2026-12-14', 1500000, 0],
  ] as const) await mundurkan(await ajukan(u, k, c, d, tgl, n), hari)
  for (const [u, k, c, d, tgl, n, hari] of [
    ['rina.pratiwi', 'SUSENAS', 'Pengumpulan Data', 'Translok > 8 Jam', '2026-12-03', 300000, 9],
    ['sari.lestari', 'Sensus Ekonomi 2026', 'Pelatihan Petugas', 'Translok < 8 Jam', '2026-12-07', 150000, 4],
    ['maya.putri', 'Survei Khusus Neraca Produksi', 'Pengumpulan Data', 'Translok < 8 Jam', '2026-12-08', 150000, 3],
  ] as const) { const dok = await ajukan(u, k, c, d, tgl, n); await setujuPpk(dok); await mundurkan(dok, hari) }

  const tolakPpk = async (dok: string, catatan: string) => ppk.kirim('POST', `/api/ppk/dokumen/${dok}/reject`, { catatan })
  const revisi = await ajukan('rina.pratiwi', 'SAKERNAS', 'Pengolahan Data', 'Translok > 8 Jam', '2026-12-05', 300000)
  await tolakPpk(revisi, 'Lampiran tidak lengkap: kuitansi belum ditandatangani penerima.')
  await mundurkan(revisi, 2)
  const revisi2 = await ajukan('sari.lestari', 'Survei Harga Konsumen', 'Pengolahan Data', 'Honor PPL', '2026-11-30', 1500000)
  await tolakPpk(revisi2, 'Kegiatan atau komponen salah: seharusnya komponen Pengumpulan Data.')
  await mundurkan(revisi2, 5)
  const batal = await ajukan('rina.pratiwi', 'SUSENAS', 'Pelatihan Petugas', 'Konsumsi Rapat', '2026-11-12', 400000)
  await tolakPpk(batal, 'Dokumen ganda: kegiatan ini sudah diajukan tanggal 10 November.')
  await s['rina.pratiwi'].kirim('POST', `/api/dokumen/${batal}/batalkan`, { alasan: 'Dokumen terlanjur diajukan dua kali.' })
  await mundurkan(batal, 30)
  for (const [u, k, d, tgl, n, catatan, hari] of [
    ['rina.pratiwi', 'SAKERNAS', 'Dalam Provinsi', '2026-12-02', 950000, 'Nominal tidak sesuai: rincian kuitansi berjumlah Rp900.000.', 1],
    ['sari.lestari', 'Sensus Ekonomi 2026', 'Honor PML', '2026-11-28', 1800000, 'File tidak terbaca: pindaian surat tugas buram.', 4],
  ] as const) {
    const dok = await ajukan(u, k, 'Pengumpulan Data', d, tgl, n)
    await setujuPpk(dok)
    await ppspm.kirim('POST', `/api/ppspm/dokumen/${dok}/reject`, { catatan })
    await mundurkan(dok, hari)
  }

  // Non-material
  for (const [u, k, nama, tgl, ket, hari] of [
    ['rina.pratiwi', 'SAKERNAS', 'Notulen Rapat Persiapan SAKERNAS', '2026-07-22', 'Rapat persiapan lapangan.', 140],
    ['budi.santoso', 'SAKERNAS', 'Undangan Pelatihan Petugas', '2026-07-30', 'Undangan untuk petugas.', 130],
    ['budi.santoso', 'SUSENAS', 'Daftar Hadir Evaluasi SUSENAS', '2026-08-28', 'Daftar hadir peserta evaluasi.', 105],
    ['rina.pratiwi', 'SUSENAS', 'Notulen Evaluasi Lapangan', '2026-11-20', 'Hasil evaluasi pendataan.', 24],
    ['rina.pratiwi', 'SAKERNAS', 'Dokumentasi Pendataan Pulau Pramuka', '2026-12-08', 'Foto kegiatan pendataan.', 6],
    ['sari.lestari', 'Sensus Ekonomi 2026', 'Notulen Koordinasi SE2026', '2026-12-03', 'Koordinasi dengan kelurahan.', 11],
  ] as const) await mundurkan(await nonMaterial(u, k, nama, tgl, ket), hari)

  await pool.query("update auth.users set is_active = false, deactivated_at = now() where username = 'andi.nugroho'")

  // --- Google Drive tiruan, seperti sesudah ADMIN menekan Hubungkan ---
  const [akun] = await db.insert(googleDriveAkun).values({
    email: 'arsip.kantor@gmail.com', status: 'AKTIF', dihubungkanOleh: id['admin.dms'], refreshTokenEnc: encryptRefreshToken('tiruan', kunciToken),
  }).returning()
  const akar = await google.drive.createFolder({ name: 'DMS Kepser', appProperties: {} } as never)
  await db.insert(driveFolder).values({ akunId: akun.id, kunci: 'AKAR', nama: 'DMS Kepser', driveId: akar.id, url: `https://drive.google.com/drive/folders/${akar.id}` })
  await s['budi.santoso'].kirim('PUT', '/api/google-drive/arsip/email', { email: 'budi.contoh@gmail.com' }).catch(e => console.error('email', e.message))
  await s['admin.dms'].kirim('POST', '/api/admin/google-drive/arsip', { aksi: 'PERIKSA_SEKARANG' })

  // Tautan yang dibagikan, termasuk yang lama dan yang pembuatnya sudah nonaktif, untuk halaman ADMIN.
  const idSelesai = async (u: string) => (await pool.query(
    "select id from dokumen.dokumen_transaksi where created_by = $1 and status in ('COMPLETED','TERSIMPAN') and tahun = 2026 order by tanggal desc limit 5", [id[u]])).rows.map(r => r.id as string)
  for (const [u, judul, akses] of [
    ['sari.lestari', 'Laporan Saya - Triwulan 3 2026', 'LOGIN'], ['maya.putri', 'Bukti Dukung Survei Neraca 2026', 'PUBLIK'], ['budi.santoso', 'Bukti Dukung SAKERNAS Agustus 2026', 'LOGIN'],
  ] as const) {
    await s[u].kirim('POST', '/api/laporan/tautan', { sumber: 'LAPORAN_SAYA', akses, judul, keterangan: 'Periode: TA 2026', dokumen_ids: await idSelesai(u) })
  }
  await pool.query("update app.laporan_tautan set created_at = now() - interval '400 days' where judul like 'Laporan Saya - Triwulan%'")
}
