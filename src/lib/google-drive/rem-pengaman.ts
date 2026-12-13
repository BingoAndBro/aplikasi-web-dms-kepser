// Rem pengaman pemeriksaan arsip. Murni.
//
// Banyak item yang hilang sekaligus hampir selalu berarti salah konfigurasi (mis. Client ID Google
// diganti, sehingga semua file tidak terlihat), bukan orang yang menghapusnya. Tanpa rem, DMS akan
// mengunggah ulang seluruh arsip dan mengganti semua link.

const BATAS_ITEM_HILANG = 20
const BATAS_BAGIAN_HILANG = 0.1

/** `disetujui`: jumlah hilang yang sudah dilihat dan disetujui ADMIN untuk dibuat ulang. */
export function remAktif({ hilang, total, disetujui = 0 }: { hilang: number; total: number; disetujui?: number }): boolean {
  return hilang > BATAS_ITEM_HILANG && hilang > total * BATAS_BAGIAN_HILANG && hilang > disetujui
}
