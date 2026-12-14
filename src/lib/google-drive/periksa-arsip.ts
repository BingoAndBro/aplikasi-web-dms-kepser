// Server-only module. Do not import from client components.
//
// Handler PERIKSA_ARSIP: pemeriksaan harian sekaligus pengisian dokumen lama. Lihat bagian 7 di
// docs/superpowers/specs/2026-12-13-arsip-drive-design.md.
//   1. Database dibandingkan dengan catatan arsip; yang tertinggal diantrekan.
//   2. Isi Drive dibaca seluruhnya. Satu halaman gagal berarti pemeriksaan batal.
//   3. Perbedaan dicatat (selaras = false, atau drive_id dikosongkan) dan dikerjakan handler biasa.
//   4. Folder atau file dengan izin yang tidak dikenal diantrekan ke SINKRON_IZIN.
//   5. Tautan yang rusak, gagal, atau belum terhapus diantrekan lagi.
// Pemeriksaan ini sendiri hanya MEMBACA Drive.
import { and, asc, eq, gt, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { driveArsipDokumen, type DriveArsipDokumenStatus, type DriveArsipSumber } from '#/db/schema/app/drive-arsip-dokumen'
import { driveArsipFile } from '#/db/schema/app/drive-arsip-file'
import { KUNCI_FOLDER_AKAR, driveFolder } from '#/db/schema/app/drive-folder'
import { driveIzin } from '#/db/schema/app/drive-izin'
import { googleDriveAkun } from '#/db/schema/app/google-drive-akun'
import { laporanTautan } from '#/db/schema/app/laporan-tautan'
import { laporanTautanItem } from '#/db/schema/app/laporan-tautan-item'
import { manualArsip } from '#/db/schema/arsip'
import { dokumenTransaksi } from '#/db/schema/dokumen'
import type { DriveClient, DriveItem } from '#/lib/google-drive/drive-client'
import { folderIzinTertinggal } from '#/lib/google-drive/email-akses'
import { CATATAN_FILE_HILANG, catatanFolderHilang } from '#/lib/google-drive/folder-arsip'
import { pemeriksaanBerikutnya } from '#/lib/google-drive/jadwal-pemeriksaan'
import { enqueueDriveJob } from '#/lib/google-drive/jobs'
import { keputusanArsip, type KeputusanArsip } from '#/lib/google-drive/keadaan-arsip'
import { dokumenDariKunci } from '#/lib/google-drive/kunci-folder'
import { remAktif } from '#/lib/google-drive/rem-pengaman'
import type { DriveJobHandler } from '#/lib/google-drive/runner'
import { bukaSambungan, type DriveExecutor, type SambunganDrive } from '#/lib/google-drive/sambungan'
import { PRIORITAS_CABUT_IZIN, antrekanIzinAkar, tandaiDokumenBerubah } from '#/lib/google-drive/tandai-perubahan'
import { ISI_BERKAS_BELUM_MASUK } from '#/lib/google-drive/tautan-berkas'

/** Dokumen lama dan perbaikan menunggu dokumen yang baru selesai (prioritas 10). */
const PRIORITAS_PENGISIAN = 40
/** Dokumen per transaksi, supaya tidak menahan kunci baris terlalu lama. */
const DOKUMEN_PER_TRANSAKSI = 200

/** Persetujuan "Buat ulang" ADMIN, dititipkan di ringkasan sampai pemeriksaan berikutnya selesai. */
export const KUNCI_PERSETUJUAN = 'buat_ulang_disetujui'

export function buatHandlerPeriksaArsip(sambungan: SambunganDrive = {}): DriveJobHandler {
  return async ({ job, now }) => {
    const { db, drive, akun } = await bukaSambungan(job.akunId, sambungan)
    if (akun.status !== 'AKTIF') return { hasil: 'DIBATALKAN' }

    const dokumenDiantrekan = await kejarYangTertinggal(db, akun.id, now())

    // Catatan dibaca lebih dulu: yang baru diunggah sesudahnya tidak bisa terbaca sebagai hilang.
    const catatan = await muatCatatan(db, akun.id)
    const isiDrive = new Map((await drive.listAll()).map(item => [item.id, item]))
    const temuan = await bandingkan(drive, catatan, isiDrive)
    const berizinAsing = await cariIzinAsing(db, drive, akun.id, catatan, isiDrive)

    const [{ sebelumnya }] = await db
      .select({ sebelumnya: googleDriveAkun.pemeriksaanRingkasan })
      .from(googleDriveAkun)
      .where(eq(googleDriveAkun.id, akun.id))
    const hilang = temuan.folderHilang.length + temuan.fileHilang.length
    const total = catatan.folders.filter(folder => folder.driveId).length + catatan.files.length
    const rem = remAktif({ hilang, total, disetujui: sebelumnya?.[KUNCI_PERSETUJUAN] })
    const diperbaiki = await catatTemuan(db, akun.id, temuan, { rem, now: now() })
    // Folder akar selalu disamakan: pencabutan atau pemberian izin yang dulu gagal ikut terulang.
    await antrekanIzinAkar(db, { prioritas: PRIORITAS_CABUT_IZIN, now: now() })
    if (!rem) await kembalikanShortcut(db, drive, akun.id, isiDrive)
    await antrekanTautanTertinggal(db, akun.id, now())
    for (const targetId of new Set([...berizinAsing, ...await folderIzinTertinggal(db, akun.id)])) {
      await enqueueDriveJob(db, { jenis: 'SINKRON_IZIN', akunId: akun.id, targetId, prioritas: PRIORITAS_CABUT_IZIN, now: now() })
    }

    const selesai = now()
    await db
      .update(googleDriveAkun)
      .set({
        pemeriksaanTerakhirPada: selesai,
        pemeriksaanRingkasan: { item_diperiksa: total, dokumen_diantrekan: dokumenDiantrekan, diperbaiki, hilang },
        perluTinjauanSejak: rem ? sql`COALESCE(${googleDriveAkun.perluTinjauanSejak}, ${selesai}::timestamptz)` : null,
      })
      .where(eq(googleDriveAkun.id, akun.id))
    return { hasil: 'SELESAI' }
  }
}

/**
 * Akun AKTIF selalu punya satu jadwal pemeriksaan: pukul 15.00 WIB terdekat setelah yang terakhir
 * selesai atau gagal, atau sekarang bila belum pernah. true bila jadwalnya baru dibuat.
 */
export async function pastikanJadwalPemeriksaan(
  { now, executor }: { now: Date; executor?: DriveExecutor },
): Promise<boolean> {
  const db = executor ?? (await import('#/db/client')).db
  const { rows: [akun] } = await db.execute<{ id: string; terakhir: Date | string | null }>(sql`
    SELECT a.id, max(j.selesai_pada) FILTER (WHERE j.status IN ('SELESAI', 'GAGAL')) AS terakhir
      FROM app.google_drive_akun a
      LEFT JOIN app.drive_job j ON j.akun_id = a.id AND j.jenis = 'PERIKSA_ARSIP'
     WHERE a.status = 'AKTIF'
     GROUP BY a.id
    HAVING count(*) FILTER (WHERE j.status IN ('MENUNGGU', 'PROSES')) = 0
  `)
  if (!akun) return false
  await enqueueDriveJob(db, {
    jenis: 'PERIKSA_ARSIP',
    akunId: akun.id,
    targetId: akun.id,
    now,
    jadwal: akun.terakhir ? pemeriksaanBerikutnya(new Date(akun.terakhir)) : now,
  })
  return true
}

function bagiPer<T>(items: readonly T[], ukuran: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / ukuran) }, (_, i) => items.slice(i * ukuran, (i + 1) * ukuran))
}

// ---------------------------------------------------------------------------
// Langkah 1: database dengan catatan arsip

const STATUS_SEHARUSNYA: Record<KeputusanArsip['keadaan'], DriveArsipDokumenStatus> = {
  BERISI: 'LENGKAP', KOSONG: 'KOSONG', TIDAK_ADA: 'DIHAPUS',
}

async function kejarYangTertinggal(db: DriveExecutor, akunId: string, now: Date): Promise<number> {
  let jumlah = 0
  for (const sumber of ['DOKUMEN', 'MANUAL_ARSIP'] as const) {
    const ids = [...await idTanpaBaris(db, akunId, sumber), ...await idTertinggal(db, akunId, sumber)]
    for (const bagian of bagiPer(ids, DOKUMEN_PER_TRANSAKSI)) {
      jumlah += await db.transaction(tx => tandaiDokumenBerubah(tx, {
        ...(sumber === 'DOKUMEN' ? { dokumenIds: bagian } : { manualArsipIds: bagian }), prioritas: PRIORITAS_PENGISIAN, now,
      }))
    }
  }
  return jumlah
}

/** Dokumen yang belum punya baris arsip. Yang belum final disaring oleh tandaiDokumenBerubah. */
async function idTanpaBaris(db: DriveExecutor, akunId: string, sumber: DriveArsipSumber): Promise<string[]> {
  const tabel = sumber === 'DOKUMEN' ? dokumenTransaksi : manualArsip
  const rows = await db
    .select({ id: tabel.id })
    .from(tabel)
    .where(sql`NOT EXISTS (
      SELECT 1 FROM app.drive_arsip_dokumen a
       WHERE a.akun_id = ${akunId} AND a.sumber = ${sumber} AND a.sumber_id = ${tabel}.id
    )`)
  return rows.map(row => row.id)
}

/**
 * Baris arsip tanpa job yang keadaannya tidak sama dengan seharusnya, atau dokumennya berubah
 * setelah terakhir disamakan (mis. selama akun diputus). Akun NONAKTIF hanya menerima penghapusan.
 */
async function idTertinggal(db: DriveExecutor, akunId: string, sumber: DriveArsipSumber): Promise<string[]> {
  const tabel = sumber === 'DOKUMEN' ? dokumenTransaksi : manualArsip
  const hasil: string[] = []
  let sesudah: string | null = null
  for (;;) {
    const rows: { id: string; sumberId: string; status: DriveArsipDokumenStatus; aktif: boolean; berubah: boolean | null }[] = await db
      .select({
        id: driveArsipDokumen.id,
        sumberId: driveArsipDokumen.sumberId,
        status: driveArsipDokumen.status,
        aktif: sql<boolean>`${driveArsipDokumen.akunId} = ${akunId}`,
        berubah: sql<boolean | null>`${tabel.updatedAt} > ${driveArsipDokumen.diperbaruiPada}`,
      })
      .from(driveArsipDokumen)
      .innerJoin(googleDriveAkun, eq(googleDriveAkun.id, driveArsipDokumen.akunId))
      .leftJoin(tabel, eq(tabel.id, driveArsipDokumen.sumberId))
      .where(and(
        eq(driveArsipDokumen.sumber, sumber),
        or(eq(driveArsipDokumen.akunId, akunId), eq(googleDriveAkun.status, 'NONAKTIF')),
        sql`NOT EXISTS (
          SELECT 1 FROM app.drive_job j
           WHERE j.target_id = ${driveArsipDokumen.id} AND j.jenis = 'SINKRON_DOKUMEN' AND j.status IN ('MENUNGGU', 'PROSES')
        )`,
        ...(sesudah ? [gt(driveArsipDokumen.id, sesudah)] : []),
      ))
      .orderBy(asc(driveArsipDokumen.id))
      .limit(500)
    if (rows.length === 0) return hasil
    sesudah = rows[rows.length - 1].id

    const keputusan = await keputusanArsip(db, sumber, rows.map(row => row.sumberId))
    for (const row of rows) {
      const { keadaan } = keputusan.get(row.sumberId)!
      if (!row.aktif && keadaan === 'BERISI') continue
      if (row.status !== STATUS_SEHARUSNYA[keadaan] || (row.berubah && keadaan === 'BERISI')) hasil.push(row.sumberId)
    }
  }
}

// ---------------------------------------------------------------------------
// Langkah 3: catatan arsip dengan isi Drive

type CatatanFolder = {
  id: string; kunci: string; indukId: string | null; nama: string; driveId: string | null; selaras: boolean
}
type CatatanFile = {
  id: string
  driveFileId: string
  namaFile: string
  md5: string | null
  selaras: boolean
  folderId: string | null
  sumber: DriveArsipSumber
  sumberId: string
}
type Catatan = { folders: CatatanFolder[]; files: CatatanFile[] }

type Temuan = {
  folderHilang: CatatanFolder[]
  fileHilang: CatatanFile[]
  folderBeda: CatatanFolder[]
  fileBeda: (CatatanFile & { isiBeda: boolean })[]
}

async function muatCatatan(db: DriveExecutor, akunId: string): Promise<Catatan> {
  const folders = await db
    .select({
      id: driveFolder.id,
      kunci: driveFolder.kunci,
      indukId: driveFolder.indukId,
      nama: driveFolder.nama,
      driveId: driveFolder.driveId,
      selaras: driveFolder.selaras,
    })
    .from(driveFolder)
    .where(eq(driveFolder.akunId, akunId))
  const files = await db
    .select({
      id: driveArsipFile.id,
      driveFileId: driveArsipFile.driveFileId,
      namaFile: driveArsipFile.namaFile,
      md5: driveArsipFile.md5,
      selaras: driveArsipFile.selaras,
      folderId: driveArsipDokumen.folderId,
      sumber: driveArsipDokumen.sumber,
      sumberId: driveArsipDokumen.sumberId,
    })
    .from(driveArsipFile)
    .innerJoin(driveArsipDokumen, eq(driveArsipDokumen.id, driveArsipFile.arsipDokumenId))
    .where(and(
      eq(driveArsipDokumen.akunId, akunId), eq(driveArsipFile.status, 'TERUNGGAH'), isNotNull(driveArsipFile.driveFileId),
    ))
  return { folders, files: files.map(file => ({ ...file, driveFileId: file.driveFileId! })) }
}

async function bandingkan(drive: DriveClient, { folders, files }: Catatan, isiDrive: ReadonlyMap<string, DriveItem>): Promise<Temuan> {
  const folderMenurutId = new Map(folders.map(folder => [folder.id, folder]))
  const sudahDicek = new Map<string, boolean>()

  // Daftar Drive bisa terlambat memuat item baru, jadi yang tidak terlihat ditanyakan langsung.
  // Isi folder yang sudah pasti hilang tidak perlu ditanyakan lagi.
  async function hilang(driveId: string, indukId: string | null): Promise<boolean> {
    if (isiDrive.has(driveId)) return false
    return await folderHilang(indukId) || !await drive.fileExists(driveId)
  }
  async function folderHilang(id: string | null): Promise<boolean> {
    const folder = id ? folderMenurutId.get(id) : undefined
    if (!folder?.driveId) return false
    const tercatat = sudahDicek.get(folder.id)
    if (tercatat !== undefined) return tercatat
    const hasil = await hilang(folder.driveId, folder.indukId)
    sudahDicek.set(folder.id, hasil)
    return hasil
  }
  const berbeda = (item: DriveItem | undefined, catatan: { nama: string; selaras: boolean; indukId: string | null }) => {
    if (!catatan.selaras) return true
    if (!item) return false
    const induk = catatan.indukId ? folderMenurutId.get(catatan.indukId) : undefined
    return item.explicitlyTrashed || item.name !== catatan.nama
      || (induk !== undefined && !(induk.driveId && item.parents.includes(induk.driveId)))
  }

  const temuan: Temuan = { folderHilang: [], fileHilang: [], folderBeda: [], fileBeda: [] }
  for (const folder of folders) {
    if (!folder.driveId) continue
    if (await folderHilang(folder.id)) temuan.folderHilang.push(folder)
    else if (berbeda(isiDrive.get(folder.driveId), folder)) temuan.folderBeda.push(folder)
  }
  for (const file of files) {
    if (await hilang(file.driveFileId, file.folderId)) {
      temuan.fileHilang.push(file)
      continue
    }
    const item = isiDrive.get(file.driveFileId)
    const isiBeda = item !== undefined && item.md5 !== null && item.md5 !== file.md5
    if (isiBeda || berbeda(item, { nama: file.namaFile, selaras: file.selaras, indukId: file.folderId })) {
      temuan.fileBeda.push({ ...file, isiBeda })
    }
  }
  return temuan
}

/**
 * Langkah 4: folder dan file yang punya izin di luar pemilik, catatan DMS, dan warisan folder
 * di atasnya. Folder akar tidak termasuk karena selalu disamakan.
 */
async function cariIzinAsing(
  db: DriveExecutor,
  drive: DriveClient,
  akunId: string,
  { folders, files }: Catatan,
  isiDrive: ReadonlyMap<string, DriveItem>,
): Promise<string[]> {
  const akar = folders.find(folder => folder.kunci === KUNCI_FOLDER_AKAR)
  if (!akar?.driveId || !isiDrive.has(akar.driveId)) return []
  const pemilik = (await drive.listPermissions(akar.driveId)).filter(izin => izin.role === 'owner').map(izin => izin.id)
  const tercatat = await db
    .select({ folderId: driveIzin.folderId, permissionId: driveIzin.permissionId })
    .from(driveIzin)
    .innerJoin(driveFolder, eq(driveFolder.id, driveIzin.folderId))
    .where(and(eq(driveFolder.akunId, akunId), isNotNull(driveIzin.permissionId)))

  const asing = (id: string, driveId: string | null) => {
    const item = driveId ? isiDrive.get(driveId) : undefined
    if (!item) return false
    const wajar = new Set([
      ...pemilik,
      ...tercatat.filter(izin => izin.folderId === id).map(izin => izin.permissionId),
      ...item.parents.flatMap(induk => isiDrive.get(induk)?.permissionIds ?? []),
    ])
    return item.permissionIds.some(izin => !wajar.has(izin))
  }
  return [
    ...folders.filter(folder => folder.id !== akar.id && asing(folder.id, folder.driveId)),
    ...files.filter(file => asing(file.id, file.driveFileId)),
  ].map(item => item.id)
}

/**
 * Temuan ditulis ke catatan dan diantrekan dalam transaksi yang sama. Setiap perubahan bersyarat
 * pada ID Drive yang tadi dibaca: baris yang sementara itu diubah handler lain dibiarkan.
 * Dengan `rem`, yang hilang tidak disentuh, begitu juga isi folder yang hilang.
 * Mengembalikan jumlah item yang dikembalikan atau diganti isinya.
 */
async function catatTemuan(
  db: DriveExecutor,
  akunId: string,
  temuan: Temuan,
  { rem, now }: { rem: boolean; now: Date },
): Promise<number> {
  const hilangIds = new Set(temuan.folderHilang.map(folder => folder.id))
  const boleh = (indukId: string | null) => !(rem && indukId && hilangIds.has(indukId))
  const folderBeda = temuan.folderBeda.filter(folder => boleh(folder.indukId))
  const fileBeda = temuan.fileBeda.filter(file => boleh(file.folderId))
  const folderHilang = rem ? [] : temuan.folderHilang
  const fileHilang = rem ? [] : temuan.fileHilang

  const kosongkanFolder = async (tx: DriveExecutor, folder: CatatanFolder) => {
    await tx
      .update(driveFolder)
      .set(catatanFolderHilang(now))
      .where(and(eq(driveFolder.id, folder.id), eq(driveFolder.driveId, folder.driveId!)))
  }

  await db.transaction(async (tx) => {
    for (const folder of folderHilang) {
      if (!dokumenDariKunci(folder.kunci)) await kosongkanFolder(tx, folder)
    }
    for (const folder of folderBeda) {
      const [ada] = await tx
        .update(driveFolder)
        .set({ selaras: false })
        .where(and(eq(driveFolder.id, folder.id), eq(driveFolder.driveId, folder.driveId!)))
        .returning({ id: driveFolder.id })
      if (ada) await enqueueDriveJob(tx, { jenis: 'SINKRON_FOLDER', akunId, targetId: folder.id, now })
    }
  })

  // Folder dokumen yang hilang dan semua masalah file dikerjakan per dokumen.
  type Dokumen = { sumber: DriveArsipSumber; sumberId: string; folder?: CatatanFolder; hilang: CatatanFile[]; beda: Temuan['fileBeda'] }
  const perDokumen = new Map<string, Dokumen>()
  const dokumen = ({ sumber, sumberId }: { sumber: DriveArsipSumber; sumberId: string }) => {
    const kunci = `${sumber}:${sumberId}`
    const ada = perDokumen.get(kunci) ?? { sumber, sumberId, hilang: [], beda: [] }
    perDokumen.set(kunci, ada)
    return ada
  }
  for (const folder of folderHilang) {
    const milik = dokumenDariKunci(folder.kunci)
    if (milik) dokumen(milik).folder = folder
  }
  for (const file of fileHilang) dokumen(file).hilang.push(file)
  for (const file of fileBeda) dokumen(file).beda.push(file)

  for (const bagian of bagiPer([...perDokumen.values()], DOKUMEN_PER_TRANSAKSI)) {
    await db.transaction(async (tx) => {
      for (const { folder, hilang, beda } of bagian) {
        if (folder) await kosongkanFolder(tx, folder)
        for (const file of hilang) {
          await tx
            .update(driveArsipFile)
            .set(CATATAN_FILE_HILANG)
            .where(and(eq(driveArsipFile.id, file.id), eq(driveArsipFile.driveFileId, file.driveFileId)))
        }
        for (const file of beda) {
          await tx
            .update(driveArsipFile)
            .set({ selaras: false, ...(file.isiBeda ? { md5: null } : {}) })
            .where(and(eq(driveArsipFile.id, file.id), eq(driveArsipFile.driveFileId, file.driveFileId)))
        }
      }
      const idDari = (sumber: DriveArsipSumber) => bagian.filter(item => item.sumber === sumber).map(item => item.sumberId)
      await tandaiDokumenBerubah(tx, {
        dokumenIds: idDari('DOKUMEN'), manualArsipIds: idDari('MANUAL_ARSIP'), prioritas: PRIORITAS_PENGISIAN, now,
      })
    })
  }
  return folderBeda.length + fileBeda.length
}

// ---------------------------------------------------------------------------
// Langkah 5: tautan

/** Shortcut yang hilang, dibuang, dipindah, atau salah tujuan ditandai perlu dibuat lagi oleh SINKRON_TAUTAN. */
async function kembalikanShortcut(
  db: DriveExecutor,
  drive: DriveClient,
  akunId: string,
  isiDrive: ReadonlyMap<string, DriveItem>,
): Promise<void> {
  const rows = await db
    .select({
      id: laporanTautanItem.id,
      shortcutDriveId: laporanTautanItem.shortcutDriveId,
      targetDriveId: laporanTautanItem.targetDriveId,
      indukDriveId: driveFolder.driveId,
    })
    .from(laporanTautanItem)
    .innerJoin(laporanTautan, eq(laporanTautan.id, laporanTautanItem.tautanId))
    .leftJoin(driveFolder, eq(driveFolder.id, laporanTautanItem.folderId))
    .where(and(
      eq(laporanTautan.driveAkunId, akunId), isNull(laporanTautan.revokedAt), eq(laporanTautanItem.status, 'SIAP'),
    ))
  const rusak: string[] = []
  for (const { id, shortcutDriveId, targetDriveId, indukDriveId } of rows) {
    const item = shortcutDriveId ? isiDrive.get(shortcutDriveId) : undefined
    const utuh = item
      ? !item.explicitlyTrashed && item.targetId === targetDriveId && indukDriveId !== null && item.parents.includes(indukDriveId)
      // Daftar Drive bisa terlambat memuat shortcut baru; isi folder yang sudah hilang tidak ditanyakan.
      : shortcutDriveId !== null && indukDriveId !== null && await drive.fileExists(shortcutDriveId)
    if (!utuh) rusak.push(id)
  }
  for (const ids of bagiPer(rusak, DOKUMEN_PER_TRANSAKSI)) {
    await db
      .update(laporanTautanItem)
      .set({ status: 'MENUNGGU' })
      .where(and(inArray(laporanTautanItem.id, ids), eq(laporanTautanItem.status, 'SIAP')))
  }
}

/**
 * Tautan tanpa job yang belum beres: gagal, terputus di tengah, perlu dibuat ulang, atau foldernya
 * belum terhapus (juga di akun NONAKTIF), serta tautan berkas yang isinya tertinggal. Tautan versi lama
 * tidak punya item dan tidak disentuh.
 */
async function antrekanTautanTertinggal(db: DriveExecutor, akunId: string, now: Date): Promise<void> {
  const tanpaJob = sql`(t.berkas_id IS NOT NULL OR EXISTS (SELECT 1 FROM app.laporan_tautan_item i WHERE i.tautan_id = t.id))
    AND NOT EXISTS (
      SELECT 1 FROM app.drive_job j
       WHERE j.target_id = t.id AND j.jenis IN ('SINKRON_TAUTAN', 'HAPUS_TAUTAN') AND j.status IN ('MENUNGGU', 'PROSES')
    )`
  await db.transaction(async (tx) => {
    const { rows: sinkron } = await tx.execute<{ id: string }>(sql`
      SELECT t.id
        FROM app.laporan_tautan t
        LEFT JOIN app.drive_folder f ON f.akun_id = t.drive_akun_id AND f.kunci = 'TAUTAN:' || t.id
       WHERE t.akses = 'DRIVE' AND t.revoked_at IS NULL AND t.drive_akun_id = ${akunId} AND ${tanpaJob}
         AND (t.drive_status <> 'SIAP' OR f.drive_id IS NULL OR f.url IS DISTINCT FROM t.drive_folder_url
           OR EXISTS (SELECT 1 FROM ${ISI_BERKAS_BELUM_MASUK})
           OR EXISTS (
             SELECT 1 FROM app.laporan_tautan_item i
               JOIN app.drive_arsip_dokumen a ON a.id = i.arsip_dokumen_id
               LEFT JOIN app.drive_folder d ON d.id = a.folder_id
              WHERE i.tautan_id = t.id
                AND (i.status = 'MENUNGGU' OR (i.status = 'SIAP' AND i.target_drive_id IS DISTINCT FROM d.drive_id))))
       ORDER BY t.id FOR UPDATE OF t
    `)
    for (const { id } of sinkron) {
      await tx.update(laporanTautan).set({ driveStatus: 'MENUNGGU' })
        .where(and(eq(laporanTautan.id, id), eq(laporanTautan.driveStatus, 'GAGAL')))
      await enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId, targetId: id, now })
    }
    const { rows: hapus } = await tx.execute<{ id: string; akun_id: string }>(sql`
      SELECT t.id, t.drive_akun_id AS akun_id
        FROM app.laporan_tautan t
        JOIN app.google_drive_akun k ON k.id = t.drive_akun_id AND k.status <> 'DIPUTUS'
       WHERE t.drive_status = 'MENGHAPUS' AND ${tanpaJob}
       ORDER BY t.id
    `)
    for (const { id, akun_id: milik } of hapus) {
      await enqueueDriveJob(tx, { jenis: 'HAPUS_TAUTAN', akunId: milik, targetId: id, now })
    }
  })
}
