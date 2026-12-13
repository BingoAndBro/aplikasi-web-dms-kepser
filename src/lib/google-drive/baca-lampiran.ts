// Server-only module. Do not import from client components.
//
// Membaca lampiran yang akan diunggah ke arsip. Path fisik tidak pernah keluar dari modul ini.
// Status dokumennya sudah diperiksa pemanggil (keadaanArsipSeharusnya) tepat sebelum ini.
import { readFile, stat } from 'node:fs/promises'
import { DRIVE_MAX_FILE_BYTES } from '#/lib/google-drive/config'
import { getLocalStorageRoot, resolvePhysicalStoragePath } from '#/lib/storage/local-storage-paths'

/** null: filenya tidak ada, bukan file biasa, path-nya tidak aman, atau lebih dari 5 MB. */
export async function bacaLampiran(logicalPath: string): Promise<Buffer | null> {
  try {
    const physicalPath = resolvePhysicalStoragePath(getLocalStorageRoot(), logicalPath)
    const info = await stat(physicalPath)
    if (!info.isFile() || info.size > DRIVE_MAX_FILE_BYTES) return null
    return await readFile(physicalPath)
  } catch {
    return null
  }
}
