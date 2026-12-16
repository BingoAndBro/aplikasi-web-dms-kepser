# Memeriksa keadaan server DMS. Hanya membaca dan tidak menampilkan rahasia, jadi hasilnya aman difoto.
param([string]$Aplikasi = "D:\dms-kepser", [string]$Kontainer = "kepser-postgres", [string]$Cadangan = "E:\backup-dms", [int]$Port = 3000)
$ErrorActionPreference = "SilentlyContinue"
function Show-Baris($nama, $isi) { Write-Host ("{0,-20}: {1}" -f $nama, $isi) }

Show-Baris "Versi aplikasi" (git -C $Aplikasi log -1 --format="%h %ad %s" --date=short)
$db = docker ps -a --filter "name=^$Kontainer$" --format "{{.Status}}"
Show-Baris "Basis data" $(if ($db) { $db } else { "TIDAK DITEMUKAN. Docker Desktop mungkin belum menyala" })
$proses = Get-NetTCPConnection -LocalPort $Port -State Listen | Select-Object -First 1 | ForEach-Object { Get-Process -Id $_.OwningProcess }
Show-Baris "Aplikasi" $(if ($proses) { "menyala sejak $($proses.StartTime.ToString('yyyy-MM-dd HH:mm'))" } else { "MATI" })
$alamat = Get-Content "$Aplikasi\.env" | Where-Object { $_ -match '^APP_URL=' } | ForEach-Object { $_.Substring(8) }
Show-Baris "Alamat di .env" $alamat
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notlike 'vEthernet*' } |
  ForEach-Object { Show-Baris "Alamat komputer ini" "$($_.IPAddress) ($($_.InterfaceAlias), $($_.PrefixOrigin))" }
Get-PSDrive -PSProvider FileSystem | Where-Object Used | ForEach-Object { Show-Baris "Ruang kosong $($_.Name):" "$([math]::Round($_.Free / 1GB, 1)) GB" }
Show-Baris "Cadangan terakhir" $(if (Test-Path "$Cadangan\riwayat.txt") { Get-Content "$Cadangan\riwayat.txt" -Tail 1 } else { "tidak ditemukan di $Cadangan" })

$kode = 0
try {
  Invoke-WebRequest "http://localhost:$Port/api/auth/login" -Method Post -ContentType 'application/json' -Headers @{ Origin = "http://localhost:$Port" } -Body '{"identifier":"cek.koneksi","password":"cek-koneksi"}' -UseBasicParsing -ErrorAction Stop | Out-Null
} catch { $kode = [int]$_.Exception.Response.StatusCode }
$arti = switch ($kode) {
  401 { "SEHAT. Aplikasi dan basis data berjalan" }
  429 { "SEHAT, tetapi terlalu sering dicoba. Tunggu 15 menit" }
  500 { "BASIS DATA BERMASALAH. Aplikasinya menyala" }
  0   { "APLIKASI MATI" }
  default { "tidak dikenal" }
}
Show-Baris "Uji sambungan" "$kode = $arti"
