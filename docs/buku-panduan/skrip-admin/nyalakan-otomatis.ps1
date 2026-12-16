# Membuat start-dms.cmd dan pintasannya di folder Startup Windows, lalu menyalakan DMS.
param(
  [string]$Aplikasi = "D:\dms-kepser",
  [string]$FolderPintasan = [Environment]::GetFolderPath('Startup')
)
$ErrorActionPreference = "Stop"
$perintah = @(
  '@echo off'
  'title DMS Kepser - JANGAN DITUTUP'
  "cd /d $Aplikasi"
  'if not exist logs mkdir logs'
  'echo DMS Kepser sedang berjalan. Jangan tutup jendela ini.'
  'node --env-file=.env .output\server\index.mjs >> logs\dms.log 2>&1'
  ''
) -join "`r`n"
[IO.File]::WriteAllText("$Aplikasi\start-dms.cmd", $perintah)
$pintasan = (New-Object -ComObject WScript.Shell).CreateShortcut("$FolderPintasan\DMS Kepser.lnk")
$pintasan.TargetPath = "$Aplikasi\start-dms.cmd"
$pintasan.WorkingDirectory = $Aplikasi
$pintasan.WindowStyle = 7
$pintasan.Save()
Start-Process "$Aplikasi\start-dms.cmd" -WindowStyle Minimized
Write-Host "DMS dinyalakan dan akan menyala sendiri setiap kali akun Windows ini login." -ForegroundColor Green
