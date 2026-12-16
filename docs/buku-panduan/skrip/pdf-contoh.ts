/** PDF satu halaman yang seluruhnya ASCII, cukup untuk contoh lampiran dan pratinjau. */
export function pdfContoh(judul: string, rincian: string[]): Buffer {
  const esc = (t: string) => t.replace(/[^\x20-\x7e]/g, ' ').replace(/[\\()]/g, m => `\\${m}`)
  const teks = (x: number, y: number, ukuran: number, isi: string, font = 'F1') => `BT /${font} ${ukuran} Tf ${x} ${y} Td (${esc(isi)}) Tj ET`
  const garis = (y: number) => `0.75 G 60 ${y} m 535 ${y} l S`
  const isi = [
    teks(60, 780, 11, 'BADAN PUSAT STATISTIK', 'F2'),
    teks(60, 764, 11, 'KABUPATEN KEPULAUAN SERIBU', 'F2'),
    '2 w', garis(752), '0.8 w',
    teks(60, 705, 20, judul.toUpperCase(), 'F2'),
    ...rincian.map((r, i) => teks(60, 665 - i * 22, 12, r)),
    ...Array.from({ length: 9 }, (_, i) => garis(540 - i * 26)),
    teks(360, 250, 11, 'Pulau Pramuka, 2026'),
    teks(360, 180, 11, '(tanda tangan contoh)'),
    '0.85 g', teks(150, 90, 12, 'Dokumen contoh untuk buku panduan, bukan dokumen asli'),
  ].join('\n')
  const obj = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${isi.length} >>\nstream\n${isi}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  ]
  let out = '%PDF-1.4\n'
  const letak = obj.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p })
  const xref = out.length
  out += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${letak.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${obj.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}
