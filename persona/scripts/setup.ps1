$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

Write-Host "=== Persona Windows Setup ===" -ForegroundColor Cyan
foreach ($cmd in @("docker", "git", "node")) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    Write-Error "Missing prerequisite: '$cmd'. Install Docker Desktop (WSL 2 backend), Git, and Node.js LTS first."
  }
}

$prevEAP = $ErrorActionPreference
$ErrorActionPreference = "Continue"
docker info *> $null
$dockerOk = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevEAP
if (-not $dockerOk) {
  Write-Error "Docker daemon is not running. Start Docker Desktop and wait for WSL 2 engine readiness."
}

$EnvFile = Join-Path $Root ".env"
if (-not (Test-Path $EnvFile)) {
  Copy-Item (Join-Path $Root ".env.example") $EnvFile
  $encKey = -join ((1..32) | ForEach-Object { "{0:x2}" -f (Get-Random -Maximum 256) })
  $sessSecret = -join ((1..32) | ForEach-Object { "{0:x2}" -f (Get-Random -Maximum 256) })
  $whSecret = -join ((1..24) | ForEach-Object { "{0:x2}" -f (Get-Random -Maximum 256) })
  (Get-Content $EnvFile) `
    -replace "replace-with-64-hex-chars-or-32-byte-secret", $encKey `
    -replace "replace-with-long-random-session-secret", $sessSecret `
    -replace "replace-with-gowa-webhook-secret", $whSecret | Set-Content $EnvFile
  Write-Host "Generated .env with fresh random encryption, session, and webhook secrets." -ForegroundColor Green
  Write-Host "IMPORTANT: Edit .env to set OWNER_PASSWORD, POSTGRES_PASSWORD, REDIS_PASSWORD, and GOWA_BASIC_AUTH_PASS before production use." -ForegroundColor Yellow
} else {
  Write-Host ".env already exists; preserving existing configuration."
}

New-Item -ItemType Directory -Force -Path (Join-Path $Root "backups") | Out-Null
Write-Host "Setup complete. Run .\scripts\start.ps1 to launch Persona." -ForegroundColor Green
