[CmdletBinding()]
param([switch]$Launch)

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$source = Join-Path $PSScriptRoot 'manager-app\CWork53Manager.cs'
$outputDirectory = Join-Path $root '.vds\bin'
$output = Join-Path $outputDirectory 'CWork53Manager.exe'
$compilerCandidates = @(
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
)
$compiler = $compilerCandidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $compiler) { throw '.NET Framework C# derleyicisi bulunamadi.' }
if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw 'Yonetim uygulamasi kaynak dosyasi bulunamadi.' }

New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
$needsBuild = -not (Test-Path -LiteralPath $output -PathType Leaf) -or
    (Get-Item -LiteralPath $source).LastWriteTimeUtc -gt (Get-Item -LiteralPath $output).LastWriteTimeUtc
if ($needsBuild) {
    Write-Host 'CWork 53 yonetim uygulamasi hazirlaniyor...'
    & $compiler /nologo /target:winexe /optimize+ /codepage:65001 `
        "/out:$output" `
        /reference:System.dll `
        /reference:System.Core.dll `
        /reference:System.Drawing.dll `
        /reference:System.ServiceProcess.dll `
        /reference:System.Windows.Forms.dll `
        /reference:Microsoft.VisualBasic.dll `
        $source
    if ($LASTEXITCODE -ne 0) { throw 'Yonetim uygulamasi derlenemedi.' }
}

$selfTest = Start-Process -FilePath $output -ArgumentList '--self-test' -WorkingDirectory $root -Wait -PassThru
if ($selfTest.ExitCode -ne 0) {
    throw "Yonetim uygulamasi oz denetimi basarisiz. Hata kodu: $($selfTest.ExitCode)"
}

if ($Launch) { Start-Process -FilePath $output -WorkingDirectory $root }
