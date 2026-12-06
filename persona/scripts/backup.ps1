param([int]$RetainCount = 7)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$Dir = Join-Path $Root "backups\$Stamp"
New-Item -ItemType Directory -Force -Path $Dir | Out-Null

$pgDump = Join-Path $Dir "postgres.sql"
docker compose exec -T postgres pg_dump -U persona persona > $pgDump
if ($LASTEXITCODE -ne 0 -or (Get-Item $pgDump).Length -lt 100) {
  Write-Error "PostgreSQL backup verification failed. Previous backups preserved."
}

$gowaTar = Join-Path $Dir "gowa_storages.tar.gz"
docker compose run --rm -T -v "${Dir}:/backup" --entrypoint tar gowa -czf /backup/gowa_storages.tar.gz -C /app/storages .
if ($LASTEXITCODE -ne 0) { Write-Error "GOWA session backup failed." }

Copy-Item ".env" (Join-Path $Dir ".env.bak") -ErrorAction SilentlyContinue
Write-Host "Verified backup created at $Dir" -ForegroundColor Green

# Prune old backups ONLY after verified new backup succeeds
$old = Get-ChildItem (Join-Path $Root "backups") -Directory | Sort-Object Name -Descending | Select-Object -Skip $RetainCount
foreach ($o in $old) { Remove-Item -Recurse -Force -LiteralPath $o.FullName }
