$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)
Write-Host "Re-running database migrations & seed verification..." -ForegroundColor Cyan
docker compose exec -T api node packages/database/dist/migrate.js
Write-Host "Reindex/migration check complete." -ForegroundColor Green
