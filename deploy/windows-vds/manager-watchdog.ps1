[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][int]$ManagerProcessId,
    [Parameter(Mandatory = $true)][string]$ManagerStartedAt
)

$ErrorActionPreference = 'SilentlyContinue'
$expectedStart = [DateTime]::Parse($ManagerStartedAt).ToUniversalTime()

while ($true) {
    $manager = Get-Process -Id $ManagerProcessId -ErrorAction SilentlyContinue
    if (-not $manager) { break }
    if ([Math]::Abs(($manager.StartTime.ToUniversalTime() - $expectedStart).TotalSeconds) -ge 3) { break }
    Start-Sleep -Seconds 1
}

# The manager may have been closed with the window X, so cleanup must live in
# this independent process. stop.ps1 only stops web/test/Caddy; VPN stays up.
try {
    & (Join-Path $PSScriptRoot 'stop.ps1') -Quiet -NoProgress
} catch {
    $root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
    $logDirectory = Join-Path $root '.vds\logs'
    New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
    "$(Get-Date -Format o) Manager watchdog cleanup failed: $($_.Exception.Message)" |
        Add-Content -LiteralPath (Join-Path $logDirectory 'manager-watchdog.log') -Encoding UTF8
}
