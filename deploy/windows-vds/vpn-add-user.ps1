[CmdletBinding()]
param([string]$Name = '')

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-CWorkAdministrator
if (-not $Name) { $Name = (Read-Host 'VPN kullanici adi (ornek: mreg)').Trim() }
if ($Name -notmatch '^[A-Za-z0-9_-]{2,32}$') { throw 'Kullanici adi 2-32 karakter olmali; yalnizca harf, rakam, _ ve - kullanilabilir.' }
Write-CWorkProgress -Percent 10 -Status 'VPN kullanici kaydi denetleniyor'

$settingsPath = Join-Path (Get-CWorkRoot) '.vds\wireguard\server.json'
$original = Get-Content -LiteralPath $settingsPath -Raw
$settings = $original | ConvertFrom-Json
if (@($settings.peers) | Where-Object { $_.name -ieq $Name }) { throw 'Bu adla bir VPN kullanicisi zaten var.' }

$used = @($settings.peers) | ForEach-Object { [int](($_.address -split '\.')[3]) }
$lastOctet = 2..254 | Where-Object { $used -notcontains $_ } | Select-Object -First 1
if (-not $lastOctet) { throw 'VPN adres havuzu dolu.' }
$clientAddress = "10.53.0.$lastOctet"
Write-CWorkProgress -Percent 32 -Status 'WireGuard anahtarlari olusturuluyor'
$clientPrivate = Invoke-CWorkWg -Command 'genkey'
$clientPublic = Invoke-CWorkWg -Command 'pubkey' -InputText $clientPrivate
$preshared = Invoke-CWorkWg -Command 'genpsk'
if (-not $clientPrivate -or -not $clientPublic -or -not $preshared) { throw 'WireGuard anahtarlari olusturulamadi.' }

$peer = [pscustomobject]@{ name = $Name; address = $clientAddress; publicKey = $clientPublic; presharedKey = $preshared; createdAt = (Get-Date).ToUniversalTime().ToString('o') }
$settings.peers = @($settings.peers) + $peer
try {
    Write-CWorkProgress -Percent 58 -Status 'WireGuard sunucu ayari guncelleniyor'
    Save-CWorkWireGuardSettings -Settings $settings
    Update-CWorkWireGuardTunnel
} catch {
    Set-Content -LiteralPath $settingsPath -Value $original -Encoding UTF8
    try { Update-CWorkWireGuardTunnel } catch {}
    throw
}

$clientDirectory = Join-Path (Get-CWorkRoot) '.vds\vpn-clients'
Write-CWorkProgress -Percent 82 -Status 'Kullanici baglanti dosyasi hazirlaniyor'
New-Item -ItemType Directory -Path $clientDirectory -Force | Out-Null
$clientPath = Join-Path $clientDirectory "$Name.conf"
@"
[Interface]
PrivateKey = $clientPrivate
Address = $clientAddress/32

[Peer]
PublicKey = $($settings.serverPublicKey)
PresharedKey = $preshared
Endpoint = $($settings.publicIp):$($settings.listenPort)
AllowedIPs = $($settings.serverAddress)/32
PersistentKeepalive = 25
"@ | Set-Content -LiteralPath $clientPath -Encoding ASCII
& icacls.exe $clientPath /inheritance:r /grant:r "${env:USERNAME}:F" 'Administrators:F' 'SYSTEM:F' | Out-Null
Write-Host "VPN kullanicisi eklendi: $Name ($clientAddress)" -ForegroundColor Green
Write-Host "Arkadasina yalnizca su dosyayi guvenli bicimde ver: $clientPath" -ForegroundColor Yellow
Write-Host 'Dosyayi WireGuard uygulamasinda Import tunnel(s) from file ile ice aktarip Activate secmelidir.'
Write-CWorkProgress -Percent 100 -Status 'VPN kullanicisi hazir'
