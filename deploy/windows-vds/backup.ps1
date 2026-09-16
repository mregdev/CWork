[CmdletBinding()]
param()

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-CWorkAdministrator

$root = Get-CWorkRoot
$backupRoot = Join-Path $root 'backups'
$stamp = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'
$stage = Join-Path $backupRoot "stage-$stamp"
$archive = Join-Path $backupRoot "CWork53-$stamp.zip"
New-Item -ItemType Directory -Path $stage -Force | Out-Null
Write-CWorkProgress -Percent 5 -Status 'Yedekleme hazirlaniyor'

try {
    $node = (Get-Command node.exe -ErrorAction Stop).Source
    $wrangler = Join-Path $root 'node_modules\wrangler\bin\wrangler.js'
    $sql = Join-Path $stage 'database.sql'
    Write-CWorkProgress -Percent 18 -Status 'Veritabani disa aktariliyor'
    & $node $wrangler d1 export cwork-progress-local --local --config (Join-Path $root 'wrangler.jsonc') `
        --cwd $root --output $sql
    if ($LASTEXITCODE -ne 0) { throw 'Veritabani disa aktarilamadi.' }

    $archiveSource = Join-Path $root '.local-data'
    Write-CWorkProgress -Percent 42 -Status 'Uygulama verileri kopyalaniyor'
    if (Test-Path -LiteralPath $archiveSource -PathType Container) {
        Copy-Item -LiteralPath $archiveSource -Destination (Join-Path $stage '.local-data') -Recurse
    }
    Copy-Item -LiteralPath (Join-Path $root '.vds\config.json') -Destination (Join-Path $stage 'config.json')
    Copy-Item -LiteralPath (Join-Path $root '.vds\wireguard') -Destination (Join-Path $stage 'wireguard') -Recurse
    $clients = Join-Path $root '.vds\vpn-clients'
    if (Test-Path -LiteralPath $clients -PathType Container) {
        Copy-Item -LiteralPath $clients -Destination (Join-Path $stage 'vpn-clients') -Recurse
    }
    Write-CWorkProgress -Percent 68 -Status 'Yedek arsivi sikistiriliyor'
    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $archive -CompressionLevel Optimal
    Write-Host "Yedek hazir: $archive" -ForegroundColor Green
    Write-CWorkProgress -Percent 100 -Status 'Yedek tamamlandi'
} finally {
    Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
}
