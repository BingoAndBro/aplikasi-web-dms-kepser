# Mencari lampiran yang tercatat di basis data tetapi filenya tidak ada di server, beserta folder salinannya di Google Drive.
# Hanya membaca; tidak mengubah apa pun.
# Pemakaian:  powershell -ExecutionPolicy Bypass -File D:\dms-kepser\docs\buku-panduan\skrip-admin\periksa-lampiran.ps1
param(
  [string]$Lampiran  = "D:\dms-data\storage",
  [string]$Kontainer = "kepser-postgres",
  [string]$Hasil     = "D:\dms-kepser\logs\lampiran-hilang.csv"
)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$sql = @"
COPY (
  WITH file AS (
    SELECT 'DOKUMEN' AS sumber, d.id AS dokumen_id, d.judul, d.tanggal, l->>'nama' AS lampiran, l->>'url' AS lokasi, l->>'url' AS kunci
    FROM dokumen.dokumen_transaksi d, jsonb_array_elements(d.lampiran_urls) l
    WHERE d.lampiran_dibersihkan_at IS NULL AND d.status <> 'DIBATALKAN'
    UNION ALL
    SELECT 'MANUAL_ARSIP', m.id, m.nama, m.tanggal::text, a.judul_lampiran, a.logical_path, a.id::text
    FROM arsip.manual_arsip m JOIN arsip.manual_arsip_attachment a ON a.manual_arsip_id = m.id
  )
  SELECT f.judul, f.tanggal, f.lampiran, f.lokasi, coalesce(dr.url, '') AS folder_drive, coalesce(dr.nama_file, '') AS nama_di_drive
  FROM file f
  LEFT JOIN LATERAL (
    SELECT g.url, af.nama_file FROM app.drive_arsip_dokumen ad
    JOIN app.drive_folder g ON g.id = ad.folder_id
    JOIN app.drive_arsip_file af ON af.arsip_dokumen_id = ad.id AND af.sumber_kunci = f.kunci AND af.status = 'TERUNGGAH'
    WHERE ad.sumber = f.sumber AND ad.sumber_id = f.dokumen_id LIMIT 1
  ) dr ON true
  WHERE NOT EXISTS (
    SELECT 1 FROM arsip.berkas_arsip_item i JOIN arsip.berkas_arsip b ON b.id = i.berkas_id
    WHERE b.status_arsip = 'DIMUSNAHKAN' AND (i.dokumen_id = f.dokumen_id OR i.manual_arsip_id = f.dokumen_id)
  )
  ORDER BY f.tanggal, f.judul
) TO STDOUT WITH (FORMAT csv, HEADER);
"@
if (-not (Test-Path $Lampiran)) { Write-Host "Folder $Lampiran tidak ada. Pulihkan seluruh foldernya dari cadangan."; exit 1 }
$baris = $sql | docker exec -i $Kontainer psql -U kepser -d kepser -q -v ON_ERROR_STOP=1
if ($LASTEXITCODE -ne 0) { Write-Host "Basis data tidak bisa dibaca. Periksa Docker Desktop."; exit 1 }
$semua  = @($baris | ConvertFrom-Csv)
$hilang = @($semua | Where-Object { -not (Test-Path -LiteralPath (Join-Path $Lampiran $_.lokasi)) })
Write-Host "Lampiran tercatat : $($semua.Count)"
Write-Host "Tidak ada di server: $($hilang.Count)"
if ($hilang.Count -eq 0) { exit 0 }
Write-Host "Ada salinan di Drive: $(@($hilang | Where-Object folder_drive).Count)"
New-Item -ItemType Directory -Force (Split-Path $Hasil) | Out-Null
$hilang | Select-Object judul, tanggal, lampiran, @{ n = 'simpan_sebagai'; e = { Join-Path $Lampiran $_.lokasi.Replace('/', '\') } }, folder_drive, nama_di_drive |
  Export-Csv $Hasil -NoTypeInformation -Encoding UTF8 -Delimiter ';'
Write-Host "Daftarnya: $Hasil"
