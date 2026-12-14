import { createFileRoute } from '@tanstack/react-router'
import { and, desc, eq, gte, inArray, isNotNull, lte, notInArray, or } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '#/db/client'
import { berkasArsipItem } from '#/db/schema/arsip'
import { users } from '#/db/schema/auth'
import { dokumenTransaksi } from '#/db/schema/dokumen'
import {
  masterDetailPermintaan,
  masterFungsi,
  masterJenisPermintaan,
  masterKategoriPermintaan,
  masterKegiatan,
  masterKomponen,
} from '#/db/schema/master'
import {
  getLocalServerSession,
  hasAnyLocalRole,
} from '#/lib/auth/local-server-auth'
import { ARCHIVE_SOURCE_TYPE } from '#/lib/constants/archive-status'
import { DOC_STATUS, DOKUMEN_JALUR_VALUES, type DokumenJalur } from '#/lib/constants/document-status'
import { ROLES } from '#/lib/constants/roles'
import { namaLeafDokumen } from '#/lib/dokumen/nama-leaf'
import { ambilKegiatanDipimpin, bisaBukaLaporanKinerja } from '#/lib/laporan/hak-laporan-kinerja'
import {
  isManualArsipDestroyed,
  listManualRealisasiRows,
  loadDestroyedArchiveIds,
  tahunFromManualTanggal,
} from '#/lib/laporan/manual-realisasi'

// Dokumen material yang final (COMPLETED) dihitung sebagai realisasi — wajib
// mengisi Komponen saat submit (lihat lib/schemas/dokumen.ts); dokumen lama
// dari sebelum kolom Komponen ada dan tidak punya komponen_id dianggap data
// yatim, bukan realisasi yang bisa dipertanggungjawabkan, jadi ikut dibuang
// (lihat isNotNull(komponenId) di bawah). Dokumen non-material (TERSIMPAN)
// tidak pernah punya nominal realisasi — hanya disertakan saat
// ?scope=laporan_kinerja diminta oleh halaman Laporan Kinerja. Scope itu
// diizinkan menurut bisaBukaLaporanKinerja (PJ Kinerja, Kepala Sub Bagian Umum,
// dan PJ Kegiatan; 403 untuk PPK/PPSPM). Monitoring Realisasi (PPK/PPSPM) hanya
// melihat dokumen material COMPLETED.
const ALL_LAPORAN_KINERJA_STATUSES = [
  DOC_STATUS.COMPLETED,
  DOC_STATUS.TERSIMPAN,
] as const

const LAPORAN_KINERJA_LIMIT = 2000

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

// T-5 / D-26: dokumen manual KSBU ("Penambahan Dokumen", arsip.manual_arsip)
// tidak pernah melewati alur SUBMIT/APPROVE, jadi tidak punya `status` FSM.
// Ia dianggap terealisasi sejak diarsipkan (selalu langsung masuk berkas —
// lihat addManualDocumentToOpenBerkas di manual-arsip.ts), sehingga dipetakan
// ke status 'COMPLETED' yang sudah ada. `sumber` membedakannya di UI supaya
// PPK/PPSPM tidak salah kira dokumen itu melalui persetujuan mereka.
const LAPORAN_KINERJA_SUMBER = ['WORKFLOW', 'MANUAL'] as const

const laporanKinerjaRowSchema = z.object({
  id: z.string(),
  judul: z.string(),
  status: z.enum(ALL_LAPORAN_KINERJA_STATUSES),
  sumber: z.enum(LAPORAN_KINERJA_SUMBER),
  /** Asal dokumen alur (pengajuan pegawai atau tambahan PJ Kegiatan); `null` untuk dokumen manual. */
  jalur: z.enum(DOKUMEN_JALUR_VALUES).nullable(),
  fungsi_nama: z.string().nullable(),
  kegiatan_nama: z.string().nullable(),
  komponen_id: z.string().nullable(),
  komponen_nama: z.string().nullable(),
  jenis_permintaan_id: z.string().nullable(),
  kategori_permintaan_id: z.string().nullable(),
  detail_permintaan_id: z.string().nullable(),
  /** Nama paling rinci (namaLeafDokumen), dipakai pencarian daftar dokumen. */
  leaf_node_nama: z.string().nullable(),
  tahun: z.number(),
  tanggal: z.string(),
  pengaju_id: z.string().nullable(),
  pengaju_nama: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  nominal_realisasi: z.number().nullable(),
  is_diberkaskan: z.boolean(),
  /** D-30: badge "File Dibersihkan" (pembersihan non-material atau pemusnahan berkas). */
  lampiran_dibersihkan_at: z.string().nullable(),
  lampiran_dibersihkan_alasan: z.string().nullable(),
  /** D-29: berkasnya DIMUSNAHKAN — hanya muncul di scope=laporan_kinerja; nominal tidak dihitung. */
  berkas_dimusnahkan: z.boolean(),
})

const laporanKinerjaResponseSchema = z.object({
  dokumen: z.array(laporanKinerjaRowSchema),
  meta: z.object({
    limit: z.number(),
    count: z.number(),
    truncated: z.boolean(),
    final_statuses: z.array(z.enum(ALL_LAPORAN_KINERJA_STATUSES)),
    tahun_tersedia: z.array(z.number()),
    /** Pengguna memimpin minimal satu kegiatan, jadi saringan `kegiatan=saya` berguna baginya. */
    pj_kegiatan: z.boolean(),
  }),
})

type UserDisplayFields = {
  displayName: string | null
  namaLengkap: string | null
  username: string | null
}

function normalizeNumericValue(value: string | number | null): number | null {
  if (value === null) return null
  if (typeof value === 'number') return value

  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function displayUserName(user: UserDisplayFields): string {
  return user.displayName
    ?? user.namaLengkap
    ?? user.username
    ?? 'Unknown'
}

function isoDateString(value: Date | string | null): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  return ''
}

export const Route = createFileRoute('/api/laporan/kinerja')({
  ssr: false,
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const session = await getLocalServerSession(request)

        if (!session) {
          return Response.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const url = new URL(request.url)
        const startDateParam = url.searchParams.get('start_date')
        const endDateParam = url.searchParams.get('end_date')
        const kegiatanParam = url.searchParams.get('kegiatan')
        const includeNonMaterial = url.searchParams.get('scope') === 'laporan_kinerja'

        try {
          // PPK/PPSPM only get the material-only Monitoring Realisasi view.
          const diizinkan = includeNonMaterial
            ? await bisaBukaLaporanKinerja(session)
            : hasAnyLocalRole(session, [ROLES.PENANGGUNG_JAWAB_KINERJA, ROLES.PPK, ROLES.PPSPM])
          if (!diizinkan) return Response.json({ error: 'Forbidden' }, { status: 403 })
        } catch {
          console.error('[laporan/kinerja] GET access check failed')
          return Response.json({ error: 'Gagal mengambil data' }, { status: 500 })
        }

        if (kegiatanParam !== null && kegiatanParam !== 'saya') {
          return Response.json({ error: 'Parameter kegiatan tidak valid' }, { status: 400 })
        }

        if (startDateParam && !ISO_DATE_PATTERN.test(startDateParam)) {
          return Response.json({ error: 'Parameter periode tidak valid' }, { status: 400 })
        }

        if (endDateParam && !ISO_DATE_PATTERN.test(endDateParam)) {
          return Response.json({ error: 'Parameter periode tidak valid' }, { status: 400 })
        }

        try {
          // "Kegiatan yang saya pimpin" disaring di sini, bukan di klien, supaya batas
          // baris di bawah tidak memotong kegiatan yang dipimpin. Pengguna yang bukan
          // PJ Kegiatan mendapat daftar kosong (inArray dengan nol nilai).
          const kegiatanDipimpin = includeNonMaterial ? await ambilKegiatanDipimpin(session.user.id) : []
          const kegiatanIds = includeNonMaterial && kegiatanParam === 'saya' ? kegiatanDipimpin : undefined

          // Dokumen (alur maupun tambahan KSBU) yang ikut dalam berkas arsip
          // yang sudah DIMUSNAHKAN tidak lagi dihitung sebagai realisasi —
          // otoritas "dimusnahkan" ada pada join berkas_arsip_item → berkas_arsip
          // (loadDestroyedArchiveIds), sama seperti guard akses lampiran di
          // document-file-access.ts.
          //   - Nominal Realisasi (PPK/PPSPM): dokumen itu tidak ditampilkan.
          //   - Laporan Kinerja (scope=laporan_kinerja, D-29): tetap ditampilkan
          //     dengan `berkas_dimusnahkan: true` — metadata sengaja tidak
          //     dihapus, hanya lampirannya — dan klien tidak menjumlahkan
          //     nominalnya (totalNominal di monitoring-rows.ts).
          const destroyed = await loadDestroyedArchiveIds()
          const destroyedDocumentIds = destroyed.dokumenIds
          const destroyedDocumentIdSet = new Set(destroyedDocumentIds)
          const destroyedManualArsipIdSet = new Set(destroyed.manualArsipIds)
          const hideDestroyed = !includeNonMaterial

          // "Diberkaskan" adalah metadata tambahan (dokumen sudah ditempel ke
          // berkas_arsip_item), bukan status FSM — dokumen TERSIMPAN tidak
          // pernah bisa masuk sini (klasifikasi mensyaratkan status COMPLETED).
          const berkasedRows = await db
            .select({ dokumenId: berkasArsipItem.dokumenId })
            .from(berkasArsipItem)
            .where(eq(berkasArsipItem.sourceType, ARCHIVE_SOURCE_TYPE.WORKFLOW))

          const berkasedDocumentIds = new Set(
            berkasedRows
              .map((row) => row.dokumenId)
              .filter((id): id is string => id !== null),
          )

          const materialFilter = and(
            eq(dokumenTransaksi.isNonMaterial, false),
            isNotNull(dokumenTransaksi.komponenId),
            eq(dokumenTransaksi.status, DOC_STATUS.COMPLETED),
          )

          const scopeFilter = and(
            includeNonMaterial
              ? or(
                  materialFilter,
                  // D-29: termasuk non-material yang lampirannya sudah
                  // dibersihkan — metadatanya sengaja disimpan; lampirannya
                  // dijawab 410 oleh rute file. Tidak bernominal.
                  and(
                    eq(dokumenTransaksi.isNonMaterial, true),
                    eq(dokumenTransaksi.status, DOC_STATUS.TERSIMPAN),
                  ),
                )
              : materialFilter,
            kegiatanIds ? inArray(dokumenTransaksi.kegiatanJenisId, kegiatanIds) : undefined,
            hideDestroyed && destroyedDocumentIds.length > 0
              ? notInArray(dokumenTransaksi.id, destroyedDocumentIds)
              : undefined,
          )

          const rows = await db
            .select({
              id: dokumenTransaksi.id,
              judul: dokumenTransaksi.judul,
              status: dokumenTransaksi.status,
              jalur: dokumenTransaksi.jalur,
              fungsi_nama: masterFungsi.nama,
              kegiatan_nama: masterKegiatan.nama,
              komponen_id: dokumenTransaksi.komponenId,
              komponen_nama: masterKomponen.nama,
              jenis_permintaan_id: dokumenTransaksi.jenisPermintaanId,
              kategori_permintaan_id: dokumenTransaksi.kategoriPermintaanId,
              detail_permintaan_id: dokumenTransaksi.detailPermintaanId,
              jenis_permintaan_nama: masterJenisPermintaan.nama,
              kategori_permintaan_nama: masterKategoriPermintaan.nama,
              detail_permintaan_nama: masterDetailPermintaan.nama,
              nama_dokumen: dokumenTransaksi.namaDokumen,
              is_non_material: dokumenTransaksi.isNonMaterial,
              tahun: dokumenTransaksi.tahun,
              tanggal: dokumenTransaksi.tanggal,
              pengaju_id: dokumenTransaksi.createdBy,
              created_at: dokumenTransaksi.createdAt,
              updated_at: dokumenTransaksi.updatedAt,
              nominal_realisasi: dokumenTransaksi.nominalRealisasi,
              lampiran_dibersihkan_at: dokumenTransaksi.lampiranDibersihkanAt,
              lampiran_dibersihkan_alasan: dokumenTransaksi.lampiranDibersihkanAlasan,
              pengaju_display_name: users.displayName,
              pengaju_nama_lengkap: users.namaLengkap,
              pengaju_username: users.username,
            })
            .from(dokumenTransaksi)
            .leftJoin(masterFungsi, eq(dokumenTransaksi.fungsiId, masterFungsi.id))
            .leftJoin(masterKegiatan, eq(dokumenTransaksi.kegiatanJenisId, masterKegiatan.id))
            .leftJoin(masterKomponen, eq(dokumenTransaksi.komponenId, masterKomponen.id))
            .leftJoin(masterJenisPermintaan, eq(dokumenTransaksi.jenisPermintaanId, masterJenisPermintaan.id))
            .leftJoin(masterKategoriPermintaan, eq(dokumenTransaksi.kategoriPermintaanId, masterKategoriPermintaan.id))
            .leftJoin(masterDetailPermintaan, eq(dokumenTransaksi.detailPermintaanId, masterDetailPermintaan.id))
            .leftJoin(users, eq(dokumenTransaksi.createdBy, users.id))
            .where(and(
              scopeFilter,
              startDateParam ? gte(dokumenTransaksi.tanggal, startDateParam) : undefined,
              endDateParam ? lte(dokumenTransaksi.tanggal, endDateParam) : undefined,
            ))
            .orderBy(desc(dokumenTransaksi.updatedAt))
            .limit(LAPORAN_KINERJA_LIMIT)

          const tahunRows = await db
            .selectDistinct({ tahun: dokumenTransaksi.tahun })
            .from(dokumenTransaksi)
            .where(scopeFilter)
            .orderBy(desc(dokumenTransaksi.tahun))

          // T-5 / D-26: dokumen manual KSBU ikut dihitung sebagai realisasi,
          // baik di Monitoring Nominal Realisasi (PPK/PPSPM) maupun di Laporan
          // Kinerja PJ Kinerja (scope=laporan_kinerja). Detailnya dibuka lewat
          // KinerjaDocumentMetadataDialog (hanya field baris ini sendiri),
          // bukan DokumenDetailDialog — /api/dokumen/$id tidak ada untuk
          // manual_arsip; view memilih dialog berdasarkan `sumber`.
          // "tahun" dipakai dari `tanggal` milik manual_arsip sendiri (bukan
          // tahun_anggaran berkas yang menaunginya) — konsisten dengan makna
          // `tahun` pada dokumen_transaksi: tahun milik dokumennya sendiri,
          // independen dari tahun anggaran berkas (Q5). Dokumen manual yang
          // berkasnya DIMUSNAHKAN mengikuti aturan dokumen alur di atas
          // (D-28/D-29).
          const manualRows = await listManualRealisasiRows({
            kegiatanIds,
            startDate: startDateParam,
            endDate: endDateParam,
            destroyed: hideDestroyed ? 'exclude' : 'include',
            destroyedManualArsipIds: destroyed.manualArsipIds,
          })

          type CombinedRow = z.input<typeof laporanKinerjaRowSchema>

          const workflowCombined: CombinedRow[] = rows.map((row) => ({
            id: row.id,
            judul: row.judul,
            status: row.status as 'COMPLETED' | 'TERSIMPAN',
            sumber: 'WORKFLOW',
            jalur: row.jalur as DokumenJalur,
            fungsi_nama: row.fungsi_nama,
            kegiatan_nama: row.kegiatan_nama,
            komponen_id: row.komponen_id,
            komponen_nama: row.komponen_nama,
            jenis_permintaan_id: row.jenis_permintaan_id ?? null,
            kategori_permintaan_id: row.kategori_permintaan_id ?? null,
            detail_permintaan_id: row.detail_permintaan_id ?? null,
            leaf_node_nama: namaLeafDokumen(row),
            tahun: row.tahun,
            tanggal: row.tanggal,
            pengaju_id: row.pengaju_id ?? null,
            pengaju_nama: displayUserName({
              displayName: row.pengaju_display_name,
              namaLengkap: row.pengaju_nama_lengkap,
              username: row.pengaju_username,
            }),
            created_at: isoDateString(row.created_at),
            updated_at: isoDateString(row.updated_at),
            nominal_realisasi: normalizeNumericValue(row.nominal_realisasi),
            is_diberkaskan: berkasedDocumentIds.has(row.id),
            lampiran_dibersihkan_at: row.lampiran_dibersihkan_at ? isoDateString(row.lampiran_dibersihkan_at) : null,
            lampiran_dibersihkan_alasan: row.lampiran_dibersihkan_alasan ?? null,
            berkas_dimusnahkan: destroyedDocumentIdSet.has(row.id),
          }))

          const manualCombined: CombinedRow[] = manualRows.map((row) => ({
            id: row.id,
            judul: row.judul,
            status: DOC_STATUS.COMPLETED,
            sumber: 'MANUAL',
            jalur: null,
            fungsi_nama: row.fungsi_nama,
            kegiatan_nama: row.kegiatan_nama,
            komponen_id: row.komponen_id,
            komponen_nama: row.komponen_nama,
            jenis_permintaan_id: null,
            kategori_permintaan_id: null,
            detail_permintaan_id: null,
            leaf_node_nama: row.komponen_nama ?? row.kegiatan_nama,
            tahun: tahunFromManualTanggal(row.tanggal),
            tanggal: row.tanggal,
            pengaju_id: row.pengaju_id ?? null,
            pengaju_nama: displayUserName({
              displayName: row.pengaju_display_name,
              namaLengkap: row.pengaju_nama_lengkap,
              username: row.pengaju_username,
            }),
            created_at: isoDateString(row.created_at),
            updated_at: isoDateString(row.updated_at),
            nominal_realisasi: normalizeNumericValue(row.nominal_realisasi),
            // Menambahkan manual_arsip selalu langsung menempelkannya ke
            // berkas terbuka (addManualDocumentToOpenBerkas) — tidak pernah
            // "belum diberkaskan" seperti dokumen alur biasa.
            is_diberkaskan: true,
            // Dokumen manual tidak punya penanda pembersihan per dokumen; bila
            // berkasnya dimusnahkan, berkas_dimusnahkan yang menandainya.
            lampiran_dibersihkan_at: null,
            lampiran_dibersihkan_alasan: null,
            berkas_dimusnahkan: isManualArsipDestroyed(row, destroyedManualArsipIdSet),
          }))

          const combinedBeforeLimit = [...workflowCombined, ...manualCombined]
            .sort((a, b) => (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0))

          const truncated = rows.length === LAPORAN_KINERJA_LIMIT
            || combinedBeforeLimit.length > LAPORAN_KINERJA_LIMIT
          const finalRows = combinedBeforeLimit.slice(0, LAPORAN_KINERJA_LIMIT)

          const manualTahun = new Set(manualCombined.map((row) => row.tahun))
          const tahunTersedia = Array.from(new Set([
            ...tahunRows.map((row) => row.tahun),
            ...manualTahun,
          ])).sort((a, b) => b - a)

          const response = laporanKinerjaResponseSchema.parse({
            dokumen: finalRows,
            meta: {
              limit: LAPORAN_KINERJA_LIMIT,
              count: finalRows.length,
              truncated,
              final_statuses: includeNonMaterial
                ? [...ALL_LAPORAN_KINERJA_STATUSES]
                : [DOC_STATUS.COMPLETED],
              tahun_tersedia: tahunTersedia,
              pj_kegiatan: kegiatanDipimpin.length > 0,
            },
          })

          return Response.json(response)
        } catch {
          console.error('[laporan/kinerja] GET local query failed')
          return Response.json({ error: 'Gagal mengambil data' }, { status: 500 })
        }
      },
    },
  },
})
