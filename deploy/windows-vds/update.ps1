[CmdletBinding()]
param([string]$Branch = 'main')

. (Join-Path $PSScriptRoot 'common.ps1')
. (Join-Path $PSScriptRoot 'runtime.ps1')
Assert-CWorkAdministrator
$root = Get-CWorkRoot
[void](Disable-CWorkStartupTask)
Set-Location -LiteralPath $root
Write-CWorkProgress -Percent 3 -Status 'GitHub kontrol ediliyor'

if (-not (Test-Path -LiteralPath (Join-Path $root '.git') -PathType Container)) {
    throw 'Bu kurulum GitHub klonu degil.'
}
if (& git.exe status --porcelain --untracked-files=normal) {
    throw 'VDS kaynak klasorunde yerel degisiklik var. Guncelleme guvenlik icin durduruldu.'
}

Write-Host 'GitHub kontrol ediliyor...'
& git.exe fetch --prune origin $Branch
if ($LASTEXITCODE -ne 0) { throw 'GitHub deposuna erisilemedi.' }
$beforePull = (& git.exe rev-parse HEAD).Trim()
$remote = (& git.exe rev-parse "origin/$Branch").Trim()
if ($beforePull -ne $remote) {
    & git.exe merge-base --is-ancestor $beforePull $remote
    if ($LASTEXITCODE -ne 0) { throw 'Uzak dal ileri-sarma degil; otomatik birlestirme yapilmadi.' }
    & git.exe pull --ff-only origin $Branch
    if ($LASTEXITCODE -ne 0) { throw 'Kod guncellemesi indirilemedi.' }
    Write-Host "Kod alindi: $($beforePull.Substring(0,7)) -> $($remote.Substring(0,7))" -ForegroundColor Green
} else {
    Write-Host 'Kod zaten guncel.' -ForegroundColor DarkCyan
}
Write-CWorkProgress -Percent 14 -Status 'Kod durumu inceleniyor'

$targetCommit = (& git.exe rev-parse HEAD).Trim()
$buildStatePath = Join-Path $root '.vds\build-state.json'
$builtCommit = ''
if (Test-Path -LiteralPath $buildStatePath -PathType Leaf) {
    try { $builtCommit = [string]((Get-Content -LiteralPath $buildStatePath -Raw | ConvertFrom-Json).commit) } catch {}
}
$distReady = Test-Path -LiteralPath (Join-Path $root 'dist\server\wrangler.json') -PathType Leaf
$fullBuild = -not $distReady -or -not $builtCommit
$changedPaths = @()
if (-not $fullBuild -and $builtCommit -ne $targetCommit) {
    & git.exe cat-file -e "$builtCommit`^{commit}" 2>$null
    if ($LASTEXITCODE -ne 0) {
        $fullBuild = $true
    } else {
        & git.exe merge-base --is-ancestor $builtCommit $targetCommit
        if ($LASTEXITCODE -ne 0) {
            $fullBuild = $true
        } else {
            $changedPaths = @(& git.exe diff --name-only $builtCommit $targetCommit)
        }
    }
}

$applicationRoots = @('app/', 'components/', 'db/', 'drizzle/', 'hooks/', 'lib/', 'public/', 'tools/')
$applicationFiles = @('components.json', 'next.config.ts', 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'wrangler.jsonc')
$applicationChanged = $fullBuild -or @($changedPaths | Where-Object {
    $path = ([string]$_).Replace('\', '/')
    $applicationFiles -contains $path -or @($applicationRoots | Where-Object { $path.StartsWith($_) }).Count -gt 0
}).Count -gt 0
$dependenciesChanged = -not (Test-Path -LiteralPath (Join-Path $root 'node_modules') -PathType Container) -or
    $fullBuild -or @($changedPaths | Where-Object { $_ -in @('package.json', 'package-lock.json') }).Count -gt 0
$migrationsChanged = $fullBuild -or @($changedPaths | Where-Object { ([string]$_).Replace('\', '/').StartsWith('drizzle/') }).Count -gt 0

if (-not $applicationChanged) {
    [pscustomobject]@{ commit = $targetCommit; builtAt = (Get-Date).ToUniversalTime().ToString('o') } |
        ConvertTo-Json | Set-Content -LiteralPath $buildStatePath -Encoding UTF8
    Write-Host 'Yalnizca yonetim veya dokuman dosyalari degisti; site derlemesi gerekmedi.' -ForegroundColor Green
    Write-CWorkProgress -Percent 100 -Status 'Guncelleme tamamlandi'
    return
}

$wasRunning = [bool](Get-CWorkState)
$runtimeRoot = Get-CWorkRuntimeRoot -Root $root
$runtimePointer = Join-Path $root '.vds\runtime.json'
$recoveryRoot = $null
# Retain the last application's artifacts; this does not copy the database.
if (Test-Path -LiteralPath (Join-Path $runtimeRoot 'dist\server\wrangler.json')) {
    $recoveryCommit = if ($builtCommit) { $builtCommit } else { $beforePull }
    $recoveryRoot = Save-CWorkRuntime -Root $root -Runtime $runtimeRoot -Commit $recoveryCommit
}
if ($wasRunning) {
    Write-CWorkProgress -Percent 20 -Status 'Calisan site durduruluyor'
    Write-Host 'Calisan site yeni derleme icin durduruluyor...'
    & (Join-Path $PSScriptRoot 'stop.ps1') -Quiet -NoProgress
}

try {
    if ($recoveryRoot) {
        Save-CWorkRuntimeDependencies -Root $root -Runtime $runtimeRoot -Recovery $recoveryRoot -DependenciesChanged $dependenciesChanged
    }
    if ($dependenciesChanged) {
        Write-CWorkProgress -Percent 28 -Status 'NPM paketleri kuruluyor (uzun surebilir)'
        Write-Host 'Paketler degisti; npm bagimliliklari yenileniyor...'
        Install-CWorkNpmDependencies -RootPath $root
        Write-CWorkProgress -Percent 55 -Status 'NPM paketleri hazir'
    } else {
        Write-Host 'Paketler degismedi; npm kurulumu atlandi.' -ForegroundColor DarkCyan
        Write-CWorkProgress -Percent 55 -Status 'Paket kurulumu gerekmiyor'
    }
    Write-CWorkProgress -Percent 60 -Status 'Uygulama derleniyor (uzun surebilir)'
    Write-Host 'Uygulama degisiklikleri derleniyor...'
    & npm.cmd run build:vds
    if ($LASTEXITCODE -ne 0) { throw 'Yeni surum derlenemedi; loglari inceleyin.' }
    Write-CWorkProgress -Percent 86 -Status 'Uygulama derlemesi tamamlandi'
    if ($migrationsChanged) {
        Write-CWorkProgress -Percent 89 -Status 'Veritabani gecisleri uygulaniyor'
        Write-Host 'Veritabani gecisleri uygulaniyor...'
        & npm.cmd run db:migrate
        if ($LASTEXITCODE -ne 0) { throw 'Veritabani migrasyonu basarisiz.' }
    } else {
        Write-Host 'Veritabani degisikligi yok; migrasyon atlandi.' -ForegroundColor DarkCyan
    }
    if (Test-Path -LiteralPath $runtimePointer) { Remove-Item -LiteralPath $runtimePointer -Force }
    if ($wasRunning) {
        Write-CWorkProgress -Percent 94 -Status 'Site yeniden baslatiliyor'
        & (Join-Path $PSScriptRoot 'start.ps1') -Quiet -NoProgress
        if (-not (Test-CWorkHttp -Uri 'http://127.0.0.1:3000/api/auth/me' -TimeoutSec 15)) {
            throw 'Yeni uygulama HTTP saglik kontrolunu gecemedi.'
        }
    }
    [pscustomobject]@{ commit = $targetCommit; builtAt = (Get-Date).ToUniversalTime().ToString('o') } |
        ConvertTo-Json | Set-Content -LiteralPath $buildStatePath -Encoding UTF8
    Write-Host 'Guncelleme hazir.' -ForegroundColor Green
    Write-CWorkProgress -Percent 100 -Status 'Guncelleme tamamlandi'
} catch {
    $updateFailure = $_
    Write-Warning 'Guncelleme tamamlanamadi; onceki uygulama surumune donuluyor.'
    if ($recoveryRoot -and (Test-Path -LiteralPath (Join-Path $recoveryRoot 'node_modules'))) {
        try {
            & (Join-Path $PSScriptRoot 'stop.ps1') -Quiet -NoProgress
            [pscustomobject]@{ path = $recoveryRoot } | ConvertTo-Json |
                Set-Content -LiteralPath $runtimePointer -Encoding UTF8
            if ($wasRunning) { & (Join-Path $PSScriptRoot 'start.ps1') -Quiet -NoProgress }
            Write-Warning 'Onceki uygulama surumu secildi. Veritabani geri alinmadi; guncellemeyi yeniden deneyebilirsin.'
        } catch {
            Write-Warning "Kurtarma basarisiz: $($_.Exception.Message). Loglari kontrol edin."
        }
    }
    throw $updateFailure
}
