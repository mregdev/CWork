[CmdletBinding()]
param()

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-CWorkAdministrator

& (Join-Path $PSScriptRoot 'stop.ps1') -Quiet
& (Join-Path $PSScriptRoot 'start.ps1')
