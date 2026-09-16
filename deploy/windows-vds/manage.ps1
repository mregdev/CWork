[CmdletBinding()]
param()

$ErrorActionPreference = 'Continue'
$utf8 = New-Object Text.UTF8Encoding($false)
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-CWorkAdministrator

$root = Get-CWorkRoot

function Wait-CWorkManager {
    Write-Host ''
    [void](Read-Host 'Menuye donmek icin ENTER tusuna basin')
}

function Confirm-CWorkAction {
    param([Parameter(Mandatory = $true)][string]$Message)
    $answer = (Read-Host "$Message [E/H]").Trim()
    return $answer -match '^(?i:e|evet)$'
}

function Invoke-CWorkScript {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [string[]]$Arguments = @()
    )
    $scriptPath = Join-Path $PSScriptRoot $Name
    Write-Host ''
    Write-Host "Islem calistiriliyor: $Name" -ForegroundColor Cyan
    Write-Host ('-' * 64)
    try {
        # Run management scripts in this console. Spawning another PowerShell
        # caused the menu to wait even after the detached site processes were up.
        & $scriptPath @Arguments
        Write-Host ('-' * 64)
        Write-Host 'Islem tamamlandi.' -ForegroundColor Green
        return $true
    } catch {
        Write-Host ('-' * 64)
        Write-Host $_.Exception.Message -ForegroundColor Red
        Write-Host 'Islem hata ile tamamlandi.' -ForegroundColor Red
        return $false
    }
}

$running = $true
while ($running) {
    Clear-Host
    Write-Host ('=' * 64) -ForegroundColor Cyan
    Write-Host '                   CWORK 53 VDS YONETIMI' -ForegroundColor Cyan
    Write-Host ('=' * 64) -ForegroundColor Cyan
    Write-Host ''

    try {
        & (Join-Path $PSScriptRoot 'status.ps1')
    } catch {
        Write-Host 'Durum bilgisi okunamadi. Loglari kontrol edin.' -ForegroundColor Red
        Write-Host $_.Exception.Message -ForegroundColor DarkRed
    }

    Write-Host ''
    Write-Host ('-' * 64)
    Write-Host ' [1] Siteyi baslat'
    Write-Host ' [2] Siteyi durdur'
    Write-Host ' [3] Siteyi yeniden baslat'
    Write-Host ' [4] GitHubdan guncelle / yeniden derle'
    Write-Host ' [5] Yedek al'
    Write-Host ' [6] VPN kullanicisi ekle'
    Write-Host ' [7] VPN kullanicisi sil'
    Write-Host ' [8] Log klasorunu ac'
    Write-Host ' [9] Durumu yenile'
    Write-Host ' [0] Cikis'
    Write-Host ('-' * 64)

    $selection = (Read-Host 'Seciminiz').Trim()
    switch ($selection) {
        '1' {
            [void](Invoke-CWorkScript -Name 'start.ps1')
            Wait-CWorkManager
        }
        '2' {
            if (Confirm-CWorkAction 'Site durdurulsun mu?') {
                [void](Invoke-CWorkScript -Name 'stop.ps1')
                Wait-CWorkManager
            }
        }
        '3' {
            if (Confirm-CWorkAction 'Site yeniden baslatilsin mi?') {
                $stopped = Invoke-CWorkScript -Name 'stop.ps1' -Arguments @('-Quiet')
                if ($stopped) { [void](Invoke-CWorkScript -Name 'start.ps1') }
                Wait-CWorkManager
            }
        }
        '4' {
            if (Confirm-CWorkAction 'Yedek alinsin, kod cekilsin, yeniden derlenip site baslatilsin mi?') {
                [void](Invoke-CWorkScript -Name 'update.ps1')
                Wait-CWorkManager
            }
        }
        '5' {
            [void](Invoke-CWorkScript -Name 'backup.ps1')
            Wait-CWorkManager
        }
        '6' {
            [void](Invoke-CWorkScript -Name 'vpn-add-user.ps1')
            Wait-CWorkManager
        }
        '7' {
            [void](Invoke-CWorkScript -Name 'vpn-remove-user.ps1')
            Wait-CWorkManager
        }
        '8' {
            $logPath = Join-Path $root '.vds\logs'
            New-Item -ItemType Directory -Path $logPath -Force | Out-Null
            Start-Process explorer.exe -ArgumentList $logPath
        }
        '9' { }
        '0' { $running = $false }
        default {
            Write-Host 'Gecersiz secim.' -ForegroundColor Yellow
            Start-Sleep -Seconds 1
        }
    }
}
