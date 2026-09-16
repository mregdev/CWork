[CmdletBinding()]
param([string]$Name = '')

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-CWorkAdministrator
if (-not $Name) { $Name = (Read-Host 'Erisimi kaldirilacak VPN kullanici adi').Trim() }
Write-CWorkProgress -Percent 15 -Status 'VPN kullanicisi denetleniyor'
$settingsPath = Join-Path (Get-CWorkRoot) '.vds\wireguard\server.json'
$original = Get-Content -LiteralPath $settingsPath -Raw
$settings = $original | ConvertFrom-Json
$remaining = @(@($settings.peers) | Where-Object { $_.name -ine $Name })
if ($remaining.Count -eq @($settings.peers).Count) { throw 'Bu adla bir VPN kullanicisi bulunamadi.' }
$settings.peers = $remaining
try {
    Write-CWorkProgress -Percent 50 -Status 'WireGuard sunucu ayari guncelleniyor'
    Save-CWorkWireGuardSettings -Settings $settings
    Update-CWorkWireGuardTunnel
} catch {
    Set-Content -LiteralPath $settingsPath -Value $original -Encoding UTF8
    try { Update-CWorkWireGuardTunnel } catch {}
    throw
}
$clientPath = Join-Path (Get-CWorkRoot) ".vds\vpn-clients\$Name.conf"
Remove-Item -LiteralPath $clientPath -Force -ErrorAction SilentlyContinue
Write-Host "$Name kullanicisinin VPN erisimi kaldirildi." -ForegroundColor Yellow
Write-CWorkProgress -Percent 100 -Status 'VPN erisimi kaldirildi'
