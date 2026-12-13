// Server-only module. Do not import from client components.
// Daftar dokumen jalur KETUA_TIM untuk PPK dan PPSPM: yang sudah Selesai (bisa
// dikembalikan) dan yang sedang direvisi PJ Kegiatan.
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '#/db/client'
import { users } from '#/db/schema/auth'
import { berkasArsipItem } from '#/db/schema/arsip'
import { dokumenTransaksi, logAktivitas } from '#/db/schema/dokumen'
import { masterFungsi, masterKegiatan, masterKomponen } from '#/db/schema/master'
import { getLocalServerSession, hasLocalRole } from '#/lib/auth/local-server-auth'
import { DOC_STATUS, DOKUMEN_JALUR } from '#/lib/constants/document-status'
import type { RoleName } from '#/lib/constants/roles'
import { resolveAksiRole } from '#/lib/dokumen/aksi-labels'
import { AKSI_KEMBALIKAN_KETUA_TIM, type PeranPengembali } from '#/lib/dokumen/kembalikan-ketua-tim'

/** Dokumen jalur ini selesai saat ditambahkan atau dikirim ulang, bukan saat PPSPM menyetujui. */
export const AKSI_SELESAI_KETUA_TIM = ['TAMBAH_KETUA_TIM', 'RESUBMIT_KETUA_TIM']

const tabSchema = z.enum(['selesai', 'dikembalikan'])
export type TabDokumenKetuaTim = z.infer<typeof tabSchema>

type Database = Pick<typeof db, 'select'>

export type PengembalianTerakhir = {
  nama: string
  peran: RoleName | null
  waktu: Date
  catatan: string | null
}

/**
 * Pengembalian terakhir per dokumen, dibaca dari log: `revision_target` dokumen
 * jalur ini selalu USER, jadi tidak bisa menunjukkan siapa yang mengembalikan.
 */
export async function ambilPengembalianTerakhir(
  dokumenIds: readonly string[],
  database: Database = db,
): Promise<Map<string, PengembalianTerakhir>> {
  const hasil = new Map<string, PengembalianTerakhir>()
  if (dokumenIds.length === 0) return hasil

  const logs = await database
    .select({
      dokumenId: logAktivitas.dokumenId,
      userId: logAktivitas.userId,
      aksi: logAktivitas.aksi,
      catatan: logAktivitas.catatan,
      waktu: logAktivitas.timestamp,
      displayName: users.displayName,
      namaLengkap: users.namaLengkap,
      username: users.username,
    })
    .from(logAktivitas)
    .innerJoin(users, eq(users.id, logAktivitas.userId))
    .where(and(
      inArray(logAktivitas.dokumenId, [...dokumenIds]),
      inArray(logAktivitas.aksi, Object.values(AKSI_KEMBALIKAN_KETUA_TIM)),
    ))
    .orderBy(asc(logAktivitas.timestamp))

  // Urut menaik: baris terakhir menimpa yang lebih lama.
  for (const log of logs) {
    hasil.set(log.dokumenId, {
      nama: log.displayName ?? log.namaLengkap ?? log.username,
      peran: resolveAksiRole(log.aksi, { actorId: log.userId, dokumenCreatedBy: '' }),
      waktu: log.waktu,
      catatan: log.catatan,
    })
  }
  return hasil
}

/** Isian tambahan halaman detail PPK, PPSPM, dan Kepala Sub Bagian Umum untuk jalur KETUA_TIM. */
export async function ambilDetailKetuaTim(dokumenId: string, database: Database = db) {
  const [dok] = await database
    .select({
      item_berkas_id: berkasArsipItem.id,
      displayName: users.displayName,
      namaLengkap: users.namaLengkap,
      username: users.username,
    })
    .from(dokumenTransaksi)
    .innerJoin(users, eq(users.id, dokumenTransaksi.createdBy))
    .leftJoin(berkasArsipItem, eq(berkasArsipItem.dokumenId, dokumenTransaksi.id))
    .where(eq(dokumenTransaksi.id, dokumenId))
    .limit(1)
  const [selesai] = await database
    .select({ waktu: logAktivitas.timestamp })
    .from(logAktivitas)
    .where(and(eq(logAktivitas.dokumenId, dokumenId), inArray(logAktivitas.aksi, AKSI_SELESAI_KETUA_TIM)))
    .orderBy(desc(logAktivitas.timestamp))
    .limit(1)
  const pengembalian = await ambilPengembalianTerakhir([dokumenId], database)

  return {
    ditambahkan_oleh: dok?.displayName ?? dok?.namaLengkap ?? dok?.username,
    sudah_diklasifikasikan: Boolean(dok?.item_berkas_id),
    selesai_at: selesai?.waktu ?? null,
    pengembalian: pengembalian.get(dokumenId) ?? null,
  }
}

export async function daftarDokumenKetuaTim(tab: TabDokumenKetuaTim, database: Database = db) {
  const rows = await database
    .select({
      id: dokumenTransaksi.id,
      judul: dokumenTransaksi.judul,
      fungsi_nama: masterFungsi.nama,
      kegiatan_nama: masterKegiatan.nama,
      komponen_nama: masterKomponen.nama,
      tahun: dokumenTransaksi.tahun,
      tanggal: dokumenTransaksi.tanggal,
      nominal_realisasi: dokumenTransaksi.nominalRealisasi,
      keterangan: dokumenTransaksi.keteranganDetail,
      created_at: dokumenTransaksi.createdAt,
      updated_at: dokumenTransaksi.updatedAt,
      item_berkas_id: berkasArsipItem.id,
      displayName: users.displayName,
      namaLengkap: users.namaLengkap,
      username: users.username,
    })
    .from(dokumenTransaksi)
    .innerJoin(users, eq(users.id, dokumenTransaksi.createdBy))
    .innerJoin(masterFungsi, eq(masterFungsi.id, dokumenTransaksi.fungsiId))
    .innerJoin(masterKegiatan, eq(masterKegiatan.id, dokumenTransaksi.kegiatanJenisId))
    .innerJoin(masterKomponen, eq(masterKomponen.id, dokumenTransaksi.komponenId))
    .leftJoin(berkasArsipItem, eq(berkasArsipItem.dokumenId, dokumenTransaksi.id))
    .where(and(
      eq(dokumenTransaksi.jalur, DOKUMEN_JALUR.KETUA_TIM),
      eq(dokumenTransaksi.status, tab === 'selesai' ? DOC_STATUS.COMPLETED : DOC_STATUS.NEED_REVISION),
    ))
    .orderBy(desc(dokumenTransaksi.updatedAt))

  const pengembalian = tab === 'dikembalikan'
    ? await ambilPengembalianTerakhir(rows.map((row) => row.id), database)
    : new Map<string, PengembalianTerakhir>()

  return rows.map(({ item_berkas_id, displayName, namaLengkap, username, nominal_realisasi, ...row }) => ({
    ...row,
    nominal_realisasi: Number(nominal_realisasi ?? 0),
    ditambahkan_oleh: displayName ?? namaLengkap ?? username,
    sudah_diklasifikasikan: item_berkas_id !== null,
    pengembalian: pengembalian.get(row.id) ?? null,
  }))
}

/** Handler `GET .../dokumen-ketua-tim?tab=selesai|dikembalikan` untuk PPK atau PPSPM. */
export function buatHandlerDaftarKetuaTim(peran: Exclude<PeranPengembali, 'KEPALA_SUB_BAGIAN_UMUM'>) {
  return async ({ request }: { request: Request }): Promise<Response> => {
    const session = await getLocalServerSession(request)
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasLocalRole(session, peran)) return Response.json({ error: 'Akses ditolak' }, { status: 403 })

    const tab = tabSchema.safeParse(new URL(request.url).searchParams.get('tab') ?? 'selesai')
    if (!tab.success) return Response.json({ error: 'Tab tidak dikenal' }, { status: 400 })

    try {
      return Response.json({ dokumen: await daftarDokumenKetuaTim(tab.data) })
    } catch (err) {
      console.error('[API/dokumen-ketua-tim] error:', err)
      return Response.json({ error: 'Gagal mengambil data' }, { status: 500 })
    }
  }
}
