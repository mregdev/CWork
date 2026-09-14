. (Join-Path $PSScriptRoot 'common.ps1')

$config = Get-CWorkConfig
$state = Get-CWorkState
$rows = @()
if ($state) {
    foreach ($entry in @($state.processes)) {
        $rows += [pscustomobject]@{ Islem = $entry.name; PID = $entry.pid; Calisiyor = (Test-CWorkProcessIdentity -Entry $entry) }
    }
}
if ($rows.Count -gt 0) { $rows | Format-Table -AutoSize } else { Write-Host 'Kayitli servis islemi yok.' }
Write-Host "Web:       $(if (Test-CWorkHttp -Uri 'http://127.0.0.1:3000/login') { 'hazir' } else { 'kapali' })"
Write-Host "Test:      $(if (Test-CWorkHttp -Uri 'http://127.0.0.1:43142/health') { 'hazir' } else { 'kapali' })"
Write-Host "VPN:       $((Get-Service -Name 'WireGuardTunnel$CWork53' -ErrorAction SilentlyContinue).Status)"
Write-Host "Site:      $($config.publicUrl) (yalnizca VPN icinden)"
$vpnSettingsPath = Join-Path (Get-CWorkRoot) '.vds\wireguard\server.json'
if (Test-Path -LiteralPath $vpnSettingsPath) {
    $vpn = Get-Content -LiteralPath $vpnSettingsPath -Raw | ConvertFrom-Json
    Write-Host "Endpoint:  $($vpn.publicIp):$($vpn.listenPort)/UDP"
    Write-Host "VPN uyeleri: $(@($vpn.peers).Count)"
    @($vpn.peers) | Select-Object name,address,createdAt | Format-Table -AutoSize
}
