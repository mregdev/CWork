[CmdletBinding()]
param([switch]$Quiet, [switch]$NoProgress)

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-CWorkAdministrator
if (-not $NoProgress) { Write-CWorkProgress -Percent 10 -Status 'Site islemleri durduruluyor' }

$root = Get-CWorkRoot
$statePath = Join-Path $root '.vds\state.json'
$state = Get-CWorkState
if (-not $state) {
    if (-not $Quiet) { Write-Host 'CWork 53 zaten kapali.' }
    if (-not $NoProgress) { Write-CWorkProgress -Percent 100 -Status 'Site kapali' }
    return
}

$stopped = 0
foreach ($entry in @($state.processes) | Sort-Object { if ($_.name -eq 'caddy') { 0 } elseif ($_.name -eq 'web') { 1 } else { 2 } }) {
    if (Test-CWorkProcessIdentity -Entry $entry) {
        Stop-CWorkProcessTree -ProcessId ([int]$entry.pid)
        $stopped++
    }
}
Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
if (-not $Quiet) { Write-Host "CWork 53 kapatildi ($stopped ana islem)." -ForegroundColor Yellow }
if (-not $NoProgress) { Write-CWorkProgress -Percent 100 -Status 'Site kapatildi' }
