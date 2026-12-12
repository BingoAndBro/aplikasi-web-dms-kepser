type NonMaterialFields = {
  is_non_material?: boolean | null
  jenis_permintaan_id?: string | null
  kategori_permintaan_id?: string | null
  detail_permintaan_id?: string | null
}

/**
 * Satu-satunya penentu Material/Non-Material dari sebuah baris dokumen. Rantai
 * permintaan yang kosong hanya dipakai menebak baris lama yang is_non_material-nya
 * NULL: dokumen jalur KETUA_TIM bernilai `false` dengan rantai kosong, dan itu material.
 */
export function isDokumenNonMaterial(dok: NonMaterialFields): boolean {
  if (typeof dok.is_non_material === 'boolean') return dok.is_non_material

  return !dok.jenis_permintaan_id && !dok.kategori_permintaan_id && !dok.detail_permintaan_id
}
