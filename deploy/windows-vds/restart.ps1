[CmdletBinding()]
param()

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-CWorkAdministrator

Write-CWorkProgress -Percent 8 -Status 'Site durduruluyor'
& (Join-Path $PSScriptRoot 'stop.ps1') -Quiet -NoProgress
Write-CWorkProgress -Percent 35 -Status 'Site yeniden baslatiliyor'
& (Join-Path $PSScriptRoot 'start.ps1') -NoProgress
Write-CWorkProgress -Percent 100 -Status 'Site yeniden baslatildi'
