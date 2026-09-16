[CmdletBinding()]
param([string]$Branch = 'main')

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-CWorkAdministrator
$root = Get-CWorkRoot
[void](Disable-CWorkStartupTask)
Set-Location -LiteralPath $root
if (-not (Test-Path -LiteralPath (Join-Path $root '.git') -PathType Container)) {
    throw 'Bu kurulum GitHub klonu degil. Guncelleme icin projeyi VDSye private GitHub reposundan git clone ile kurun.'
}
if (& git.exe status --porcelain --untracked-files=normal) {
    throw 'VDS kaynak klasorunde yerel degisiklik var. Guncelleme bunlarin uzerine yazmamak icin durduruldu.'
}

Write-Host 'GitHub degisiklikleri kontrol ediliyor...'
& git.exe fetch --prune origin $Branch
if ($LASTEXITCODE -ne 0) { throw 'GitHub deposuna erisilemedi.' }
$current = (& git.exe rev-parse HEAD).Trim()
$remote = (& git.exe rev-parse "origin/$Branch").Trim()
$sourceChanged = $current -ne $remote
if ($sourceChanged) {
    & git.exe merge-base --is-ancestor $current $remote
    if ($LASTEXITCODE -ne 0) { throw 'Uzak dal ileri-sarma degil. Sunucuda otomatik birlestirme yapilmadi.' }
} else {
    Write-Host 'Kaynak kod guncel; uretim derlemesi yine de yenilenecek.' -ForegroundColor DarkCyan
}

# npm ve dist klasorleri calisan Node islemleri tarafindan kilitlenebilir. Ayrica
# yalnizca start.ps1 cagirmak, mevcut islemler saglikliysa eski derlemeyi acik
# birakiyordu. Her guncellemede once servisleri durdurup dist'i yeniden uret.
$wasRunning = [bool](Get-CWorkState)
if ($wasRunning) { & (Join-Path $PSScriptRoot 'stop.ps1') -Quiet }

try {
    & (Join-Path $PSScriptRoot 'backup.ps1')
    if ($sourceChanged) {
        & git.exe pull --ff-only origin $Branch
        if ($LASTEXITCODE -ne 0) { throw 'Kod guncellemesi indirilemedi.' }
    }
    Install-CWorkNpmDependencies -RootPath $root
    & npm.cmd run build:vds
    if ($LASTEXITCODE -ne 0) { throw 'Yeni surum derlenemedi; loglari inceleyin.' }
    & npm.cmd run db:migrate
    if ($LASTEXITCODE -ne 0) { throw 'Veritabani migrasyonu basarisiz.' }
    & (Join-Path $PSScriptRoot 'start.ps1') -Quiet
    if ($sourceChanged) {
        Write-Host "Guncelleme tamamlandi: $($current.Substring(0,7)) -> $($remote.Substring(0,7))" -ForegroundColor Green
    } else {
        Write-Host "Uretim derlemesi yenilendi: $($current.Substring(0,7))" -ForegroundColor Green
    }
} catch {
    Write-Error 'Yeni surum baslatilamadi. Veriler silinmedi; son yedek backups klasorundedir.'
    if ($wasRunning) {
        try { & (Join-Path $PSScriptRoot 'start.ps1') -Quiet } catch {
            Write-Warning 'Onceki derleme de yeniden baslatilamadi. Log klasorunu kontrol edin.'
        }
    }
    throw
}
