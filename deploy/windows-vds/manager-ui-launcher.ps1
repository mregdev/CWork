[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$uiPath = Join-Path $PSScriptRoot 'manager-ui.ps1'
$utf8 = New-Object Text.UTF8Encoding($false)
$source = [IO.File]::ReadAllText($uiPath, $utf8)
$ui = [ScriptBlock]::Create($source)
& $ui -ScriptDirectory $PSScriptRoot
