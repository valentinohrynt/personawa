$ErrorActionPreference = "Stop"
try {
  $res = Invoke-RestMethod -Uri "http://localhost:8080/health" -TimeoutSec 5
  Write-Host "API Health: $($res.status)" -ForegroundColor Green
} catch {
  Write-Error "Health check failed: $_"
}
