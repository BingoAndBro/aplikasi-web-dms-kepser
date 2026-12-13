import path from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const ADMIN_ID = '22222222-2222-4222-8222-222222222222'
const MANUAL_ARSIP_ID = '33333333-3333-4333-8333-333333333333'
const FUNGSI_ID = '44444444-4444-4444-8444-444444444444'
const KEGIATAN_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const KOMPONEN_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const KLASIFIKASI_ID = '55555555-5555-4555-8555-555555555555'
const ATTACHMENT_ID = '77777777-7777-4777-8777-777777777777'
const BERKAS_ID = '88888888-8888-4888-8888-888888888888'
const BERKAS_ITEM_ID = '99999999-9999-4999-8999-999999999999'
const ATTACHMENT_LOGICAL_PATH = 'manual-arsip/test-user/test-arsip/test.pdf'
const TEST_STORAGE_ROOT = path.resolve('.tmp', 'manual-arsip-route-storage')
const TEST_FILE_CONTENT = '%PDF-1.4 manual archive test file'
const ORIGINAL_STORAGE_ROOT = process.env.DMS_LOCAL_STORAGE_ROOT
// Lampiran is required on create (≥1); the POST tests upload this one to the
// pending area first, like the Penambahan Dokumen form does.
const DEFAULT_PENDING_ATTACHMENT = `${USER_ID}/dddddddd-dddd-4ddd-8ddd-dddddddddddd_1778064971566_lampiran_uji.pdf`

const mocks = vi.hoisted(() => ({
  getLocalServerSession: vi.fn(),
  dbSelect: vi.fn(),
  dbInsert: vi.fn(),
  dbUpdate: vi.fn(),
  dbTransaction: vi.fn(),
  insertValues: vi.fn(),
  updateSet: vi.fn(),
  txSelect: vi.fn(),
  txInsert: vi.fn(),
  txInsertValues: vi.fn(),
  txInsertOnConflictDoNothing: vi.fn(),
  txUpdate: vi.fn(),
  txUpdateSet: vi.fn(),
  txWhere: vi.fn(),
}))

vi.mock('#/lib/auth/local-server-auth', () => ({
  getLocalServerSession: mocks.getLocalServerSession,
  hasLocalRole: (session: { roles: string[] }, role: string) => session.roles.includes(role),
  hasAnyLocalRole: (session: { roles: string[] }, roles: string[]) =>
    roles.some((role) => session.roles.includes(role)),
}))

vi.mock('#/lib/google-drive/tandai-perubahan', () => ({ tandaiDokumenBerubah: vi.fn() }))
vi.mock('#/lib/google-drive/runner', () => ({ triggerDriveRunner: vi.fn() }))
vi.mock('#/db/client', () => ({
  db: {
    select: mocks.dbSelect,
    insert: mocks.dbInsert,
    update: mocks.dbUpdate,
    transaction: mocks.dbTransaction,
  },
}))

import { Route as ManualArsipIndexRoute } from '#/routes/api/kasubag/manual-arsip/index'
import { Route as ManualArsipDetailRoute } from '#/routes/api/kasubag/manual-arsip/$id'
import { Route as ManualArsipAttachmentPreviewRoute } from '#/routes/api/kasubag/manual-arsip/$id/attachments/$attachmentId/preview'
import { Route as ManualArsipAttachmentDownloadRoute } from '#/routes/api/kasubag/manual-arsip/$id/attachments/$attachmentId/download'
import { calculateManualArchiveRetentionDates } from '#/lib/archive/retention'

type RouteGetHandler = (args: { request: Request; params?: Record<string, string> }) => Promise<Response>
type RoutePostHandler = (args: { request: Request; params?: Record<string, string> }) => Promise<Response>
type RoutePatchHandler = (args: { request: Request; params?: Record<string, string> }) => Promise<Response>

const indexHandlers = (ManualArsipIndexRoute as unknown as {
  options: { server: { handlers: { GET: RouteGetHandler; POST: RoutePostHandler } } }
}).options.server.handlers

const detailHandlers = (ManualArsipDetailRoute as unknown as {
  options: { server: { handlers: { GET: RouteGetHandler; PATCH: RoutePatchHandler } } }
}).options.server.handlers

const detailGetHandler = detailHandlers.GET
const detailPatchHandler = detailHandlers.PATCH

const attachmentPreviewGetHandler = (ManualArsipAttachmentPreviewRoute as unknown as {
  options: { server: { handlers: { GET: RouteGetHandler } } }
}).options.server.handlers.GET

const attachmentDownloadGetHandler = (ManualArsipAttachmentDownloadRoute as unknown as {
  options: { server: { handlers: { GET: RouteGetHandler } } }
}).options.server.handlers.GET

describe('manual archive retention helper', () => {
  it('calculates date-only retention periods from archive date and labels', () => {
    expect(calculateManualArchiveRetentionDates({
      tanggalDiarsipkan: '2026-05-24',
      retensiAktif: '1 Tahun',
      retensiInaktif: '3 Tahun',
    })).toEqual({
      masaAktifBerakhir: '2027-05-24',
      masaInaktifBerakhir: '2030-05-24',
    })
  })

  it('uses a transitional sentinel for Permanen retention labels', () => {
    expect(calculateManualArchiveRetentionDates({
      tanggalDiarsipkan: '2026-05-24',
      retensiAktif: 'Permanen',
      retensiInaktif: '1 Tahun',
    })).toEqual({
      masaAktifBerakhir: '9999-12-31',
      masaInaktifBerakhir: '9999-12-31',
    })

    expect(calculateManualArchiveRetentionDates({
      tanggalDiarsipkan: '2026-05-24',
      retensiAktif: '1 Tahun',
      retensiInaktif: 'Permanen',
    })).toEqual({
      masaAktifBerakhir: '2027-05-24',
      masaInaktifBerakhir: '9999-12-31',
    })
  })

  it('clamps leap-day calendar-year additions to the last valid day of February', () => {
    expect(calculateManualArchiveRetentionDates({
      tanggalDiarsipkan: '2024-02-29',
      retensiAktif: '1 Tahun',
      retensiInaktif: '1 Tahun',
    })).toEqual({
      masaAktifBerakhir: '2025-02-28',
      masaInaktifBerakhir: '2026-02-28',
    })
  })

  it('rejects invalid date-only input before calculating retention dates', () => {
    expect(() => calculateManualArchiveRetentionDates({
      tanggalDiarsipkan: '2026-02-31',
      retensiAktif: '1 Tahun',
      retensiInaktif: '1 Tahun',
    })).toThrow('Tanggal harus valid dengan format YYYY-MM-DD')
  })
})

describe('manual arsip API foundation routes', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.getLocalServerSession.mockResolvedValue(createSession(['KEPALA_SUB_BAGIAN_UMUM'], USER_ID))
    process.env.DMS_LOCAL_STORAGE_ROOT = TEST_STORAGE_ROOT
    await rm(TEST_STORAGE_ROOT, { force: true, recursive: true })
    const pendingPath = path.join(TEST_STORAGE_ROOT, ...DEFAULT_PENDING_ATTACHMENT.split('/'))
    await mkdir(path.dirname(pendingPath), { recursive: true })
    await writeFile(pendingPath, TEST_FILE_CONTENT)
  })

  afterEach(async () => {
    if (ORIGINAL_STORAGE_ROOT === undefined) {
      delete process.env.DMS_LOCAL_STORAGE_ROOT
    } else {
      process.env.DMS_LOCAL_STORAGE_ROOT = ORIGINAL_STORAGE_ROOT
    }
    await rm(TEST_STORAGE_ROOT, { force: true, recursive: true })
  })

  it('removes the manual arsip category-list endpoint entirely (replaced by Fungsi/Kegiatan/Komponen)', () => {
    // Konsep manual_arsip_category dihapus total; alur baru pakai Fungsi -> Kegiatan -> Komponen
    // lewat /master-fungsi, /master-kegiatan, /master-komponen (lihat resolveManualArsipHierarchy).
    expect(existsSync(path.resolve('src/routes/api/kasubag/manual-arsip/categories.ts'))).toBe(false)
  })

  it('protects create with the same-origin guard before auth/db work', async () => {
    const response = await indexHandlers.POST({
      request: createPostRequest(validPostBody(), 'http://evil.test'),
    })

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Permintaan tidak diizinkan' })
    expect(mocks.getLocalServerSession).not.toHaveBeenCalled()
    expect(mocks.dbSelect).not.toHaveBeenCalled()
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('rejects create for unauthorized assigned roles', async () => {
    mocks.getLocalServerSession.mockResolvedValue(createSession(['PEGAWAI'], USER_ID))

    const response = await indexHandlers.POST({
      request: createPostRequest(validPostBody()),
    })

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Forbidden' })
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('rejects unauthenticated create with 401', async () => {
    mocks.getLocalServerSession.mockResolvedValueOnce(null)

    const response = await indexHandlers.POST({
      request: createPostRequest(validPostBody()),
    })

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'Unauthorized' })
    expect(mocks.dbSelect).not.toHaveBeenCalled()
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('rejects ADMIN-only create with 403', async () => {
    mocks.getLocalServerSession.mockResolvedValueOnce(createSession(['ADMIN'], ADMIN_ID))

    const response = await indexHandlers.POST({
      request: createPostRequest(validPostBody()),
    })

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Forbidden' })
    expect(mocks.dbSelect).not.toHaveBeenCalled()
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('rejects missing keterangan without a 500', async () => {
    const response = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        keterangan: '',
      }),
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Keterangan wajib diisi' })
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('rejects invalid or partial final retention metadata without a 500', async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...validPostBody(), tanggal_diarsipkan: '24/05/2026' }, 'Tanggal harus valid dengan format YYYY-MM-DD'],
      [{ ...validPostBody(), tanggal_diarsipkan: '2026-05-24T00:00:00.000Z' }, 'Tanggal harus valid dengan format YYYY-MM-DD'],
      [{ ...validPostBody(), tanggal_diarsipkan: '2026-02-31' }, 'Tanggal harus valid dengan format YYYY-MM-DD'],
      [{ ...validPostBody(), tanggal_diarsipkan: '2026-05-24' }, 'Metadata masa simpan harus lengkap atau dikosongkan'],
      [{ ...validPostBody(), retensi_aktif: '1 Tahun' }, 'Metadata masa simpan harus lengkap atau dikosongkan'],
    ]

    for (const [body, expectedError] of cases) {
      vi.clearAllMocks()
      mocks.getLocalServerSession.mockResolvedValue(createSession(['KEPALA_SUB_BAGIAN_UMUM'], USER_ID))

      const response = await indexHandlers.POST({
        request: createPostRequest(body),
      })

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: expectedError })
      expect(mocks.dbInsert).not.toHaveBeenCalled()
    }
  })

  it('rejects missing or invalid klasifikasi_id without a 500', async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [omit(validPostBody(), 'klasifikasi_id'), 'Jenis pembayaran wajib dipilih'],
      [{ ...validPostBody(), klasifikasi_id: null }, 'Jenis pembayaran wajib dipilih'],
      [{ ...validPostBody(), klasifikasi_id: 'not-a-uuid' }, 'Jenis pembayaran tidak valid'],
    ]

    for (const [body, expectedError] of cases) {
      vi.clearAllMocks()
      mocks.getLocalServerSession.mockResolvedValue(createSession(['KEPALA_SUB_BAGIAN_UMUM'], USER_ID))

      const response = await indexHandlers.POST({
        request: createPostRequest(body),
      })

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: expectedError })
      expect(mocks.dbInsert).not.toHaveBeenCalled()
    }
  })

  it('rejects invalid legacy retention labels without a 500', async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...validPostBody(), retensi_aktif: '2 Tahun' }, 'Retensi aktif tidak valid'],
      [{ ...validPostBody(), retensi_inaktif: 'Selamanya' }, 'Retensi inaktif tidak valid'],
    ]

    for (const [body, expectedError] of cases) {
      vi.clearAllMocks()
      mocks.getLocalServerSession.mockResolvedValue(createSession(['KEPALA_SUB_BAGIAN_UMUM'], USER_ID))

      const response = await indexHandlers.POST({
        request: createPostRequest(body),
      })

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: expectedError })
      expect(mocks.dbInsert).not.toHaveBeenCalled()
    }
  })

  it('rejects parent classification for manual document creation without DB writes', async () => {
    queueSelectResults(
      [fungsiRow()],
      [kegiatanRow()],
      [komponenRow()],
      [klasifikasiRow()],
      [klasifikasiChildRow()],
    )

    const response = await indexHandlers.POST({
      request: createPostRequest(validPostBody()),
    })
    const body = await response.json()

    expect(response.status).toBe(400)
    expect(body).toEqual({
      error: 'Klasifikasi induk tidak dapat dipilih sebagai Cara Pembayaran. Pilih Pilihan Akhir.',
    })
    const bodyText = JSON.stringify(body)
    expect(bodyText).not.toContain('select')
    expect(bodyText).not.toContain('logical_path')
    expect(bodyText).not.toContain('storage')
    expect(bodyText).not.toContain('token')
    expect(mocks.dbTransaction).not.toHaveBeenCalled()
    expect(mocks.dbInsert).not.toHaveBeenCalled()
    expect(mocks.txInsertValues).not.toHaveBeenCalled()
  })

  it('rejects missing nominal_realisasi without a 500', async () => {
    const body = validPostBody() as Record<string, unknown>
    delete body.nominal_realisasi

    const response = await indexHandlers.POST({
      request: createPostRequest(body),
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Nominal realisasi wajib diisi' })
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('rejects null nominal_realisasi without a 500', async () => {
    const response = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        nominal_realisasi: null,
      }),
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Nominal realisasi wajib diisi' })
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('rejects empty nominal_realisasi without a 500', async () => {
    const response = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        nominal_realisasi: '',
      }),
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Nominal realisasi wajib diisi' })
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('rejects formatted nominal_realisasi strings without a 500', async () => {
    for (const nominal_realisasi of ['Rp 1.500.000', '1.500.000']) {
      const response = await indexHandlers.POST({
        request: createPostRequest({
          ...validPostBody(),
          nominal_realisasi,
        }),
      })

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: 'Nominal realisasi harus berupa angka' })
      expect(mocks.dbInsert).not.toHaveBeenCalled()
    }
  })

  it('rejects decimal nominal_realisasi without a 500', async () => {
    const response = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        nominal_realisasi: 1000.5,
      }),
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Nominal realisasi harus berupa bilangan bulat' })
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('rejects zero nominal_realisasi without a 500', async () => {
    const response = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        nominal_realisasi: 0,
      }),
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Nominal realisasi harus lebih dari 0' })
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('rejects negative nominal without a 500', async () => {
    const response = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        nominal_realisasi: -1,
      }),
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Nominal realisasi harus lebih dari 0' })
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('creates manual source metadata without final archive fields and without a canonical MANUAL row', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])
    queueManualArchiveCreateTransaction({
      source: {
        ...manualArsipRow(),
        nomor_surat: null,
        tanggal_diarsipkan: null,
        retensi_aktif: null,
        retensi_inaktif: null,
        masa_aktif_berakhir: null,
        masa_inaktif_berakhir: null,
        archived_by: null,
      },
    })

    const response = await indexHandlers.POST({
      request: createPostRequest(validPostBody()),
    })
    const body = await response.json()

    expect(response.status).toBe(201)
    expect(mocks.dbTransaction).toHaveBeenCalledOnce()
    expect(mocks.dbInsert).not.toHaveBeenCalled()
    // D-29: dokumen manual tidak punya kolom status arsip sendiri (migrasi 0021).
    expect(mocks.txInsertValues.mock.calls[0][0]).not.toHaveProperty('statusArsip')
    expect(mocks.txInsertValues).toHaveBeenNthCalledWith(1, expect.objectContaining({
      createdBy: USER_ID,
      archivedBy: null,
      fungsiId: FUNGSI_ID,
      kegiatanId: KEGIATAN_ID,
      komponenId: KOMPONEN_ID,
      klasifikasiId: KLASIFIKASI_ID,
      klasifikasiKodeSnapshot: '001.02',
      klasifikasiNamaSnapshot: 'Klasifikasi A',
      nomorSurat: null,
      tanggalDiarsipkan: null,
      retensiAktif: null,
      retensiInaktif: null,
      masaAktifBerakhir: null,
      masaInaktifBerakhir: null,
      nominalRealisasi: '1000',
    }))
    expect(mocks.txInsertValues).toHaveBeenNthCalledWith(2, expect.objectContaining({
      klasifikasiId: KLASIFIKASI_ID,
      klasifikasiKodeSnapshot: '001.02',
      klasifikasiNamaSnapshot: 'Klasifikasi A',
      statusBerkas: 'OPEN',
      createdBy: USER_ID,
    }))
    expect(mocks.txInsertValues).toHaveBeenNthCalledWith(3, expect.objectContaining({
      berkasId: BERKAS_ID,
      eventType: 'BERKAS_DIBUKA',
      actorUserId: USER_ID,
      sourceType: null,
      workflowDocumentId: null,
      manualDocumentId: null,
    }))
    expect(mocks.txInsertValues).toHaveBeenNthCalledWith(4, expect.objectContaining({
      berkasId: BERKAS_ID,
      sourceType: 'MANUAL',
      dokumenId: null,
      manualArsipId: MANUAL_ARSIP_ID,
      addedBy: USER_ID,
    }))
    expect(mocks.txInsertValues).toHaveBeenNthCalledWith(5, expect.objectContaining({
      berkasId: BERKAS_ID,
      eventType: 'DOKUMEN_MANUAL_DITAMBAHKAN',
      actorUserId: USER_ID,
      sourceType: 'MANUAL',
      workflowDocumentId: null,
      manualDocumentId: MANUAL_ARSIP_ID,
    }))
    expect(mocks.txInsertValues).not.toHaveBeenCalledWith(expect.objectContaining({
      namaArsip: expect.anything(),
    }))
    expect(mocks.txUpdateSet).not.toHaveBeenCalled()
    expect(JSON.stringify(body)).not.toContain('logical_path')
    expect(JSON.stringify(body)).not.toContain('logicalPath')
    expect(JSON.stringify(body)).not.toContain('file_url')
    expect(JSON.stringify(body)).not.toContain('storage_root')
    expect(JSON.stringify(body)).not.toContain('token')
    expect(JSON.stringify(body)).not.toContain('sql')
    expect(JSON.stringify(body)).not.toContain('env')
    expect(body.manual_arsip.attachments).toHaveLength(1)
  })

  it('reuses an existing OPEN berkas when creating a manual document', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])
    queueManualArchiveCreateTransaction({
      existingOpenBerkas: openBerkasRow(),
    })

    const response = await indexHandlers.POST({
      request: createPostRequest(validPostBody()),
    })

    expect(response.status).toBe(201)
    // manual_arsip + berkas item + berkas event + manual_arsip_attachment rows
    expect(mocks.txInsertValues).toHaveBeenCalledTimes(4)
    expect(mocks.txInsertValues).not.toHaveBeenCalledWith(expect.objectContaining({
      statusBerkas: 'OPEN',
    }))
    expect(mocks.txInsertValues).toHaveBeenNthCalledWith(2, expect.objectContaining({
      berkasId: BERKAS_ID,
      sourceType: 'MANUAL',
      manualArsipId: MANUAL_ARSIP_ID,
    }))
    expect(mocks.txInsertValues).toHaveBeenNthCalledWith(3, expect.objectContaining({
      berkasId: BERKAS_ID,
      eventType: 'DOKUMEN_MANUAL_DITAMBAHKAN',
      sourceType: 'MANUAL',
      manualDocumentId: MANUAL_ARSIP_ID,
    }))
  })

  it('rejects manual create when the selected jenis pembayaran already has a CLOSED berkas', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])
    queueManualArchiveCreateTransaction({
      existingOpenBerkas: {
        ...openBerkasRow(),
        statusBerkas: 'CLOSED',
        statusArsip: 'AKTIF',
      },
    })

    const response = await indexHandlers.POST({
      request: createPostRequest(validPostBody()),
    })

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      error: 'Berkas untuk Cara Pembayaran ini TA 2026 sudah ditutup',
    })
    expect(mocks.txInsertValues).not.toHaveBeenCalledWith(expect.objectContaining({
      statusBerkas: 'OPEN',
    }))
  })

  it('maps duplicate manual berkas item assignment to a safe conflict', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])
    queueManualArchiveCreateTransaction({
      itemError: Object.assign(new Error('unique conflict'), { code: '23505' }),
    })

    const response = await indexHandlers.POST({
      request: createPostRequest(validPostBody()),
    })
    const body = await response.json()

    expect(response.status).toBe(409)
    expect(body).toEqual({ error: 'Dokumen sudah terhubung ke berkas' })
    expect(mocks.txInsertValues).not.toHaveBeenCalledWith(expect.objectContaining({
      namaArsip: expect.anything(),
    }))
    expect(mocks.txUpdateSet).not.toHaveBeenCalled()
  })

  it('creates with Permanen retention using the transitional sentinel dates', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])
    queueManualArchiveCreateTransaction()

    const response = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        tanggal_diarsipkan: '2026-05-24',
        retensi_aktif: 'Permanen',
        retensi_inaktif: '1 Tahun',
      }),
    })

    expect(response.status).toBe(201)
    expect(mocks.txInsertValues).toHaveBeenNthCalledWith(1, expect.objectContaining({
      retensiAktif: 'Permanen',
      retensiInaktif: '1 Tahun',
      masaAktifBerakhir: '9999-12-31',
      masaInaktifBerakhir: '9999-12-31',
    }))
  })

  it('creates final manual source metadata without creating or linking a canonical MANUAL row', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])
    queueManualArchiveCreateTransaction({
      source: manualArsipRow({
        nama: 'Canonical source row',
        nomor_surat: 'B-099/2026',
        tanggal_diarsipkan: '2026-06-02',
        klasifikasi_kode_snapshot: '001.02',
        klasifikasi_nama_snapshot: 'Klasifikasi A',
        retensi_aktif: '5 Tahun',
        retensi_inaktif: '10 Tahun',
        masa_aktif_berakhir: '2031-06-02',
        masa_inaktif_berakhir: '2041-06-02',
        nominal_realisasi: '250000.00',
      }),
    })

    const response = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        nama: 'Canonical source row',
        nomor_surat: 'B-099/2026',
        tanggal_diarsipkan: '2026-06-02',
        retensi_aktif: '5 Tahun',
        retensi_inaktif: '10 Tahun',
        nominal_realisasi: 250000,
      }),
    })

    expect(response.status).toBe(201)
    expect(mocks.dbTransaction).toHaveBeenCalledOnce()
    expect(mocks.txInsertValues).toHaveBeenNthCalledWith(1, expect.objectContaining({
      nama: 'Canonical source row',
      nomorSurat: 'B-099/2026',
      klasifikasiId: KLASIFIKASI_ID,
      klasifikasiKodeSnapshot: '001.02',
      klasifikasiNamaSnapshot: 'Klasifikasi A',
      retensiAktif: '5 Tahun',
      retensiInaktif: '10 Tahun',
      masaAktifBerakhir: '2031-06-02',
      masaInaktifBerakhir: '2041-06-02',
      archivedBy: USER_ID,
      createdBy: USER_ID,
      nominalRealisasi: '250000',
    }))
    // D-29: dokumen manual tidak punya kolom status arsip sendiri (migrasi 0021).
    expect(mocks.txInsertValues.mock.calls[0][0]).not.toHaveProperty('statusArsip')
    expect(mocks.txInsertValues).not.toHaveBeenCalledWith(expect.objectContaining({
      namaArsip: expect.anything(),
    }))
    expect(mocks.txUpdateSet).not.toHaveBeenCalled()
  })

  it('does not create a canonical fallback when duplicate manual berkas item insert fails', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])
    queueManualArchiveCreateTransaction({
      itemError: Object.assign(new Error('unique conflict'), { code: '23505' }),
    })

    const response = await indexHandlers.POST({
      request: createPostRequest(validPostBody()),
    })
    const body = JSON.stringify(await response.json())

    expect(response.status).toBe(409)
    expect(body).toBe('{"error":"Dokumen sudah terhubung ke berkas"}')
    expect(mocks.dbTransaction).toHaveBeenCalledOnce()
    expect(mocks.txInsertValues).not.toHaveBeenCalledWith(expect.objectContaining({
      namaArsip: expect.anything(),
    }))
    expect(mocks.txUpdateSet).not.toHaveBeenCalled()
    expect(body).not.toContain('logical_path')
    expect(body).not.toContain('logicalPath')
    expect(body).not.toContain('physical')
    expect(body).not.toContain('storage')
    expect(body).not.toContain('token')
    expect(body).not.toContain('sql')
    expect(body).not.toContain('env')
    expect(body).not.toContain('secret')
  })

  it('rejects missing active klasifikasi lookup on create', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [])

    const response = await indexHandlers.POST({
      request: createPostRequest(validPostBody()),
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Klasifikasi tidak ditemukan.' })
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('rejects top-level and metadata file path fields on create', async () => {
    const topLevelResponse = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        logical_path: 'manual/path.pdf',
      }),
    })

    expect(topLevelResponse.status).toBe(400)
    expect(mocks.dbInsert).not.toHaveBeenCalled()

    const metadataResponse = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        metadata: { logical_path: 'manual/path.pdf' },
      }),
    })

    expect(metadataResponse.status).toBe(400)
    expect(await metadataResponse.json()).toEqual({
      error: 'Metadata tidak boleh berisi field inti atau field akses file',
    })
    expect(mocks.dbInsert).not.toHaveBeenCalled()

    for (const key of ['canonical_arsip_id', 'canonicalArsipId']) {
      const legacyMetadataResponse = await indexHandlers.POST({
        request: createPostRequest({
          ...validPostBody(),
          metadata: { [key]: 'legacy-internal-id' },
        }),
      })

      expect(legacyMetadataResponse.status).toBe(400)
      expect(await legacyMetadataResponse.json()).toEqual({
        error: 'Metadata tidak boleh berisi field inti atau field akses file',
      })
      expect(mocks.dbInsert).not.toHaveBeenCalled()
    }
  })

  it('rejects client-provided classification snapshots on create', async () => {
    const topLevelResponse = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        klasifikasi_kode_snapshot: 'CLIENT-CODE',
      }),
    })

    expect(topLevelResponse.status).toBe(400)
    expect(mocks.dbInsert).not.toHaveBeenCalled()

    const metadataResponse = await indexHandlers.POST({
      request: createPostRequest({
        ...validPostBody(),
        metadata: { klasifikasi_nama_snapshot: 'Client Snapshot' },
      }),
    })

    expect(metadataResponse.status).toBe(400)
    expect(await metadataResponse.json()).toEqual({
      error: 'Metadata tidak boleh berisi field inti atau field akses file',
    })
    expect(mocks.dbInsert).not.toHaveBeenCalled()
  })

  it('returns list/detail responses without logical attachment paths or URLs', async () => {
    queueSelectResults(
      [{
        ...manualArsipJoinedRow(),
        logical_path: 'must-not-leak.pdf',
        file_url: 'http://localhost/file.pdf',
      }],
      [{
        ...manualArsipJoinedRow(),
        metadata: {},
        logical_path: 'must-not-leak.pdf',
      }],
      [{
        id: '66666666-6666-4666-8666-666666666666',
        judul_lampiran: 'Bukti Kegiatan',
        original_filename: 'lampiran.pdf',
        content_type: 'application/pdf',
        size_bytes: 10,
        created_at: new Date('2026-05-22T00:00:00.000Z'),
        logical_path: 'manual/path.pdf',
      }],
    )

    const listResponse = await indexHandlers.GET({
      request: new Request('http://localhost/api/kasubag/manual-arsip'),
    })
    const detailResponse = await detailGetHandler({
      request: new Request(`http://localhost/api/kasubag/manual-arsip/${MANUAL_ARSIP_ID}`),
      params: { id: MANUAL_ARSIP_ID },
    })

    expect(listResponse.status).toBe(200)
    expect(detailResponse.status).toBe(200)

    const listBody = await listResponse.json()
    const detailBody = await detailResponse.json()

    expect(listBody.meta).toEqual({ limit: 100 })
    expect(JSON.stringify(listBody)).not.toContain('logical_path')
    expect(JSON.stringify(listBody)).not.toContain('file_url')
    expect(JSON.stringify(detailBody)).not.toContain('logical_path')
    expect(JSON.stringify(detailBody)).not.toContain('file_url')
    expect(detailBody.manual_arsip.attachments).toEqual([{
      id: '66666666-6666-4666-8666-666666666666',
      judul_lampiran: 'Bukti Kegiatan',
      original_filename: 'lampiran.pdf',
      content_type: 'application/pdf',
      size_bytes: 10,
      created_at: '2026-05-22T00:00:00.000Z',
    }])
  })

  it('rejects unauthenticated manual archive metadata PATCH with 401', async () => {
    mocks.getLocalServerSession.mockResolvedValueOnce(null)

    const response = await detailPatchHandler({
      request: createPatchRequest(validCreateBody()),
      params: { id: MANUAL_ARSIP_ID },
    })

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'Unauthorized' })
    expect(mocks.dbSelect).not.toHaveBeenCalled()
    expect(mocks.dbUpdate).not.toHaveBeenCalled()
  })

  it('rejects ADMIN-only manual archive metadata PATCH with 403', async () => {
    mocks.getLocalServerSession.mockResolvedValueOnce(createSession(['ADMIN'], ADMIN_ID))

    const response = await detailPatchHandler({
      request: createPatchRequest(validCreateBody()),
      params: { id: MANUAL_ARSIP_ID },
    })

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Forbidden' })
    expect(mocks.dbSelect).not.toHaveBeenCalled()
    expect(mocks.dbUpdate).not.toHaveBeenCalled()
  })

  it('rejects non-Kasubag manual archive metadata PATCH with 403', async () => {
    mocks.getLocalServerSession.mockResolvedValueOnce(createSession(['PEGAWAI'], USER_ID))

    const response = await detailPatchHandler({
      request: createPatchRequest(validCreateBody()),
      params: { id: MANUAL_ARSIP_ID },
    })

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Forbidden' })
    expect(mocks.dbSelect).not.toHaveBeenCalled()
    expect(mocks.dbUpdate).not.toHaveBeenCalled()
  })

  it('returns safe 404 for invalid manual archive PATCH id', async () => {
    const response = await detailPatchHandler({
      request: createPatchRequest(validCreateBody()),
      params: { id: 'not-a-uuid' },
    })

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'Dokumen manual tidak ditemukan' })
    expect(mocks.dbSelect).not.toHaveBeenCalled()
    expect(mocks.dbUpdate).not.toHaveBeenCalled()
  })

  it('returns safe 404 for missing manual archive metadata PATCH target', async () => {
    queueSelectResults([])

    const response = await detailPatchHandler({
      request: createPatchRequest(validCreateBody()),
      params: { id: MANUAL_ARSIP_ID },
    })

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'Dokumen manual tidak ditemukan' })
    expect(mocks.dbUpdate).not.toHaveBeenCalled()
  })

  it('updates AKTIF manual archive parent metadata and safe snapshots', async () => {
    const updateBody = {
      ...validCreateBody(),
      nama: 'Arsip manual diperbarui',
      tanggal: '2026-05-24',
      nomor_surat: 'B-002/2026',
      tanggal_diarsipkan: '2026-06-01',
      retensi_aktif: '5 Tahun',
      retensi_inaktif: '10 Tahun',
      keterangan: 'Keterangan diperbarui',
      metadata: { sumber: 'patch' },
    }

    queueSelectResults(
      [manualArsipEditParentRow('AKTIF')],
      [fungsiRow()],
      [kegiatanRow()],
      [komponenRow()],
      [klasifikasiRow()],
    )
    queueUpdateResult([manualArsipRow({
      nama: updateBody.nama,
      tanggal: updateBody.tanggal,
      keterangan: updateBody.keterangan,
      metadata: updateBody.metadata,
      updated_at: new Date('2026-05-24T00:00:00.000Z'),
    })])

    const response = await detailPatchHandler({
      request: createPatchRequest(updateBody),
      params: { id: MANUAL_ARSIP_ID },
    })
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(mocks.dbTransaction).toHaveBeenCalledOnce()
    expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining({
      nama: 'Arsip manual diperbarui',
      tanggal: '2026-05-24',
      keterangan: 'Keterangan diperbarui',
      fungsiId: FUNGSI_ID,
      kegiatanId: KEGIATAN_ID,
      komponenId: KOMPONEN_ID,
      klasifikasiId: KLASIFIKASI_ID,
      klasifikasiKodeSnapshot: '001.02',
      klasifikasiNamaSnapshot: 'Klasifikasi A',
      nomorSurat: 'B-002/2026',
      tanggalDiarsipkan: '2026-06-01',
      retensiAktif: '5 Tahun',
      retensiInaktif: '10 Tahun',
      masaAktifBerakhir: '2031-06-01',
      masaInaktifBerakhir: '2041-06-01',
      nominalRealisasi: '1000',
      metadata: { sumber: 'patch' },
      updatedAt: expect.any(Date),
    }))
    expect(mocks.updateSet).not.toHaveBeenCalledWith(expect.objectContaining({
      statusArsip: expect.anything(),
      createdBy: expect.anything(),
      archivedBy: expect.anything(),
    }))
    expect(mocks.txInsert).not.toHaveBeenCalled()
    expect(mocks.txUpdate).not.toHaveBeenCalled()
    expect(body.manual_arsip).toEqual({
      id: MANUAL_ARSIP_ID,
      nama: 'Arsip manual diperbarui',
      tanggal: '2026-05-24',
      keterangan: 'Keterangan diperbarui',
      nominal_realisasi: 1000,
      status_arsip: 'AKTIF',
      fungsi: { id: FUNGSI_ID, nama: 'Fungsi Umum' },
      kegiatan: { id: KEGIATAN_ID, nama: 'Kegiatan Umum' },
      komponen: { id: KOMPONEN_ID, nama: 'Pemeliharaan' },
      klasifikasi: {
        id: KLASIFIKASI_ID,
        nama: 'Klasifikasi A',
        nama_snapshot: 'Klasifikasi A',
      },
      metadata: { sumber: 'patch' },
      created_by: USER_ID,
      created_at: '2026-05-22T00:00:00.000Z',
      updated_at: '2026-05-24T00:00:00.000Z',
    })
  })

  it('updates AKTIF manual archive PATCH as source-only folder-first metadata', async () => {
    const updateBody = {
      ...validCreateBody(),
      nama: 'Arsip manual linked diperbarui',
      tanggal: '2026-05-25',
      nomor_surat: 'B-010/2026',
      tanggal_diarsipkan: '2026-06-02',
      retensi_aktif: '5 Tahun',
      retensi_inaktif: '10 Tahun',
      keterangan: 'Keterangan linked diperbarui',
      nominal_realisasi: 250000,
      metadata: { sumber: 'linked-patch' },
    }

    queueSelectResults(
      [manualArsipEditParentRow('AKTIF')],
      [fungsiRow()],
      [kegiatanRow()],
      [komponenRow()],
      [klasifikasiRow()],
    )
    queueUpdateResult([manualArsipRow({
      nama: updateBody.nama,
      tanggal: updateBody.tanggal,
      nomor_surat: updateBody.nomor_surat,
      tanggal_diarsipkan: updateBody.tanggal_diarsipkan,
      keterangan: updateBody.keterangan,
      nominal_realisasi: '250000.00',
      klasifikasi_kode_snapshot: '001.02',
      klasifikasi_nama_snapshot: 'Klasifikasi A',
      retensi_aktif: '5 Tahun',
      retensi_inaktif: '10 Tahun',
      masa_aktif_berakhir: '2031-06-02',
      masa_inaktif_berakhir: '2041-06-02',
      archived_by: ADMIN_ID,
      metadata: updateBody.metadata,
      created_by: ADMIN_ID,
      updated_at: new Date('2026-05-24T00:00:00.000Z'),
    })])

    const response = await detailPatchHandler({
      request: createPatchRequest(updateBody),
      params: { id: MANUAL_ARSIP_ID },
    })
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(mocks.dbTransaction).toHaveBeenCalledOnce()
    expect(mocks.dbUpdate).toHaveBeenCalledOnce()
    expect(mocks.txInsert).not.toHaveBeenCalled()
    expect(mocks.txUpdate).not.toHaveBeenCalled()
    expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining({
      nama: 'Arsip manual linked diperbarui',
      tanggal: '2026-05-25',
      keterangan: 'Keterangan linked diperbarui',
      fungsiId: FUNGSI_ID,
      kegiatanId: KEGIATAN_ID,
      komponenId: KOMPONEN_ID,
      klasifikasiId: KLASIFIKASI_ID,
      klasifikasiKodeSnapshot: '001.02',
      klasifikasiNamaSnapshot: 'Klasifikasi A',
      nomorSurat: 'B-010/2026',
      tanggalDiarsipkan: '2026-06-02',
      retensiAktif: '5 Tahun',
      retensiInaktif: '10 Tahun',
      masaAktifBerakhir: '2031-06-02',
      masaInaktifBerakhir: '2041-06-02',
      nominalRealisasi: '250000',
      metadata: { sumber: 'linked-patch' },
      updatedAt: expect.any(Date),
    }))
    expect(mocks.updateSet).not.toHaveBeenCalledWith(expect.objectContaining({
      namaArsip: expect.anything(),
    }))
    expect(mocks.updateSet).not.toHaveBeenCalledWith(expect.objectContaining({
      statusArsip: expect.anything(),
      createdBy: expect.anything(),
      archivedBy: expect.anything(),
    }))
    expect(body.manual_arsip).toMatchObject({
      id: MANUAL_ARSIP_ID,
      nama: 'Arsip manual linked diperbarui',
      nominal_realisasi: 250000,
      status_arsip: 'AKTIF',
      metadata: { sumber: 'linked-patch' },
      created_by: ADMIN_ID,
    })
  })

  it('rejects manual archive metadata PATCH for non-AKTIF statuses with 409', async () => {
    for (const status_arsip of ['INAKTIF', 'USUL_MUSNAH', 'DIMUSNAHKAN']) {
      vi.clearAllMocks()
      mocks.getLocalServerSession.mockResolvedValue(createSession(['KEPALA_SUB_BAGIAN_UMUM'], USER_ID))
      queueSelectResults([manualArsipEditParentRow(status_arsip)])

      const response = await detailPatchHandler({
        request: createPatchRequest(validCreateBody()),
        params: { id: MANUAL_ARSIP_ID },
      })

      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({
        error: 'Dokumen manual hanya dapat diedit saat status AKTIF',
      })
      expect(mocks.dbUpdate).not.toHaveBeenCalled()
    }
  })

  it('rejects missing required metadata fields on manual archive PATCH', async () => {
    const body = validCreateBody() as Record<string, unknown>
    delete body.nama

    queueSelectResults([manualArsipEditParentRow('AKTIF')])

    const response = await detailPatchHandler({
      request: createPatchRequest(body),
      params: { id: MANUAL_ARSIP_ID },
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: expect.any(String) })
    expect(mocks.dbUpdate).not.toHaveBeenCalled()
  })

  it('rejects invalid date-only values on manual archive PATCH', async () => {
    for (const tanggal of ['24/05/2026', '2026-05-24T00:00:00.000Z']) {
      vi.clearAllMocks()
      mocks.getLocalServerSession.mockResolvedValue(createSession(['KEPALA_SUB_BAGIAN_UMUM'], USER_ID))
      queueSelectResults([manualArsipEditParentRow('AKTIF')])

      const response = await detailPatchHandler({
        request: createPatchRequest({
          ...validCreateBody(),
          tanggal,
        }),
        params: { id: MANUAL_ARSIP_ID },
      })

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: 'Tanggal harus valid dengan format YYYY-MM-DD' })
      expect(mocks.dbUpdate).not.toHaveBeenCalled()
    }
  })

  it('rejects invalid or partial final metadata fields on manual archive PATCH', async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...validCreateBody(), tanggal_diarsipkan: '2026-05-24T00:00:00.000Z' }, 'Tanggal harus valid dengan format YYYY-MM-DD'],
      [{ ...validCreateBody(), tanggal_diarsipkan: '2026-05-24' }, 'Metadata masa simpan harus lengkap atau dikosongkan'],
      [{ ...validCreateBody(), retensi_aktif: '1 Tahun' }, 'Metadata masa simpan harus lengkap atau dikosongkan'],
      [omit(validCreateBody(), 'klasifikasi_id'), 'Jenis pembayaran wajib dipilih'],
      [{ ...validCreateBody(), klasifikasi_id: 'not-a-uuid' }, 'Jenis pembayaran tidak valid'],
      [{ ...validCreateBody(), retensi_inaktif: '2 Tahun' }, 'Retensi inaktif tidak valid'],
    ]

    for (const [body, expectedError] of cases) {
      vi.clearAllMocks()
      mocks.getLocalServerSession.mockResolvedValue(createSession(['KEPALA_SUB_BAGIAN_UMUM'], USER_ID))
      queueSelectResults([manualArsipEditParentRow('AKTIF')])

      const response = await detailPatchHandler({
        request: createPatchRequest(body),
        params: { id: MANUAL_ARSIP_ID },
      })

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: expectedError })
      expect(mocks.dbUpdate).not.toHaveBeenCalled()
    }
  })

  it('rejects invalid nominal_realisasi values on manual archive PATCH', async () => {
    const cases: Array<[unknown, string]> = [
      [undefined, 'Nominal realisasi wajib diisi'],
      [null, 'Nominal realisasi wajib diisi'],
      ['', 'Nominal realisasi wajib diisi'],
      [0, 'Nominal realisasi harus lebih dari 0'],
      [-1, 'Nominal realisasi harus lebih dari 0'],
      [1000.5, 'Nominal realisasi harus berupa bilangan bulat'],
      ['Rp 1.500.000', 'Nominal realisasi harus berupa angka'],
      ['1.500.000', 'Nominal realisasi harus berupa angka'],
    ]

    for (const [nominal_realisasi, expectedError] of cases) {
      vi.clearAllMocks()
      mocks.getLocalServerSession.mockResolvedValue(createSession(['KEPALA_SUB_BAGIAN_UMUM'], USER_ID))
      const body = validCreateBody() as Record<string, unknown>
      if (nominal_realisasi === undefined) {
        delete body.nominal_realisasi
      } else {
        body.nominal_realisasi = nominal_realisasi
      }
      queueSelectResults([manualArsipEditParentRow('AKTIF')])

      const response = await detailPatchHandler({
        request: createPatchRequest(body),
        params: { id: MANUAL_ARSIP_ID },
      })

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: expectedError })
      expect(mocks.dbUpdate).not.toHaveBeenCalled()
    }
  })

  it('rejects invalid fungsi on manual archive PATCH', async () => {
    queueSelectResults(
      [manualArsipEditParentRow('AKTIF')],
      [],
    )

    const response = await detailPatchHandler({
      request: createPatchRequest(validCreateBody()),
      params: { id: MANUAL_ARSIP_ID },
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Fungsi tidak ditemukan atau tidak aktif' })
    expect(mocks.dbUpdate).not.toHaveBeenCalled()
  })

  it('rejects invalid kegiatan on manual archive PATCH', async () => {
    queueSelectResults(
      [manualArsipEditParentRow('AKTIF')],
      [fungsiRow()],
      [],
    )

    const response = await detailPatchHandler({
      request: createPatchRequest(validCreateBody()),
      params: { id: MANUAL_ARSIP_ID },
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Kegiatan tidak ditemukan atau tidak aktif' })
    expect(mocks.dbUpdate).not.toHaveBeenCalled()
  })

  it('rejects invalid komponen on manual archive PATCH', async () => {
    queueSelectResults(
      [manualArsipEditParentRow('AKTIF')],
      [fungsiRow()],
      [kegiatanRow()],
      [],
    )

    const response = await detailPatchHandler({
      request: createPatchRequest(validCreateBody()),
      params: { id: MANUAL_ARSIP_ID },
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Komponen tidak ditemukan atau tidak aktif' })
    expect(mocks.dbUpdate).not.toHaveBeenCalled()
  })

  it('rejects invalid klasifikasi on manual archive PATCH', async () => {
    queueSelectResults(
      [manualArsipEditParentRow('AKTIF')],
      [fungsiRow()],
      [kegiatanRow()],
      [komponenRow()],
      [],
    )

    const response = await detailPatchHandler({
      request: createPatchRequest(validCreateBody()),
      params: { id: MANUAL_ARSIP_ID },
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Klasifikasi tidak ditemukan.' })
    expect(mocks.dbUpdate).not.toHaveBeenCalled()
  })

  it('does not expose file access or sensitive fields in manual archive PATCH response', async () => {
    queueSelectResults(
      [manualArsipEditParentRow('AKTIF')],
      [fungsiRow()],
      [kegiatanRow()],
      [komponenRow()],
      [klasifikasiRow()],
    )
    queueUpdateResult([{
      ...manualArsipRow(),
      logical_path: 'must-not-leak.pdf',
      physical_path: 'C:\\storage\\must-not-leak.pdf',
      storage_root: TEST_STORAGE_ROOT,
      token: 'secret-token',
      sql: 'select * from secret',
    }])

    const response = await detailPatchHandler({
      request: createPatchRequest(validCreateBody()),
      params: { id: MANUAL_ARSIP_ID },
    })
    const body = JSON.stringify(await response.json())

    expect(response.status).toBe(200)
    expect(body).not.toContain('logical_path')
    expect(body).not.toContain('logicalPath')
    expect(body).not.toContain('physical_path')
    expect(body).not.toContain('storage_root')
    expect(body).not.toContain(TEST_STORAGE_ROOT)
    expect(body).not.toContain('token')
    expect(body).not.toContain('sql')
    expect(body).not.toContain('env')
    expect(body).not.toContain('secret')
  })

  it('allows KEPALA_SUB_BAGIAN_UMUM to preview an AKTIF attachment inline', async () => {
    await writeManualArsipAttachmentTestFile(ATTACHMENT_LOGICAL_PATH, TEST_FILE_CONTENT)
    queueSelectResults(
      [manualArsipUploadParentRow('AKTIF')],
      [manualArsipAttachmentFileRow()],
    )

    const response = await attachmentPreviewGetHandler({
      request: createAttachmentFileRequest('preview'),
      params: attachmentFileParams(),
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(response.headers.get('Content-Type')).toBe('application/pdf')
    expect(response.headers.get('Content-Disposition')).toBe(
      'inline; filename="Bukti_Kegiatan_Nama_Arsip_Kategori_2026-05-23.pdf"',
    )
    expect(response.headers.get('Content-Disposition')).not.toContain('token')
    expect(await response.text()).toBe(TEST_FILE_CONTENT)
  })

  it('allows KEPALA_SUB_BAGIAN_UMUM to download an AKTIF attachment', async () => {
    await writeManualArsipAttachmentTestFile(ATTACHMENT_LOGICAL_PATH, TEST_FILE_CONTENT)
    queueSelectResults(
      [manualArsipUploadParentRow('AKTIF')],
      [manualArsipAttachmentFileRow()],
    )

    const response = await attachmentDownloadGetHandler({
      request: createAttachmentFileRequest('download'),
      params: attachmentFileParams(),
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/pdf')
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="Bukti_Kegiatan_Nama_Arsip_Kategori_2026-05-23.pdf"',
    )
    expect(await response.text()).toBe(TEST_FILE_CONTENT)
  })

  it('rejects ADMIN-only preview and download with 403 before DB access', async () => {
    mocks.getLocalServerSession.mockResolvedValue(createSession(['ADMIN'], ADMIN_ID))

    const preview = await attachmentPreviewGetHandler({
      request: createAttachmentFileRequest('preview'),
      params: attachmentFileParams(),
    })
    const download = await attachmentDownloadGetHandler({
      request: createAttachmentFileRequest('download'),
      params: attachmentFileParams(),
    })

    expect(preview.status).toBe(403)
    expect(download.status).toBe(403)
    expect(await preview.json()).toEqual({ error: 'Forbidden' })
    expect(await download.json()).toEqual({ error: 'Forbidden' })
    expect(mocks.dbSelect).not.toHaveBeenCalled()
  })

  it('rejects non-Kasubag preview and download with 403 before DB access', async () => {
    mocks.getLocalServerSession.mockResolvedValue(createSession(['PEGAWAI'], USER_ID))

    const preview = await attachmentPreviewGetHandler({
      request: createAttachmentFileRequest('preview'),
      params: attachmentFileParams(),
    })
    const download = await attachmentDownloadGetHandler({
      request: createAttachmentFileRequest('download'),
      params: attachmentFileParams(),
    })

    expect(preview.status).toBe(403)
    expect(download.status).toBe(403)
    expect(await preview.json()).toEqual({ error: 'Forbidden' })
    expect(await download.json()).toEqual({ error: 'Forbidden' })
    expect(mocks.dbSelect).not.toHaveBeenCalled()
  })

  it('rejects unauthenticated preview and download with 401 before DB access', async () => {
    mocks.getLocalServerSession.mockResolvedValue(null)

    const preview = await attachmentPreviewGetHandler({
      request: createAttachmentFileRequest('preview'),
      params: attachmentFileParams(),
    })
    const download = await attachmentDownloadGetHandler({
      request: createAttachmentFileRequest('download'),
      params: attachmentFileParams(),
    })

    expect(preview.status).toBe(401)
    expect(download.status).toBe(401)
    expect(await preview.json()).toEqual({ error: 'Unauthorized' })
    expect(await download.json()).toEqual({ error: 'Unauthorized' })
    expect(mocks.dbSelect).not.toHaveBeenCalled()
  })

  it('returns safe 404 for missing parent or wrong attachment ids', async () => {
    queueSelectResults([])

    const missingParent = await attachmentPreviewGetHandler({
      request: createAttachmentFileRequest('preview'),
      params: attachmentFileParams(),
    })

    expect(missingParent.status).toBe(404)
    expect(await missingParent.json()).toEqual({ error: 'Lampiran dokumen manual tidak ditemukan' })

    queueSelectResults(
      [manualArsipUploadParentRow('AKTIF')],
      [],
    )

    const wrongAttachment = await attachmentDownloadGetHandler({
      request: createAttachmentFileRequest('download'),
      params: attachmentFileParams({ attachmentId: '88888888-8888-4888-8888-888888888888' }),
    })

    expect(wrongAttachment.status).toBe(404)
    expect(await wrongAttachment.json()).toEqual({ error: 'Lampiran dokumen manual tidak ditemukan' })
  })

  it('returns safe 404 when attachment does not belong to the requested parent', async () => {
    queueSelectResults(
      [manualArsipUploadParentRow('AKTIF')],
      [],
    )

    const response = await attachmentPreviewGetHandler({
      request: createAttachmentFileRequest('preview'),
      params: attachmentFileParams({ manualArsipId: '99999999-9999-4999-8999-999999999999' }),
    })

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'Lampiran dokumen manual tidak ditemukan' })
  })

  it('blocks preview and download for DIMUSNAHKAN parents with 410', async () => {
    for (const handler of [attachmentPreviewGetHandler, attachmentDownloadGetHandler]) {
      queueSelectResults(
        [manualArsipUploadParentRow('DIMUSNAHKAN')],
        [manualArsipAttachmentFileRow()],
      )

      const response = await handler({
        request: createAttachmentFileRequest('preview'),
        params: attachmentFileParams(),
      })

      expect(response.status).toBe(410)
      expect(await response.json()).toEqual({
        error: 'File lampiran tidak tersedia - file berkas telah dibersihkan',
      })
    }
  })

  it('returns a safe 404 for missing attachment files without path details', async () => {
    queueSelectResults(
      [manualArsipUploadParentRow('AKTIF')],
      [manualArsipAttachmentFileRow()],
    )

    const response = await attachmentPreviewGetHandler({
      request: createAttachmentFileRequest('preview'),
      params: attachmentFileParams(),
    })
    const body = JSON.stringify(await response.json())

    expect(response.status).toBe(404)
    expect(body).toBe('{"error":"File lampiran tidak ditemukan"}')
    expect(body).not.toContain('manual-arsip')
    expect(body).not.toContain('test.pdf')
    expect(body).not.toContain(TEST_STORAGE_ROOT)
  })

  it('does not serve stored unsafe content types inline or as download', async () => {
    await writeManualArsipAttachmentTestFile(ATTACHMENT_LOGICAL_PATH, '<svg></svg>')

    for (const handler of [attachmentPreviewGetHandler, attachmentDownloadGetHandler]) {
      queueSelectResults(
        [manualArsipUploadParentRow('AKTIF')],
        [manualArsipAttachmentFileRow({
          content_type: 'image/svg+xml',
          original_filename: 'vector.svg',
        })],
      )

      const response = await handler({
        request: createAttachmentFileRequest('preview'),
        params: attachmentFileParams(),
      })
      const body = JSON.stringify(await response.json())

      expect(response.status).toBe(404)
      expect(body).toBe('{"error":"File lampiran tidak ditemukan"}')
      expect(response.headers.get('Content-Type')).toContain('application/json')
      expect(response.headers.get('Content-Disposition')).toBeNull()
    }
  })

  it('sanitizes unsafe filename policy segments', async () => {
    await writeManualArsipAttachmentTestFile(ATTACHMENT_LOGICAL_PATH, TEST_FILE_CONTENT)
    queueSelectResults(
      [manualArsipUploadParentRow('AKTIF', {
        nama: 'Nama/Arsip "Rahasia"',
        komponen_nama: 'Kategori\r\nA: B',
      })],
      [manualArsipAttachmentFileRow({
        judul_lampiran: 'Bukti\\Kegiatan<>?',
        original_filename: 'lampiran.pdf',
      })],
    )

    const response = await attachmentDownloadGetHandler({
      request: createAttachmentFileRequest('download'),
      params: attachmentFileParams(),
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="Bukti_Kegiatan_Nama_Arsip_Rahasia_Kategori_A_B_2026-05-23.pdf"',
    )
  })

  it('sanitizes header injection attempts and prefers content-type extension on conflicts', async () => {
    await writeManualArsipAttachmentTestFile(ATTACHMENT_LOGICAL_PATH, TEST_FILE_CONTENT)
    queueSelectResults(
      [manualArsipUploadParentRow('AKTIF')],
      [manualArsipAttachmentFileRow({
        judul_lampiran: 'unsafe"\r\nContent-Type: text/html',
        original_filename: 'payload.html',
      })],
    )

    const response = await attachmentDownloadGetHandler({
      request: createAttachmentFileRequest('download'),
      params: attachmentFileParams(),
    })
    const contentDisposition = response.headers.get('Content-Disposition')

    expect(response.status).toBe(200)
    expect(contentDisposition).toBe(
      'attachment; filename="unsafe_Content-Type_text_html_Nama_Arsip_Kategori_2026-05-23.pdf"',
    )
    expect(contentDisposition).not.toContain('\r')
    expect(contentDisposition).not.toContain('\n')
    expect(contentDisposition).not.toContain('"Content-Type')
    expect(contentDisposition).not.toContain('.html')
    expect(contentDisposition).not.toContain('.svg')
    expect(contentDisposition).not.toContain('.exe')
    expect(contentDisposition).not.toContain('.bat')
    expect(contentDisposition).not.toContain('manual-arsip')
    expect(contentDisposition).not.toContain('test.pdf')
    expect(contentDisposition).not.toContain(TEST_STORAGE_ROOT)
    expect(contentDisposition).not.toContain('logical_path')
    expect(contentDisposition).not.toContain('storage')
    expect(JSON.stringify([...response.headers.entries()])).not.toContain('token')
  })

  it('uses fallback segments when policy segments sanitize to empty', async () => {
    await writeManualArsipAttachmentTestFile(ATTACHMENT_LOGICAL_PATH, TEST_FILE_CONTENT)
    queueSelectResults(
      [manualArsipUploadParentRow('AKTIF', {
        nama: '////',
        komponen_nama: '\r\n"',
        tanggal: 'not-a-date',
      })],
      [manualArsipAttachmentFileRow({
        judul_lampiran: '""',
        original_filename: 'photo.jpeg',
        content_type: 'image/jpeg',
      })],
    )

    const response = await attachmentDownloadGetHandler({
      request: createAttachmentFileRequest('download'),
      params: attachmentFileParams(),
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="Lampiran_Dokumen_Komponen_Tanggal.jpeg"',
    )
  })

  it('truncates long filenames while preserving extension', async () => {
    await writeManualArsipAttachmentTestFile(ATTACHMENT_LOGICAL_PATH, TEST_FILE_CONTENT)
    queueSelectResults(
      [manualArsipUploadParentRow('AKTIF')],
      [manualArsipAttachmentFileRow({
        judul_lampiran: 'x'.repeat(220),
        original_filename: 'lampiran.pdf',
        content_type: 'application/pdf',
      })],
    )

    const response = await attachmentDownloadGetHandler({
      request: createAttachmentFileRequest('download'),
      params: attachmentFileParams(),
    })
    const contentDisposition = response.headers.get('Content-Disposition') ?? ''
    const filename = contentDisposition.match(/^attachment; filename="([^"]+)"$/)?.[1] ?? ''

    expect(response.status).toBe(200)
    expect(filename.length).toBeLessThanOrEqual(180)
    expect(filename.endsWith('.pdf')).toBe(true)
    expect(contentDisposition).not.toContain('\r')
    expect(contentDisposition).not.toContain('\n')
  })
})

function createSession(roles: string[], userId: string) {
  return {
    user: {
      id: userId,
      username: 'user',
    },
    userId,
    roles,
    activeRole: roles[0],
    sessionId: 'test-session-id',
  }
}

/** validCreateBody + the required pending lampiran, for POST (create) requests. */
function validPostBody() {
  return {
    ...validCreateBody(),
    attachments: [{ url: DEFAULT_PENDING_ATTACHMENT, judul_lampiran: 'Lampiran Uji' }],
  }
}

function validCreateBody() {
  return {
    nama: 'Arsip manual uji',
    tanggal: '2026-05-22',
    keterangan: 'Keterangan arsip manual',
    fungsi_id: FUNGSI_ID,
    kegiatan_id: KEGIATAN_ID,
    komponen_id: KOMPONEN_ID,
    klasifikasi_id: KLASIFIKASI_ID,
    tahun_anggaran: 2026,
    nominal_realisasi: 1000,
    metadata: { sumber: 'manual' },
  }
}

function omit(source: Record<string, unknown>, key: string): Record<string, unknown> {
  const clone = { ...source }
  delete clone[key]
  return clone
}

function createPostRequest(body: Record<string, unknown>, origin = 'http://localhost') {
  return new Request('http://localhost/api/kasubag/manual-arsip', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
    },
    body: JSON.stringify(body),
  })
}

function createPatchRequest(body: Record<string, unknown>, origin = 'http://localhost') {
  return new Request(`http://localhost/api/kasubag/manual-arsip/${MANUAL_ARSIP_ID}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
    },
    body: JSON.stringify(body),
  })
}

function createAttachmentFileRequest(purpose: 'preview' | 'download') {
  return new Request(
    `http://localhost/api/kasubag/manual-arsip/${MANUAL_ARSIP_ID}/attachments/${ATTACHMENT_ID}/${purpose}`,
  )
}

function attachmentFileParams(overrides: Partial<{
  manualArsipId: string
  attachmentId: string
}> = {}) {
  return {
    id: overrides.manualArsipId ?? MANUAL_ARSIP_ID,
    attachmentId: overrides.attachmentId ?? ATTACHMENT_ID,
  }
}

function fungsiRow() {
  return {
    id: FUNGSI_ID,
    nama: 'Fungsi Umum',
  }
}

function kegiatanRow() {
  return {
    id: KEGIATAN_ID,
    nama: 'Kegiatan Umum',
    fungsi_id: FUNGSI_ID,
  }
}

function komponenRow() {
  return {
    id: KOMPONEN_ID,
    nama: 'Pemeliharaan',
    kegiatan_id: KEGIATAN_ID,
  }
}

function klasifikasiRow() {
  return {
    id: KLASIFIKASI_ID,
    nama: 'Klasifikasi A',
    kode: '001.02',
    isActive: true,
  }
}

function klasifikasiChildRow() {
  return {
    id: '66666666-6666-4666-8666-666666666666',
  }
}

function openBerkasRow() {
  return {
    id: BERKAS_ID,
    klasifikasiId: KLASIFIKASI_ID,
    klasifikasiKodeSnapshot: '001.02',
    klasifikasiNamaSnapshot: 'Klasifikasi A',
    statusBerkas: 'OPEN',
    statusArsip: null as string | null,
    nomorSpm: null,
    retensiAktif: null,
    retensiInaktif: null,
    masaAktifBerakhir: null,
    masaInaktifBerakhir: null,
    closedAt: null,
    closedBy: null,
    createdBy: USER_ID,
  }
}

function berkasItemRow() {
  return {
    id: BERKAS_ITEM_ID,
    berkasId: BERKAS_ID,
    sourceType: 'MANUAL',
    dokumenId: null,
    manualArsipId: MANUAL_ARSIP_ID,
    addedBy: USER_ID,
  }
}

function manualSourceRow() {
  return {
    id: MANUAL_ARSIP_ID,
    klasifikasiId: KLASIFIKASI_ID,
  }
}

function manualArsipRow(overrides: Partial<{
  nama: string
  tanggal: string
  nomor_surat: string | null
  tanggal_diarsipkan: string | null
  keterangan: string
  nominal_realisasi: string | number | null
  status_arsip: string
  fungsi_id: string
  kegiatan_id: string
  komponen_id: string
  klasifikasi_id: string | null
  klasifikasi_kode_snapshot: string | null
  klasifikasi_nama_snapshot: string | null
  retensi_aktif: string | null
  retensi_inaktif: string | null
  masa_aktif_berakhir: string | null
  masa_inaktif_berakhir: string | null
  archived_by: string | null
  metadata: Record<string, unknown>
  created_by: string
  created_at: Date
  updated_at: Date
}> = {}) {
  return {
    id: MANUAL_ARSIP_ID,
    nama: overrides.nama ?? 'Arsip manual uji',
    tanggal: overrides.tanggal ?? '2026-05-22',
    nomor_surat: overrides.nomor_surat ?? 'B-001/2026',
    tanggal_diarsipkan: overrides.tanggal_diarsipkan ?? '2026-05-24',
    keterangan: overrides.keterangan ?? 'Keterangan arsip manual',
    nominal_realisasi: overrides.nominal_realisasi ?? '1000.00',
    status_arsip: overrides.status_arsip ?? 'AKTIF',
    fungsi_id: overrides.fungsi_id ?? FUNGSI_ID,
    kegiatan_id: overrides.kegiatan_id ?? KEGIATAN_ID,
    komponen_id: overrides.komponen_id ?? KOMPONEN_ID,
    klasifikasi_id: overrides.klasifikasi_id ?? KLASIFIKASI_ID,
    klasifikasi_kode_snapshot: overrides.klasifikasi_kode_snapshot ?? '001.02',
    klasifikasi_nama_snapshot: overrides.klasifikasi_nama_snapshot ?? 'Klasifikasi A',
    retensi_aktif: overrides.retensi_aktif ?? '1 Tahun',
    retensi_inaktif: overrides.retensi_inaktif ?? '3 Tahun',
    masa_aktif_berakhir: overrides.masa_aktif_berakhir ?? '2027-05-24',
    masa_inaktif_berakhir: overrides.masa_inaktif_berakhir ?? '2030-05-24',
    archived_by: overrides.archived_by ?? USER_ID,
    metadata: overrides.metadata ?? { sumber: 'manual' },
    created_by: overrides.created_by ?? USER_ID,
    created_at: overrides.created_at ?? new Date('2026-05-22T00:00:00.000Z'),
    updated_at: overrides.updated_at ?? new Date('2026-05-22T00:00:00.000Z'),
  }
}

function manualArsipJoinedRow() {
  return {
    id: MANUAL_ARSIP_ID,
    nama: 'Arsip manual uji',
    tanggal: '2026-05-22',
    keterangan: 'Keterangan arsip manual',
    nominal_realisasi: '1000.00',
    status_arsip: 'AKTIF',
    fungsi_id: FUNGSI_ID,
    fungsi_nama: 'Fungsi Umum',
    kegiatan_id: KEGIATAN_ID,
    kegiatan_nama: 'Kegiatan Umum',
    komponen_id: KOMPONEN_ID,
    komponen_nama: 'Pemeliharaan',
    klasifikasi_id: KLASIFIKASI_ID,
    klasifikasi_nama: 'Klasifikasi A',
    klasifikasi_nama_snapshot: 'Klasifikasi A',
    metadata: {},
    created_by: USER_ID,
    created_at: new Date('2026-05-22T00:00:00.000Z'),
    updated_at: new Date('2026-05-22T00:00:00.000Z'),
  }
}

function manualArsipUploadParentRow(status_arsip: string, overrides: Partial<{
  nama: string
  tanggal: string
  komponen_nama: string | null
}> = {}) {
  return {
    id: MANUAL_ARSIP_ID,
    nama: overrides.nama ?? 'Nama Arsip',
    tanggal: overrides.tanggal ?? '2026-05-23',
    status_arsip,
    komponen_nama: overrides.komponen_nama ?? 'Kategori',
  }
}

function manualArsipEditParentRow(status_arsip: string) {
  return {
    id: MANUAL_ARSIP_ID,
    status_arsip,
  }
}

function manualArsipAttachmentRow(overrides: Partial<{
  judul_lampiran: string
  original_filename: string
  content_type: string
  size_bytes: number
}> = {}) {
  return {
    id: '77777777-7777-4777-8777-777777777777',
    judul_lampiran: overrides.judul_lampiran ?? 'Bukti Kegiatan',
    original_filename: overrides.original_filename ?? 'lampiran.pdf',
    content_type: overrides.content_type ?? 'application/pdf',
    size_bytes: overrides.size_bytes ?? 10,
    created_at: new Date('2026-05-22T00:00:00.000Z'),
  }
}

function manualArsipAttachmentFileRow(overrides: Partial<{
  judul_lampiran: string
  original_filename: string
  content_type: string
  size_bytes: number
  logical_path: string
}> = {}) {
  return {
    id: ATTACHMENT_ID,
    judul_lampiran: overrides.judul_lampiran ?? 'Bukti Kegiatan',
    original_filename: overrides.original_filename ?? 'lampiran.pdf',
    content_type: overrides.content_type ?? 'application/pdf',
    size_bytes: overrides.size_bytes ?? TEST_FILE_CONTENT.length,
    logical_path: overrides.logical_path ?? ATTACHMENT_LOGICAL_PATH,
  }
}

async function writeManualArsipAttachmentTestFile(
  logicalPath: string,
  content: string,
): Promise<void> {
  const targetPath = path.join(TEST_STORAGE_ROOT, ...logicalPath.split('/'))

  await mkdir(path.dirname(targetPath), { recursive: true })
  await writeFile(targetPath, content)
}

function queueSelectResults(...results: unknown[][]) {
  const queue = [...results]
  mocks.dbSelect.mockImplementation(() => createSelectBuilder(queue.shift() ?? []))
}

function createSelectBuilder(result: unknown[]): Record<string, unknown> {
  const query: Record<string, unknown> = {}

  query.from = vi.fn(() => query)
  query.where = vi.fn(() => query)
  query.leftJoin = vi.fn(() => query)
  query.orderBy = vi.fn(() => query)
  query.limit = vi.fn(async () => result)
  query.$dynamic = vi.fn(() => query)
  query.then = (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) => {
    return Promise.resolve(result).then(resolve, reject)
  }

  return query
}

function queueInsertResult(result: unknown[]) {
  mocks.dbInsert.mockReturnValue({
    values: mocks.insertValues.mockReturnValue({
      returning: vi.fn(async () => result),
    }),
  })
}

function queueUpdateResult(result: unknown[]) {
  const updateQuery: Record<string, unknown> = {}

  updateQuery.set = mocks.updateSet.mockReturnValue({
    where: vi.fn(() => ({
      returning: vi.fn(async () => result),
    })),
  })

  mocks.dbUpdate.mockReturnValue(updateQuery)
  // Edit dan penandaan arsip Drive berada di satu transaksi.
  mocks.dbTransaction.mockImplementation(async (operation: (tx: unknown) => Promise<unknown>) =>
    operation({ update: mocks.dbUpdate }))
}

function queueTransactionInsertResult(result: unknown[]) {
  mocks.dbTransaction.mockImplementation(async (operation: (tx: unknown) => Promise<unknown>) => {
    const tx = {
      insert: mocks.txInsert.mockReturnValue({
        values: mocks.txInsertValues.mockReturnValue({
          returning: vi.fn(async () => result),
        }),
      }),
    }

    return operation(tx)
  })
}

function queueManualArchiveCreateTransaction(options: {
  source?: { [K in keyof ReturnType<typeof manualArsipRow>]: ReturnType<typeof manualArsipRow>[K] | null }
  existingOpenBerkas?: ReturnType<typeof openBerkasRow> | null
  openBerkas?: ReturnType<typeof openBerkasRow> | null
  manualSource?: ReturnType<typeof manualSourceRow> | null
  item?: ReturnType<typeof berkasItemRow> | null
  itemError?: Error
  /** Rows returned by the manual_arsip_attachment insert (array values). */
  attachmentRows?: ReturnType<typeof manualArsipAttachmentRow>[]
  /** Runs inside the transaction before the operation (e.g. to break a pending file). */
  beforeOperation?: () => Promise<void>
  /** Simulates a failed COMMIT after the operation succeeded. */
  failCommit?: boolean
} = {}) {
  const selectedOpenBerkas = options.openBerkas === undefined
    ? options.existingOpenBerkas ?? openBerkasRow()
    : options.openBerkas
  const selectedManualSource = options.manualSource === undefined
    ? manualSourceRow()
    : options.manualSource
  const txSelectResults = [
    [klasifikasiRow()],
    [],
    options.existingOpenBerkas ? [options.existingOpenBerkas] : [],
    selectedOpenBerkas ? [selectedOpenBerkas] : [],
    selectedManualSource ? [selectedManualSource] : [],
  ]

  mocks.dbTransaction.mockImplementation(async (operation: (tx: unknown) => Promise<unknown>) => {
    const tx = {
      select: mocks.txSelect.mockImplementation(() => createSelectBuilder(txSelectResults.shift() ?? [])),
      insert: mocks.txInsert.mockImplementation(() => ({
        values: mocks.txInsertValues.mockImplementation((values: Record<string, unknown>) => {
          const builder: Record<string, unknown> = {
            returning: vi.fn(async () => {
              if (Array.isArray(values)) {
                return options.attachmentRows ?? values.map(() => manualArsipAttachmentRow())
              }

              if ('nama' in values) {
                return [options.source ?? manualArsipRow()]
              }

              if (values.statusBerkas === 'OPEN') {
                return [selectedOpenBerkas ?? openBerkasRow()]
              }

              if (values.sourceType === 'MANUAL' && 'berkasId' in values) {
                if (options.itemError) throw options.itemError

                return [options.item ?? berkasItemRow()]
              }

              return []
            }),
          }
          builder.onConflictDoNothing = mocks.txInsertOnConflictDoNothing.mockImplementation(() => builder)
          return builder
        }),
      })),
      update: mocks.txUpdate.mockImplementation(() => ({
        set: mocks.txUpdateSet.mockImplementation(() => ({
          where: vi.fn(() => ({
            returning: vi.fn(async () => []),
          })),
        })),
      })),
    }

    await options.beforeOperation?.()
    const result = await operation(tx)
    if (options.failCommit) throw new Error('commit failed')
    return result
  })
}

describe('manual arsip create with pending attachments (real filesystem)', () => {
  const PENDING_1 = `${USER_ID}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa_1778064971564_bukti_kegiatan.pdf`
  const PENDING_2 = `${USER_ID}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb_1778064971565_foto.png`
  const PDF_BYTES = '%PDF-1.4 bukti'
  const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.getLocalServerSession.mockResolvedValue(createSession(['KEPALA_SUB_BAGIAN_UMUM'], USER_ID))
    process.env.DMS_LOCAL_STORAGE_ROOT = TEST_STORAGE_ROOT
    await rm(TEST_STORAGE_ROOT, { force: true, recursive: true })
    await writePending(PENDING_1, PDF_BYTES)
    await writePending(PENDING_2, PNG_BYTES)
  })

  afterEach(async () => {
    if (ORIGINAL_STORAGE_ROOT === undefined) {
      delete process.env.DMS_LOCAL_STORAGE_ROOT
    } else {
      process.env.DMS_LOCAL_STORAGE_ROOT = ORIGINAL_STORAGE_ROOT
    }
    await rm(TEST_STORAGE_ROOT, { force: true, recursive: true })
  })

  function bodyWithAttachments() {
    return {
      ...validCreateBody(),
      attachments: [
        { url: PENDING_1, judul_lampiran: 'Bukti Kegiatan' },
        { url: PENDING_2, judul_lampiran: 'Foto Kegiatan' },
      ],
    }
  }

  it('creates the arsip, its attachment rows and moves the pending files in one transaction', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])
    queueManualArchiveCreateTransaction()

    const response = await indexHandlers.POST({ request: createPostRequest(bodyWithAttachments()) })
    const body = await response.json()

    expect(response.status).toBe(201)
    expect(body.manual_arsip.attachments).toHaveLength(2)

    const attachmentInsert = mocks.txInsertValues.mock.calls
      .map(([values]) => values)
      .find((values) => Array.isArray(values)) as Array<Record<string, unknown>>
    expect(attachmentInsert).toEqual([
      expect.objectContaining({
        manualArsipId: MANUAL_ARSIP_ID,
        judulLampiran: 'Bukti Kegiatan',
        originalFilename: 'bukti_kegiatan.pdf',
        contentType: 'application/pdf',
        sizeBytes: PDF_BYTES.length,
        createdBy: USER_ID,
      }),
      expect.objectContaining({
        judulLampiran: 'Foto Kegiatan',
        contentType: 'image/png',
      }),
    ])

    // Pending files are gone; they now live at the recorded manual-arsip paths.
    expect(await exists(PENDING_1)).toBe(false)
    expect(await exists(PENDING_2)).toBe(false)
    for (const row of attachmentInsert) {
      expect(row.logicalPath).toMatch(new RegExp(`^manual-arsip/${USER_ID}/${MANUAL_ARSIP_ID}/[0-9a-f-]{36}\\.(pdf|png)$`))
      expect(await exists(row.logicalPath as string)).toBe(true)
    }
  })

  it('rejects a missing pending file before writing anything, naming the lampiran', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])
    queueManualArchiveCreateTransaction()
    await rm(physical(PENDING_2), { force: true })

    const response = await indexHandlers.POST({ request: createPostRequest(bodyWithAttachments()) })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: 'Lampiran "Foto Kegiatan" tidak ditemukan di penyimpanan sementara (kemungkinan sudah terhapus atau kedaluwarsa). '
        + 'Hapus lampiran tersebut, unggah ulang filenya, lalu simpan kembali.',
    })
    expect(mocks.dbTransaction).not.toHaveBeenCalled()
    expect(await exists(PENDING_1)).toBe(true)
  })

  it('rejects a pending file that belongs to another user', async () => {
    const otherUsersFile = '99999999-9999-4999-8999-999999999999/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa_1778064971566_x.pdf'
    await writePending(otherUsersFile, PDF_BYTES)
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])

    const response = await indexHandlers.POST({
      request: createPostRequest({
        ...validCreateBody(),
        attachments: [{ url: otherUsersFile, judul_lampiran: 'Bukan Milik Saya' }],
      }),
    })

    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain('"Bukan Milik Saya" tidak valid atau bukan milik akun Anda')
    expect(await exists(otherUsersFile)).toBe(true)
  })

  it('rolls back and returns every file to pending when a move fails mid-way', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])
    // The second pending file disappears after the pre-check, inside the transaction.
    queueManualArchiveCreateTransaction({ beforeOperation: () => rm(physical(PENDING_2), { force: true }) })

    const response = await indexHandlers.POST({ request: createPostRequest(bodyWithAttachments()) })

    expect(response.status).toBe(400)
    expect(await exists(PENDING_1)).toBe(true)
    expect(await listManualArsipFiles()).toEqual([])
  })

  it('returns moved files to pending when the commit fails', async () => {
    queueSelectResults([fungsiRow()], [kegiatanRow()], [komponenRow()], [klasifikasiRow()])
    queueManualArchiveCreateTransaction({ failCommit: true })

    const response = await indexHandlers.POST({ request: createPostRequest(bodyWithAttachments()) })

    expect(response.status).toBe(500)
    expect(await exists(PENDING_1)).toBe(true)
    expect(await exists(PENDING_2)).toBe(true)
    expect(await listManualArsipFiles()).toEqual([])
  })

  it('rejects an arsip without attachments (minimal 1 lampiran, like pengajuan)', async () => {
    for (const body of [validCreateBody(), { ...validCreateBody(), attachments: [] }]) {
      const response = await indexHandlers.POST({ request: createPostRequest(body) })

      expect(response.status).toBe(400)
      expect((await response.json()).error).toBe('Minimal 1 lampiran wajib diunggah')
    }
    expect(mocks.dbTransaction).not.toHaveBeenCalled()
  })

  it('rejects the same pending file used twice and more than twenty attachments', async () => {
    const duplicate = await indexHandlers.POST({
      request: createPostRequest({
        ...validCreateBody(),
        attachments: [
          { url: PENDING_1, judul_lampiran: 'A' },
          { url: PENDING_1, judul_lampiran: 'B' },
        ],
      }),
    })
    expect(duplicate.status).toBe(400)
    expect((await duplicate.json()).error).toBe('File lampiran yang sama tidak boleh dipakai dua kali')

    const tooMany = await indexHandlers.POST({
      request: createPostRequest({
        ...validCreateBody(),
        attachments: Array.from({ length: 21 }, (_, index) => ({ url: `${USER_ID}/x_${1778064971560 + index}_a.pdf`, judul_lampiran: `L${index}` })),
      }),
    })
    expect(tooMany.status).toBe(400)
    expect((await tooMany.json()).error).toBe('Maksimal 20 lampiran')
  })

  function physical(logicalPath: string) {
    return path.join(TEST_STORAGE_ROOT, ...logicalPath.split('/'))
  }

  async function writePending(logicalPath: string, content: string | Uint8Array) {
    await mkdir(path.dirname(physical(logicalPath)), { recursive: true })
    await writeFile(physical(logicalPath), content)
  }

  async function exists(logicalPath: string) {
    try {
      return (await stat(physical(logicalPath))).isFile()
    } catch {
      return false
    }
  }

  async function listManualArsipFiles() {
    try {
      return await readdir(path.join(TEST_STORAGE_ROOT, 'manual-arsip', USER_ID, MANUAL_ARSIP_ID))
    } catch {
      return []
    }
  }
})
