[CmdletBinding()]
param([string]$Branch = 'main')

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-CWorkAdministrator
$root = Get-CWorkRoot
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
if ($current -eq $remote) { Write-Host 'Sunucu zaten guncel.' -ForegroundColor Green; exit 0 }
& git.exe merge-base --is-ancestor $current $remote
if ($LASTEXITCODE -ne 0) { throw 'Uzak dal ileri-sarma degil. Sunucuda otomatik birlestirme yapilmadi.' }

& (Join-Path $PSScriptRoot 'backup.ps1')
& git.exe pull --ff-only origin $Branch
if ($LASTEXITCODE -ne 0) { throw 'Kod guncellemesi indirilemedi.' }
& npm.cmd ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'Yeni bagimliliklar kurulamadi. Calisan site durdurulmadi.' }
& npm.cmd run build:vds
if ($LASTEXITCODE -ne 0) { throw 'Yeni surum derlenemedi. Calisan site durdurulmadi; loglari inceleyin.' }

& (Join-Path $PSScriptRoot 'stop.ps1') -Quiet
try {
    & npm.cmd run db:migrate
    if ($LASTEXITCODE -ne 0) { throw 'Veritabani migrasyonu basarisiz.' }
    & (Join-Path $PSScriptRoot 'start.ps1') -Quiet
    Write-Host "Guncelleme tamamlandi: $($current.Substring(0,7)) -> $($remote.Substring(0,7))" -ForegroundColor Green
} catch {
    Write-Error 'Yeni surum baslatilamadi. Veriler silinmedi; son yedek backups klasorundedir.'
    throw
}
