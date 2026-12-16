# Membuat konfigurasi server baru: .env, .env.migration, berkas Docker, dan folder lampiran.
# Server baru   :  .\siapkan-konfigurasi.ps1 -Ip 192.168.1.10
# Pindah server :  .\siapkan-konfigurasi.ps1 -Ip 192.168.1.10 -DariCadangan E:\backup-dms\20261216-1700
param(
  [Parameter(Mandatory)][ValidatePattern('^\d{1,3}(\.\d{1,3}){3}$')][string]$Ip,
  [string]$DariCadangan = "",
  [string]$Aplikasi = "D:\dms-kepser",
  [string]$Lampiran = "D:\dms-data\storage"
)
$ErrorActionPreference = "Stop"
$docker = "$Aplikasi\infra\docker\postgres"
if (-not (Test-Path "$Aplikasi\package.json")) { Write-Host "BERHENTI: aplikasi tidak ada di $Aplikasi." -ForegroundColor Red; exit 1 }
if (Test-Path "$Aplikasi\.env") { Write-Host "BERHENTI: .env sudah ada. DMS pernah disiapkan di komputer ini." -ForegroundColor Red; exit 1 }

if ($DariCadangan) {
  if (-not (Test-Path "$DariCadangan\.env")) { Write-Host "BERHENTI: tidak ada .env di $DariCadangan." -ForegroundColor Red; exit 1 }
  $isi = [IO.File]::ReadAllText("$DariCadangan\.env")
  $sandi = [regex]::Match($isi, '(?m)^DATABASE_URL="?postgres(?:ql)?://kepser:([^@]+)@').Groups[1].Value
  if (-not $sandi) { Write-Host "BERHENTI: DATABASE_URL di cadangan tidak dikenali." -ForegroundColor Red; exit 1 }
  $isi = $isi -replace '(?m)^(APP_URL|DMS_PUBLIC_BASE_URL)=http://[^:/\r\n]+', "`$1=http://$Ip"
} else {
  $sandi = node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
  $kunci = node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
  $isi = @(
    "DATABASE_URL=postgresql://kepser:$sandi@localhost:5433/kepser"
    "DMS_LOCAL_STORAGE_ROOT=$($Lampiran.Replace('\', '/'))"
    "DMS_FILE_TOKEN_SECRET=$kunci"
    "HOST=0.0.0.0"
    "PORT=3000"
    "APP_URL=http://${Ip}:3000"
    "DMS_PUBLIC_BASE_URL=http://${Ip}:3000"
    "DMS_SESSION_COOKIE_SECURE=false"
    ""
  ) -join "`r`n"
}
if (-not $DariCadangan) { New-Item -ItemType Directory -Force $Lampiran | Out-Null }
[IO.File]::WriteAllText("$Aplikasi\.env", $isi)
[IO.File]::WriteAllText("$Aplikasi\.env.migration", $isi)
[IO.File]::WriteAllText("$docker\.env", "POSTGRES_PASSWORD=$sandi")
Copy-Item "$PSScriptRoot\docker-compose.server.yml" "$docker\docker-compose.server.yml" -Force
Write-Host "Konfigurasi selesai dibuat untuk alamat http://${Ip}:3000" -ForegroundColor Green
