# Stops whatever is listening on the dev port (default 3001) so a stale dev server can never keep serving old code to friends.
# Usage: npm run stop:dev          (or: npm run stop:dev -- 3000)
param([int]$Port = 3001)
$conns = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
if (-not $conns) { Write-Host "Nothing is listening on port $Port."; exit 0 }
foreach ($procId in ($conns | Select-Object -ExpandProperty OwningProcess -Unique)) {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$procId"
  Write-Host "Stopping process $procId on port $Port : $($p.CommandLine)"
  & taskkill /PID $procId /T /F | Out-Null
}
Start-Sleep -Seconds 1
if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) { Write-Host "Port $Port is STILL in use."; exit 1 }
Write-Host "Port $Port is free."
