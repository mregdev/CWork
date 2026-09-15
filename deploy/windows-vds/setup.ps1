[CmdletBinding()]
param(
    [string]$PublicIp = '',
    [int]$WireGuardPort = 51820,
    [switch]$SkipStartupTask,
    [switch]$SkipStart
)

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-CWorkAdministrator
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Refresh-CWorkPath {
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = "$machine;$user"
}

function Invoke-CWorkDownload {
    param([string]$Uri, [string]$OutFile)
    Write-Host "Indiriliyor: $Uri"
    Invoke-WebRequest -UseBasicParsing -Uri $Uri -OutFile $OutFile
}

function Install-CWorkVCRuntime {
    $runtimeKey = 'HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64'
    $runtime = Get-ItemProperty -LiteralPath $runtimeKey -ErrorAction SilentlyContinue
    $runtimeVersion = $null
    if ($runtime -and $runtime.Installed -eq 1 -and $runtime.Version) {
        try { $runtimeVersion = [version](([string]$runtime.Version).TrimStart('v')) } catch {}
    }

    # Modern workerd surumleri guncel Visual C++ v14 calisma zamani ister.
    # Eski Windows Server kurulumlarindaki onceki v14 paketlerini yerinde guncelle.
    if ($runtimeVersion -and $runtimeVersion -ge [version]'14.40.0.0') {
        Write-Host "Microsoft Visual C++ Runtime hazir: $runtimeVersion"
        return
    }

    $installerPath = Join-Path $script:setupTemp 'vc_redist.x64.exe'
    Invoke-CWorkDownload -Uri 'https://aka.ms/vc14/vc_redist.x64.exe' -OutFile $installerPath
    $signature = Get-AuthenticodeSignature -LiteralPath $installerPath
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Microsoft Corporation') {
        throw 'Microsoft Visual C++ Runtime dijital imzasi dogrulanamadi.'
    }

    $installer = Start-Process -FilePath $installerPath -ArgumentList @('/install', '/quiet', '/norestart') -Wait -PassThru
    if ($installer.ExitCode -notin @(0, 1638, 3010)) {
        throw "Microsoft Visual C++ Runtime kurulumu basarisiz (kod $($installer.ExitCode))."
    }
    if ($installer.ExitCode -eq 3010) {
        Write-Warning 'Microsoft Visual C++ Runtime kuruldu. Sunucuyu yeniden baslatin, sonra ayni Kurulum.ps1 komutunu tekrar calistirin.'
        exit 3010
    }

    $runtime = Get-ItemProperty -LiteralPath $runtimeKey -ErrorAction SilentlyContinue
    if (-not $runtime -or $runtime.Installed -ne 1) {
        throw 'Microsoft Visual C++ Runtime kuruldu ancak dogrulanamadi.'
    }
    Write-Host "Microsoft Visual C++ Runtime hazir: $($runtime.Version)"
}

function Install-CWorkNode {
    $usable = $false
    $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($nodeCommand) {
        try { $usable = ([version]((& $nodeCommand.Source --version).TrimStart('v'))) -ge [version]'22.13.0' } catch {}
    }
    if ($usable) { Write-Host "Node.js hazir: $(& $nodeCommand.Source --version)"; return }

    $index = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json'
    $release = $index | Where-Object { $_.version -like 'v22.*' -and $_.files -contains 'win-x64-msi' } | Select-Object -First 1
    if (-not $release) { throw 'Node.js 22 LTS paketi bulunamadi.' }
    $msiName = "node-$($release.version)-x64.msi"
    $msiPath = Join-Path $script:setupTemp $msiName
    $sumPath = Join-Path $script:setupTemp 'SHASUMS256.txt'
    $base = "https://nodejs.org/dist/$($release.version)"
    Invoke-CWorkDownload -Uri "$base/$msiName" -OutFile $msiPath
    Invoke-CWorkDownload -Uri "$base/SHASUMS256.txt" -OutFile $sumPath
    $expected = ((Select-String -LiteralPath $sumPath -Pattern "\s$([regex]::Escape($msiName))$").Line -split '\s+')[0].ToUpperInvariant()
    $actual = (Get-FileHash -LiteralPath $msiPath -Algorithm SHA256).Hash
    if (-not $expected -or $actual -ne $expected) { throw 'Node.js paketinin SHA256 dogrulamasi basarisiz.' }
    $installer = Start-Process msiexec.exe -ArgumentList @('/i', $msiPath, '/qn', '/norestart') -Wait -PassThru
    if ($installer.ExitCode -notin @(0, 3010)) { throw "Node.js kurulumu basarisiz (kod $($installer.ExitCode))." }
    Refresh-CWorkPath
}

function Install-CWorkGit {
    if (Get-Command git.exe -ErrorAction SilentlyContinue) { Write-Host "Git hazir: $(& git.exe --version)"; return }
    $release = Invoke-RestMethod -Headers @{ 'User-Agent' = 'CWork53-Setup' } -Uri 'https://api.github.com/repos/git-for-windows/git/releases/latest'
    $asset = $release.assets | Where-Object { $_.name -match '^Git-[0-9.]+-64-bit\.exe$' } | Select-Object -First 1
    if (-not $asset) { throw 'Git for Windows kurulum paketi bulunamadi.' }
    $installerPath = Join-Path $script:setupTemp $asset.name
    Invoke-CWorkDownload -Uri $asset.browser_download_url -OutFile $installerPath
    $signature = Get-AuthenticodeSignature -LiteralPath $installerPath
    if ($signature.Status -ne 'Valid') { throw 'Git for Windows dijital imzasi dogrulanamadi.' }
    $installer = Start-Process -FilePath $installerPath -ArgumentList @('/VERYSILENT', '/NORESTART', '/NOCANCEL', '/SP-') -Wait -PassThru
    if ($installer.ExitCode -ne 0) { throw "Git kurulumu basarisiz (kod $($installer.ExitCode))." }
    Refresh-CWorkPath
}

function Install-CWorkCaddy {
    param([string]$Destination)
    $target = Join-Path $Destination 'caddy.exe'
    if (Test-Path -LiteralPath $target -PathType Leaf) { Write-Host 'Caddy hazir.'; return }
    $release = Invoke-RestMethod -Headers @{ 'User-Agent' = 'CWork53-Setup' } -Uri 'https://api.github.com/repos/caddyserver/caddy/releases/latest'
    $asset = $release.assets | Where-Object { $_.name -match '^caddy_[0-9.]+_windows_amd64\.zip$' } | Select-Object -First 1
    if (-not $asset) { throw 'Caddy Windows paketi bulunamadi.' }
    $zip = Join-Path $script:setupTemp $asset.name
    Invoke-CWorkDownload -Uri $asset.browser_download_url -OutFile $zip
    if ($asset.digest -and $asset.digest -like 'sha256:*') {
        $expected = $asset.digest.Substring(7).ToUpperInvariant()
        if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $expected) { throw 'Caddy paketinin SHA256 dogrulamasi basarisiz.' }
    }
    $extract = Join-Path $script:setupTemp 'caddy'
    Expand-Archive -LiteralPath $zip -DestinationPath $extract -Force
    Copy-Item -LiteralPath (Join-Path $extract 'caddy.exe') -Destination $target
}

function Install-CWorkWireGuard {
    $wireguard = Join-Path $env:ProgramFiles 'WireGuard\wireguard.exe'
    $wg = Join-Path $env:ProgramFiles 'WireGuard\wg.exe'
    if ((Test-Path -LiteralPath $wireguard -PathType Leaf) -and (Test-Path -LiteralPath $wg -PathType Leaf)) {
        Write-Host 'WireGuard hazir.'
        return
    }
    $listing = Invoke-WebRequest -UseBasicParsing -Uri 'https://download.wireguard.com/windows-client/'
    $matches = [regex]::Matches($listing.Content, 'wireguard-amd64-([0-9.]+)\.msi')
    $versions = @($matches | ForEach-Object { [pscustomobject]@{ Name = $_.Value; Version = [version]$_.Groups[1].Value } } | Sort-Object Version -Descending -Unique)
    if ($versions.Count -eq 0) { throw 'WireGuard Windows MSI paketi bulunamadi.' }
    $msiName = $versions[0].Name
    $msiPath = Join-Path $script:setupTemp $msiName
    Invoke-CWorkDownload -Uri "https://download.wireguard.com/windows-client/$msiName" -OutFile $msiPath
    $signature = Get-AuthenticodeSignature -LiteralPath $msiPath
    if ($signature.Status -ne 'Valid') { throw 'WireGuard dijital imzasi dogrulanamadi.' }
    $installer = Start-Process msiexec.exe -ArgumentList @('/i', $msiPath, '/qn', '/norestart', 'DO_NOT_LAUNCH=1') -Wait -PassThru
    if ($installer.ExitCode -notin @(0, 3010)) { throw "WireGuard kurulumu basarisiz (kod $($installer.ExitCode))." }
    if (-not (Test-Path -LiteralPath $wireguard -PathType Leaf)) { throw 'WireGuard kuruldu ancak komut dosyasi bulunamadi.' }
}

function Get-CWorkWslExe {
    $modern = Join-Path $env:ProgramFiles 'WSL\wsl.exe'
    if (Test-Path -LiteralPath $modern -PathType Leaf) { return $modern }
    $command = Get-Command wsl.exe -ErrorAction Stop
    return $command.Source
}

function Update-CWorkWsl {
    $wslExe = Get-CWorkWslExe
    & $wslExe --update --web-download
    if ($LASTEXITCODE -eq 0) { return }

    Write-Host 'Windows Server inbox WSL surumu eski; Microsoft WSL MSI paketi kuruluyor...' -ForegroundColor Cyan
    $release = Invoke-RestMethod -Headers @{ 'User-Agent' = 'CWork53-Setup' } -Uri 'https://api.github.com/repos/microsoft/WSL/releases/latest'
    $asset = $release.assets | Where-Object { $_.name -match '\.x64\.msi$' } | Select-Object -First 1
    if (-not $asset) { throw 'Microsoft WSL x64 MSI paketi bulunamadi.' }
    $msiPath = Join-Path $script:setupTemp $asset.name
    Invoke-CWorkDownload -Uri $asset.browser_download_url -OutFile $msiPath
    if ($asset.digest -and $asset.digest -like 'sha256:*') {
        $expected = $asset.digest.Substring(7).ToUpperInvariant()
        if ((Get-FileHash -LiteralPath $msiPath -Algorithm SHA256).Hash -ne $expected) { throw 'Microsoft WSL paketinin SHA256 dogrulamasi basarisiz.' }
    }
    $signature = Get-AuthenticodeSignature -LiteralPath $msiPath
    if ($signature.Status -ne 'Valid') { throw 'Microsoft WSL paketinin dijital imzasi dogrulanamadi.' }
    $installer = Start-Process msiexec.exe -ArgumentList @('/i', $msiPath, '/qn', '/norestart') -Wait -PassThru
    if ($installer.ExitCode -notin @(0, 3010)) { throw "Microsoft WSL kurulumu basarisiz (kod $($installer.ExitCode))." }
    if ($installer.ExitCode -eq 3010) {
        Write-Warning 'Microsoft WSL kuruldu. Sunucuyu yeniden baslatin, sonra ayni Kurulum.ps1 komutunu tekrar calistirin.'
        exit 3010
    }
}

function Initialize-CWorkWsl {
    $changed = $false
    foreach ($feature in @('Microsoft-Windows-Subsystem-Linux', 'VirtualMachinePlatform')) {
        $state = Get-WindowsOptionalFeature -Online -FeatureName $feature
        if ($state.State -ne 'Enabled') {
            Write-Host "$feature etkinlestiriliyor..."
            Enable-WindowsOptionalFeature -Online -FeatureName $feature -All -NoRestart | Out-Null
            $changed = $true
        }
    }
    if ($changed) {
        Write-Warning 'WSL2 ozellikleri etkinlestirildi. Sunucuyu yeniden baslatin, sonra ayni Kurulum.ps1 komutunu tekrar calistirin.'
        exit 3010
    }

    Update-CWorkWsl
    $wslExe = Get-CWorkWslExe
    & $wslExe --set-default-version 2
    if ($LASTEXITCODE -ne 0) { throw 'WSL2 varsayilan surum olarak ayarlanamadi. VDS saglayicisinda nested virtualization acik olmali.' }

    $distributions = @(& $wslExe --list --quiet) | ForEach-Object { ($_ -replace "`0", '').Trim() } | Where-Object { $_ }
    if ($distributions -notcontains 'Ubuntu') {
        Write-Host 'Ubuntu WSL2 kuruluyor...'
        & $wslExe --install --distribution Ubuntu --no-launch --web-download
        if ($LASTEXITCODE -ne 0) {
            & $wslExe --install --distribution Ubuntu --no-launch
        }
        if ($LASTEXITCODE -ne 0) { throw 'Ubuntu WSL kurulumu tamamlanamadi. Sunucuyu yeniden baslatip kurulumu tekrar deneyin.' }
    }

    $ubuntuRow = @(& $wslExe --list --verbose) |
        ForEach-Object { ($_ -replace "`0", '').Trim() } |
        Where-Object { $_ -match '^\*?\s*Ubuntu\s+.+\s+([12])$' } |
        Select-Object -First 1
    $ubuntuVersion = if ($ubuntuRow -and $ubuntuRow -match '([12])$') { [int]$Matches[1] } else { 0 }
    if ($ubuntuVersion -ne 2) {
        # Calisan dagitimi donusturmeye calismak WSL_E_VM_MODE_INVALID_STATE verebilir.
        & $wslExe --terminate Ubuntu 2>$null
        Start-Sleep -Seconds 2
        & $wslExe --set-version Ubuntu 2
        if ($LASTEXITCODE -ne 0) {
            & $wslExe --shutdown
            Start-Sleep -Seconds 3
            & $wslExe --set-version Ubuntu 2
        }
        if ($LASTEXITCODE -ne 0) { throw 'Ubuntu WSL2 bicimine gecirilemedi. Sunucuyu yeniden baslatin ve nested virtualization destegini kontrol edin.' }
    } else {
        Write-Host 'Ubuntu zaten WSL2 biciminde.'
    }

    $linuxPackages = @('bubblewrap', 'build-essential', 'binutils', 'clang', 'git', 'coreutils', 'findutils', 'gawk', 'sed')
    & $wslExe -d Ubuntu -u root --exec /usr/bin/env 'DEBIAN_FRONTEND=noninteractive' /usr/bin/apt-get update
    if ($LASTEXITCODE -ne 0) { throw 'Ubuntu paket listesi guncellenemedi.' }
    & $wslExe -d Ubuntu -u root --exec /usr/bin/env 'DEBIAN_FRONTEND=noninteractive' /usr/bin/apt-get install -y @linuxPackages
    if ($LASTEXITCODE -ne 0) { throw 'Ubuntu test araclari kurulurken hata olustu.' }

    & $wslExe -d Ubuntu -u root --exec /usr/bin/id -u cwork 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
        & $wslExe -d Ubuntu -u root --exec /usr/sbin/useradd -m -s /bin/bash cwork
        if ($LASTEXITCODE -ne 0) { throw 'Ubuntu cwork kullanicisi olusturulamadi.' }
    }

    # Kabuk icinde tirnak ve \n tasimak Windows PowerShell 5.1'de bozulabildigi icin
    # wsl.conf dosyasini Windows'ta gercek LF satir sonlariyla olusturup Linux'a kuruyoruz.
    $windowsWslConfig = Join-Path $script:setupTemp 'wsl.conf'
    $utf8NoBom = New-Object Text.UTF8Encoding($false)
    [IO.File]::WriteAllText($windowsWslConfig, "[user]`ndefault=cwork`n[interop]`nappendWindowsPath=false`n", $utf8NoBom)
    if ($windowsWslConfig -notmatch '^([A-Za-z]):\\(.*)$') { throw 'Gecici WSL ayar dosyasi yolu donusturulemedi.' }
    $wslDrive = $Matches[1].ToLowerInvariant()
    $wslTail = $Matches[2].Replace('\', '/')
    $linuxWslConfig = "/mnt/$wslDrive/$wslTail"
    & $wslExe -d Ubuntu -u root --exec /usr/bin/install -m 0644 $linuxWslConfig /etc/wsl.conf
    if ($LASTEXITCODE -ne 0) { throw 'Ubuntu wsl.conf ayari yazilamadi.' }

    & $wslExe --terminate Ubuntu
    Start-Sleep -Seconds 2
    $sandboxUidOutput = @(& $wslExe -d Ubuntu -u cwork --exec /usr/bin/id -u 2>$null)
    $sandboxUidExitCode = $LASTEXITCODE
    $sandboxUidText = (($sandboxUidOutput -join '') -replace "`0", '').Trim()
    $sandboxUid = 0
    if ($sandboxUidExitCode -ne 0 -or -not [int]::TryParse($sandboxUidText, [ref]$sandboxUid) -or $sandboxUid -eq 0) {
        throw 'Ubuntu guvenli cwork hesabi dogrulanamadi.'
    }
    foreach ($command in @('bwrap', 'gcc', 'clang', 'nm', 'git', 'find', 'sort', 'awk', 'sed', 'stat', 'readlink', 'cmp', 'timeout', 'prlimit')) {
        & $wslExe -d Ubuntu -u cwork --exec /usr/bin/test -x "/usr/bin/$command"
        if ($LASTEXITCODE -ne 0) { throw "WSL2 test araci eksik: $command" }
    }
    Write-Host 'WSL2 guvenli test ortami hazir.'
}

function Write-CWorkProxyConfig {
    param([string]$VpnAddress, [string]$Destination)
    $content = @"
{
    admin 127.0.0.1:2019
    auto_https off
}

http://${VpnAddress}:80 {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3000
    header -Server
}
"@
    Set-Content -LiteralPath $Destination -Value $content -Encoding UTF8
}

function Register-CWorkStartupTask {
    param([string]$ScriptPath)
    $account = "$env:USERDOMAIN\$env:USERNAME"
    $credential = Get-Credential -UserName $account -Message 'CWork 53 sunucu acilisinda otomatik baslasin diye bu Windows hesabinin parolasini girin.'
    if (-not $credential) { throw 'Otomatik baslatma gorevi icin Windows kimlik bilgisi gerekli.' }
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($credential.Password)
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    try {
        $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$ScriptPath`" -Quiet"
        $trigger = New-ScheduledTaskTrigger -AtStartup
        $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan)
        Register-ScheduledTask -TaskName 'CWork53' -Action $action -Trigger $trigger -Settings $settings `
            -User $credential.UserName -Password $plain -RunLevel Highest -Force | Out-Null
    } finally {
        if ($pointer -and $pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
        $plain = $null
    }
}

$os = Get-CimInstance Win32_OperatingSystem
if ([int]$os.BuildNumber -lt 20348) {
    throw 'Guvenli kod test motoru icin Windows Server 2022 (build 20348) veya Windows Server 2025 gereklidir. Windows Server 2019 desteklenmiyor.'
}

if ($WireGuardPort -lt 1024 -or $WireGuardPort -gt 65535) { throw 'WireGuard portu 1024-65535 araliginda olmali.' }
if (-not $PublicIp) {
    $detectedIp = ''
    try { $detectedIp = ([string](Invoke-RestMethod -Uri 'https://api.ipify.org' -TimeoutSec 10)).Trim() } catch {}
    $answer = (Read-Host "VDS genel IPv4 adresi [$detectedIp]").Trim()
    $PublicIp = if ($answer) { $answer } else { $detectedIp }
}
$parsedIp = $null
if (-not [Net.IPAddress]::TryParse($PublicIp, [ref]$parsedIp) -or $parsedIp.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork) {
    throw 'Gecerli bir genel IPv4 adresi girilmedi.'
}

$root = Get-CWorkRoot
$vds = Join-Path $root '.vds'
$bin = Join-Path $vds 'bin'
$script:setupTemp = Join-Path ([IO.Path]::GetTempPath()) ("cwork53-setup-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $script:setupTemp -Force | Out-Null
New-Item -ItemType Directory -Path $bin -Force | Out-Null

try {
    Initialize-CWorkWsl
    Install-CWorkVCRuntime
    Install-CWorkNode
    Install-CWorkGit
    Install-CWorkCaddy -Destination $bin
    Install-CWorkWireGuard

    Set-Location -LiteralPath $root
    & npm.cmd ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm bagimlilik kurulumu basarisiz.' }
    & npm.cmd run build:vds
    if ($LASTEXITCODE -ne 0) { throw 'Uretim derlemesi basarisiz.' }
    & npm.cmd run db:migrate
    if ($LASTEXITCODE -ne 0) { throw 'Yerel veritabani migrasyonu basarisiz.' }

    $tokenPath = Join-Path $vds 'setup-token.txt'
    if (-not (Test-Path -LiteralPath $tokenPath -PathType Leaf)) {
        $bytes = New-Object byte[] 32
        [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
        $token = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
        Set-Content -LiteralPath $tokenPath -Value $token -Encoding ASCII
        & icacls.exe $tokenPath /inheritance:r /grant:r "${env:USERNAME}:F" 'Administrators:F' 'SYSTEM:F' | Out-Null
    }

    $vpnDirectory = Join-Path $vds 'wireguard'
    New-Item -ItemType Directory -Path $vpnDirectory -Force | Out-Null
    $vpnSettingsPath = Join-Path $vpnDirectory 'server.json'
    if (Test-Path -LiteralPath $vpnSettingsPath -PathType Leaf) {
        $vpnSettings = Get-Content -LiteralPath $vpnSettingsPath -Raw | ConvertFrom-Json
        $vpnSettings.publicIp = $PublicIp
        $vpnSettings.listenPort = $WireGuardPort
    } else {
        $wg = Get-CWorkWgExe
        $serverPrivate = (& $wg genkey).Trim()
        $serverPublic = ($serverPrivate | & $wg pubkey).Trim()
        if (-not $serverPrivate -or -not $serverPublic) { throw 'WireGuard sunucu anahtari olusturulamadi.' }
        $vpnSettings = [pscustomobject]@{
            publicIp = $PublicIp
            listenPort = $WireGuardPort
            serverAddress = '10.53.0.1'
            prefixLength = 24
            serverPrivateKey = $serverPrivate
            serverPublicKey = $serverPublic
            peers = @()
        }
    }
    Save-CWorkWireGuardSettings -Settings $vpnSettings
    Update-CWorkWireGuardTunnel

    [pscustomobject]@{
        accessMode = 'wireguard-private'
        publicUrl = 'http://10.53.0.1'
        secureTransport = $false
        vpnAddress = '10.53.0.1'
        vpnNetwork = '10.53.0.0/24'
        publicIp = $PublicIp
        wireGuardPort = $WireGuardPort
        installedAt = (Get-Date).ToUniversalTime().ToString('o')
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $vds 'config.json') -Encoding UTF8
    Write-CWorkProxyConfig -VpnAddress '10.53.0.1' -Destination (Join-Path $vds 'Caddyfile')

    foreach ($oldRule in @('CWork 53 TCP 80', 'CWork 53 TCP 443', 'CWork 53 WireGuard', 'CWork 53 VPN Web')) {
        Get-NetFirewallRule -DisplayName $oldRule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    }
    New-NetFirewallRule -DisplayName 'CWork 53 WireGuard' -Direction Inbound -Action Allow -Protocol UDP -LocalPort $WireGuardPort -Profile Any | Out-Null
    New-NetFirewallRule -DisplayName 'CWork 53 VPN Web' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 80 `
        -LocalAddress '10.53.0.1' -RemoteAddress '10.53.0.0/24' -Profile Any | Out-Null

    if (-not $SkipStartupTask) { Register-CWorkStartupTask -ScriptPath (Join-Path $PSScriptRoot 'start.ps1') }
    if (-not $SkipStart) { & (Join-Path $PSScriptRoot 'start.ps1') }

    Write-Host ''
    Write-Host 'KURULUM TAMAMLANDI' -ForegroundColor Green
    Write-Host 'VPN icindeki site adresi: http://10.53.0.1'
    Write-Host "VDS WireGuard endpoint: ${PublicIp}:$WireGuardPort/UDP"
    Write-Host "Ilk yonetici kurulum anahtari: $((Get-Content -LiteralPath (Join-Path $vds 'setup-token.txt') -Raw).Trim())" -ForegroundColor Yellow
    Write-Host 'Simdi VPN-Kullanici-Ekle.cmd ile kendiniz ve her arkadasiniz icin ayri baglanti dosyasi olusturun.' -ForegroundColor Cyan
    Write-Host 'Bu anahtari ilk hesap olusturulduktan sonra guvenli bir yerde saklayin; internette paylasmayin.'
} finally {
    if (Test-Path -LiteralPath $script:setupTemp) { Remove-Item -LiteralPath $script:setupTemp -Recurse -Force -ErrorAction SilentlyContinue }
}
