[CmdletBinding()]
param([switch]$Quiet, [switch]$NoProgress)

. (Join-Path $PSScriptRoot 'common.ps1')
. (Join-Path $PSScriptRoot 'runtime.ps1')
Assert-CWorkAdministrator

$managerProcessId = 0
if (-not [int]::TryParse([string]$env:CWORK53_MANAGER_PID, [ref]$managerProcessId) -or
    -not (Get-Process -Id $managerProcessId -ErrorAction SilentlyContinue)) {
    throw 'Site yalnizca CWork-Yonetim.cmd penceresinden baslatilabilir.'
}

$root = Get-CWorkRoot
$runtimeRoot = Get-CWorkRuntimeRoot -Root $root
$config = Get-CWorkConfig
$statePath = Join-Path $root '.vds\state.json'
$tokenPath = Join-Path $root '.vds\setup-token.txt'
$logDirectory = Join-Path $root '.vds\logs'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$existingState = Get-CWorkState

function Write-CWorkStartupProgress {
    param(
        [Parameter(Mandatory = $true)][string]$Message,
        [Parameter(Mandatory = $true)][int]$Percent
    )
    if (-not $NoProgress) { Write-CWorkProgress -Percent $Percent -Status $Message }
    if (-not $Quiet) { Write-Host $Message -ForegroundColor DarkCyan }
}

Write-CWorkStartupProgress 'WireGuard VPN denetleniyor...' 8
$wireGuardService = Get-Service -Name 'WireGuardTunnel$CWork53' -ErrorAction SilentlyContinue
if (-not $wireGuardService) { throw 'CWork53 WireGuard servisi bulunamadi. Kurulum.ps1 dosyasini yeniden calistirin.' }
if ($wireGuardService.Status -ne 'Running') { Start-Service -Name 'WireGuardTunnel$CWork53' }
$vpnReady = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    if (Get-NetIPAddress -AddressFamily IPv4 -IPAddress '10.53.0.1' -ErrorAction SilentlyContinue) { $vpnReady = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $vpnReady) { throw 'WireGuard VPN adresi hazir olmadi. WireGuard servis gunlugunu kontrol edin.' }
Write-CWorkStartupProgress 'WireGuard VPN hazir.' 24

if ($existingState) {
    $allAlive = $true
    foreach ($entry in @($existingState.processes)) {
        if (-not (Test-CWorkProcessIdentity -Entry $entry)) { $allAlive = $false }
    }
    if ($allAlive -and (Test-CWorkTcpPort -Port 3000) -and
        (Test-CWorkHttp -Uri 'http://127.0.0.1:43142/health' -TimeoutSec 2) -and
        (Test-CWorkTcpPort -Port 80)) {
        if (-not $Quiet) { Write-Host "CWork 53 zaten acik: $($config.publicUrl)" -ForegroundColor Green }
        if (-not $NoProgress) { Write-CWorkProgress -Percent 100 -Status 'Site zaten acik' }
        return
    }
    & (Join-Path $PSScriptRoot 'stop.ps1') -Quiet -NoProgress
}

$requiredPorts = @(80, 3000, 43142)
if ($config.secureTransport) { $requiredPorts += 443 }
foreach ($port in $requiredPorts) {
    $owner = Get-CWorkPortOwner -Port $port
    if ($owner) { throw "$port numarali port baska bir islem tarafindan kullaniliyor (PID $owner)." }
}

if (-not (Test-Path -LiteralPath (Join-Path $runtimeRoot 'dist\server\wrangler.json') -PathType Leaf)) {
    throw 'Uretim derlemesi bulunamadi. Kurulum.ps1 dosyasini yeniden calistirin.'
}
if (-not (Test-Path -LiteralPath $tokenPath -PathType Leaf)) {
    throw 'Ilk yonetici kurulum anahtari bulunamadi. Kurulum.ps1 dosyasini yeniden calistirin.'
}

New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
$token = (Get-Content -LiteralPath $tokenPath -Raw).Trim()
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$started = @()

try {
    $env:CWORK_DATA_ROOT = $root
    Write-CWorkStartupProgress 'Guvenli test motoru baslatiliyor...' 38
    $runner = Start-Process -FilePath $node -ArgumentList @((Join-Path $runtimeRoot 'tools\evaluator-server.mjs')) `
        -WorkingDirectory $root -RedirectStandardOutput (Join-Path $logDirectory "runner-$stamp.out.log") `
        -RedirectStandardError (Join-Path $logDirectory "runner-$stamp.err.log") -WindowStyle Hidden -PassThru
    $started += [pscustomobject]@{ name = 'runner'; pid = $runner.Id; startedAt = $runner.StartTime.ToUniversalTime().ToString('o') }

    $wrangler = Join-Path $runtimeRoot 'node_modules\wrangler\bin\wrangler.js'
    $webArguments = @(
        $wrangler, 'dev', '--config', (Join-Path $runtimeRoot 'dist\server\wrangler.json'),
        '--ip', '127.0.0.1', '--port', '3000', '--persist-to', (Join-Path $root '.wrangler\state'),
        '--var', "CWORK_SETUP_TOKEN:$token"
    )
    Write-CWorkStartupProgress 'Web uygulamasi baslatiliyor...' 53
    $web = Start-Process -FilePath $node -ArgumentList $webArguments -WorkingDirectory $root `
        -RedirectStandardOutput (Join-Path $logDirectory "web-$stamp.out.log") `
        -RedirectStandardError (Join-Path $logDirectory "web-$stamp.err.log") -WindowStyle Hidden -PassThru
    $started += [pscustomobject]@{ name = 'web'; pid = $web.Id; startedAt = $web.StartTime.ToUniversalTime().ToString('o') }

    $caddy = Join-Path $root '.vds\bin\caddy.exe'
    Write-CWorkStartupProgress 'VPN web gecidi baslatiliyor...' 68
    $proxy = Start-Process -FilePath $caddy -ArgumentList @('run', '--config', (Join-Path $root '.vds\Caddyfile'), '--adapter', 'caddyfile') `
        -WorkingDirectory $root -RedirectStandardOutput (Join-Path $logDirectory "caddy-$stamp.out.log") `
        -RedirectStandardError (Join-Path $logDirectory "caddy-$stamp.err.log") -WindowStyle Hidden -PassThru
    $started += [pscustomobject]@{ name = 'caddy'; pid = $proxy.Id; startedAt = $proxy.StartTime.ToUniversalTime().ToString('o') }

    [pscustomobject]@{ startedAt = (Get-Date).ToUniversalTime().ToString('o'); processes = $started } |
        ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statePath -Encoding UTF8

    $webReady = $false
    $runnerReady = $false
    Write-CWorkStartupProgress 'Web ve test motoru baglanti denetimi yapiliyor...' 82
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        foreach ($entry in $started) {
            if (-not (Test-CWorkProcessIdentity -Entry $entry)) {
                throw "$($entry.name) islemi baslatildiktan sonra kapandi. .vds\logs klasorundeki en yeni $($entry.name) hata gunlugunu kontrol edin."
            }
        }
        if (-not $webReady) { $webReady = (Test-CWorkTcpPort -Port 3000) -and (Test-CWorkTcpPort -Port 80) }
        # Opening the TCP port is not enough: the process can be alive while
        # WSL, the cwork user or Bubblewrap is unavailable. /health returns 503
        # until an actual sandbox probe succeeds.
        if (-not $runnerReady) {
            $runnerReady = Test-CWorkHttp -Uri 'http://127.0.0.1:43142/health' -TimeoutSec 2
        }
        if ($webReady -and $runnerReady) { break }
        if (-not $Quiet -and $attempt % 5 -eq 0) {
            $webState = if ($webReady) { 'hazir' } else { 'bekleniyor' }
            $runnerState = if ($runnerReady) { 'hazir' } else { 'bekleniyor' }
            Write-Host "Baslatma suruyor · Web: $webState · Test: $runnerState" -ForegroundColor Yellow
        }
        Start-Sleep -Seconds 1
    }
    if (-not $webReady) { throw 'Web uygulamasi zamaninda baglanti kabul etmedi. .vds\logs klasorunu kontrol edin.' }
    if (-not $runnerReady) { throw 'Guvenli test motoru zamaninda baglanti kabul etmedi. WSL2 ve Bubblewrap kurulumunu kontrol edin.' }

    if (-not $Quiet) {
        Write-Host "CWork 53 hazir: $($config.publicUrl)" -ForegroundColor Green
        Write-Host 'Genel internete yalnizca WireGuard UDP portu acik olmali. TCP 80/443/3000/43142 kapali kalmalidir.'
    }
    if (-not $NoProgress) { Write-CWorkProgress -Percent 100 -Status 'Site hazir' }
} catch {
    foreach ($entry in $started) {
        if (Test-CWorkProcessIdentity -Entry $entry) { Stop-CWorkProcessTree -ProcessId ([int]$entry.pid) }
    }
    Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
    throw
}
