$ErrorActionPreference = 'Stop'

function Get-CWorkRoot {
    return [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
}

function Test-CWorkAdministrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Assert-CWorkAdministrator {
    if (-not (Test-CWorkAdministrator)) {
        throw 'Bu komutu Yonetici olarak acilmis PowerShell penceresinde calistirin.'
    }
}

function Get-CWorkConfig {
    $path = Join-Path (Get-CWorkRoot) '.vds\config.json'
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw 'VDS kurulumu bulunamadi. Once Kurulum.ps1 dosyasini calistirin.'
    }
    return Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
}

function Get-CWorkState {
    $path = Join-Path (Get-CWorkRoot) '.vds\state.json'
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
    try { return Get-Content -LiteralPath $path -Raw | ConvertFrom-Json } catch { return $null }
}

function Disable-CWorkStartupTask {
    $task = Get-ScheduledTask -TaskName 'CWork53' -ErrorAction SilentlyContinue
    if (-not $task) { return $false }
    Unregister-ScheduledTask -TaskName 'CWork53' -Confirm:$false
    return $true
}

function Test-CWorkProcessIdentity {
    param([Parameter(Mandatory = $true)]$Entry)
    try {
        $process = Get-Process -Id ([int]$Entry.pid) -ErrorAction Stop
        $expected = [DateTime]::Parse([string]$Entry.startedAt).ToUniversalTime()
        return [Math]::Abs(($process.StartTime.ToUniversalTime() - $expected).TotalSeconds) -lt 3
    } catch { return $false }
}

function Test-CWorkHttp {
    param([Parameter(Mandatory = $true)][string]$Uri, [int]$TimeoutSec = 5)
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $Uri -TimeoutSec $TimeoutSec
        return $response.StatusCode -ge 200 -and $response.StatusCode -lt 500
    } catch {
        if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -lt 500) { return $true }
        return $false
    }
}

function Test-CWorkTcpPort {
    param(
        [Parameter(Mandatory = $true)][int]$Port,
        [string]$Address = '127.0.0.1',
        [int]$TimeoutMs = 750
    )
    $client = New-Object Net.Sockets.TcpClient
    $waitHandle = $null
    try {
        $connection = $client.BeginConnect($Address, $Port, $null, $null)
        $waitHandle = $connection.AsyncWaitHandle
        if (-not $waitHandle.WaitOne($TimeoutMs, $false)) { return $false }
        $client.EndConnect($connection)
        return $true
    } catch {
        return $false
    } finally {
        if ($waitHandle) { $waitHandle.Dispose() }
        $client.Dispose()
    }
}

function Get-CWorkPortOwner {
    param([Parameter(Mandatory = $true)][int]$Port)
    $connection = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($connection) { return [int]$connection.OwningProcess }
    return $null
}

function Stop-CWorkProcessTree {
    param([Parameter(Mandatory = $true)][int]$ProcessId)
    $children = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$ProcessId" -ErrorAction SilentlyContinue)
    foreach ($child in $children) { Stop-CWorkProcessTree -ProcessId ([int]$child.ProcessId) }
    Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue
}

function Stop-CWorkProcessesForMaintenance {
    param([Parameter(Mandatory = $true)][string]$RootPath)

    $statePath = Join-Path $RootPath '.vds\state.json'
    $state = Get-CWorkState
    if ($state) {
        foreach ($entry in @($state.processes)) {
            if (Test-CWorkProcessIdentity -Entry $entry) {
                Stop-CWorkProcessTree -ProcessId ([int]$entry.pid)
            }
        }
        Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
    }

    # Eksik/eski state dosyasi varsa da yalnizca bu CWork klasorunden
    # calisan Node, workerd ve Caddy sureclerini sonlandir.
    $rootPattern = [regex]::Escape([IO.Path]::GetFullPath($RootPath).TrimEnd('\'))
    $projectProcesses = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
        $_.Name -in @('node.exe', 'workerd.exe', 'caddy.exe') -and
        $_.CommandLine -and $_.CommandLine -match $rootPattern
    })
    foreach ($process in $projectProcesses) {
        Stop-CWorkProcessTree -ProcessId ([int]$process.ProcessId)
    }
    if ($state -or $projectProcesses.Count -gt 0) {
        Write-Host 'Bagimlilik yenilemesi icin acik CWork islemleri kapatildi.'
        Start-Sleep -Seconds 2
    }
}

function Install-CWorkNpmDependencies {
    param([Parameter(Mandatory = $true)][string]$RootPath)

    for ($attempt = 1; $attempt -le 3; $attempt++) {
        Stop-CWorkProcessesForMaintenance -RootPath $RootPath
        & npm.cmd ci --no-audit --no-fund
        if ($LASTEXITCODE -eq 0) { return }
        if ($attempt -lt 3) {
            Write-Warning "npm bagimliliklari kilit nedeniyle kurulamadi; yeniden deneniyor ($attempt/3)."
            Start-Sleep -Seconds (2 * $attempt)
        }
    }
    throw 'npm bagimlilik kurulumu uc denemede tamamlanamadi.'
}

function Write-CWorkProgress {
    param(
        [Parameter(Mandatory = $true)][ValidateRange(0, 100)][int]$Percent,
        [Parameter(Mandatory = $true)][string]$Status
    )

    $singleLineStatus = $Status.Replace("`r", ' ').Replace("`n", ' ')
    [Console]::Out.WriteLine("::CWORK_PROGRESS::$Percent::$singleLineStatus")
}

function Get-CWorkWireGuardExe {
    $path = Join-Path $env:ProgramFiles 'WireGuard\wireguard.exe'
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw 'WireGuard kurulu degil. Kurulum.ps1 dosyasini yeniden calistirin.' }
    return $path
}

function Get-CWorkWgExe {
    $path = Join-Path $env:ProgramFiles 'WireGuard\wg.exe'
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw 'WireGuard komut araci bulunamadi.' }
    return $path
}

function Invoke-CWorkWg {
    param(
        [Parameter(Mandatory = $true)][ValidateSet('genkey', 'genpsk', 'pubkey')][string]$Command,
        [string]$InputText
    )

    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = Get-CWorkWgExe
    $startInfo.Arguments = $Command
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $startInfo.RedirectStandardInput = $PSBoundParameters.ContainsKey('InputText')

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $startInfo
    try {
        if (-not $process.Start()) { throw 'WireGuard komut araci baslatilamadi.' }
        if ($startInfo.RedirectStandardInput) {
            # Write() deliberately avoids PowerShell's CRLF pipeline conversion.
            $process.StandardInput.Write($InputText.Trim())
            $process.StandardInput.Close()
        }
        $output = $process.StandardOutput.ReadToEnd().Trim()
        $errorOutput = $process.StandardError.ReadToEnd().Trim()
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) {
            if ($errorOutput) { throw "WireGuard anahtar komutu basarisiz: $errorOutput" }
            throw "WireGuard anahtar komutu basarisiz (kod $($process.ExitCode))."
        }
        try { $decodedKey = [Convert]::FromBase64String($output) }
        catch { throw 'WireGuard gecersiz anahtar bicimi dondurdu.' }
        if ($decodedKey.Length -ne 32) { throw 'WireGuard gecersiz anahtar uzunlugu dondurdu.' }
        return $output
    }
    finally {
        $process.Dispose()
    }
}

function Get-CWorkWireGuardSettings {
    $path = Join-Path (Get-CWorkRoot) '.vds\wireguard\server.json'
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw 'WireGuard sunucu ayarlari bulunamadi.' }
    return Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
}

function Save-CWorkWireGuardSettings {
    param([Parameter(Mandatory = $true)]$Settings)
    $path = Join-Path (Get-CWorkRoot) '.vds\wireguard\server.json'
    $Settings | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $path -Encoding UTF8
    & icacls.exe $path /inheritance:r /grant:r "${env:USERNAME}:F" 'Administrators:F' 'SYSTEM:F' | Out-Null
}

function Update-CWorkWireGuardTunnel {
    $root = Get-CWorkRoot
    $settings = Get-CWorkWireGuardSettings
    $configPath = Join-Path $root '.vds\wireguard\CWork53.conf'
    $lines = @(
        '[Interface]',
        "PrivateKey = $($settings.serverPrivateKey)",
        "ListenPort = $($settings.listenPort)",
        "Address = $($settings.serverAddress)/$($settings.prefixLength)",
        ''
    )
    foreach ($peer in @($settings.peers)) {
        $lines += @(
            "# $($peer.name)",
            '[Peer]',
            "PublicKey = $($peer.publicKey)",
            "PresharedKey = $($peer.presharedKey)",
            "AllowedIPs = $($peer.address)/32",
            ''
        )
    }
    Set-Content -LiteralPath $configPath -Value $lines -Encoding ASCII
    & icacls.exe $configPath /inheritance:r /grant:r "${env:USERNAME}:F" 'Administrators:F' 'SYSTEM:F' | Out-Null

    $wireguard = Get-CWorkWireGuardExe
    $serviceName = 'WireGuardTunnel$CWork53'
    if (Get-Service -Name $serviceName -ErrorAction SilentlyContinue) {
        & $wireguard /uninstalltunnelservice CWork53
        if ($LASTEXITCODE -ne 0) { throw 'Eski WireGuard tuneli kaldirilamadi.' }
        for ($attempt = 0; $attempt -lt 20; $attempt++) {
            if (-not (Get-Service -Name $serviceName -ErrorAction SilentlyContinue)) { break }
            Start-Sleep -Milliseconds 500
        }
    }
    & $wireguard /installtunnelservice $configPath
    if ($LASTEXITCODE -ne 0) { throw 'WireGuard tunel servisi kurulamadi.' }
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        $service = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
        if ($service -and $service.Status -eq 'Running') { break }
        Start-Sleep -Milliseconds 500
    }
    $service = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
    if (-not $service -or $service.Status -ne 'Running') { throw 'WireGuard tunel servisi baslatilamadi.' }
}
