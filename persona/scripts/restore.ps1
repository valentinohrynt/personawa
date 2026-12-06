param([Parameter(Mandatory=$true)][string]$BackupDir)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$pgDump = Join-Path $BackupDir "postgres.sql"
$gowaTar = Join-Path $BackupDir "gowa_storages.tar.gz"
if (-not (Test-Path $pgDump)) { Write-Error "Missing $pgDump" }

Write-Host "Restoring PostgreSQL from $pgDump..." -ForegroundColor Cyan
Get-Content $pgDump -Raw | docker compose exec -T postgres psql -U persona -d persona
if ($LASTEXITCODE -ne 0) { Write-Error "PostgreSQL restore failed." }

if (Test-Path $gowaTar) {
  Write-Host "Restoring GOWA session storage..." -ForegroundColor Cyan
  docker compose run --rm -T -v "${BackupDir}:/backup" --entrypoint tar gowa -xzf /backup/gowa_storages.tar.gz -C /app/storages
}

Write-Host "Restore complete. Run .\scripts\restart.ps1." -ForegroundColor Green
