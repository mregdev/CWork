$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
. (Join-Path $repo 'deploy\windows-vds\runtime.ps1')
$fixture = Join-Path $repo ('.vds-qa\recovery-' + [guid]::NewGuid().ToString('N'))
$packages = Join-Path $fixture 'node_modules'
$first = Join-Path $fixture '.vds\releases\first'
$second = Join-Path $fixture '.vds\releases\second'
$third = Join-Path $fixture '.vds\releases\third'
New-Item -ItemType Directory -Path $packages,$first,$second,$third -Force | Out-Null
[IO.File]::WriteAllText((Join-Path $packages 'sentinel.txt'), 'old packages')

# No dependency change: keep the fast path, with no package copying.
Save-CWorkRuntimeDependencies -Root $fixture -Runtime $fixture -Recovery $first -DependenciesChanged $false
if ((Get-Content (Join-Path $first 'node_modules\sentinel.txt')) -ne 'old packages') { throw 'Initial recovery failed.' }
# Retry from recovery while packages change: preserve the physical packages,
# not another junction to a directory npm ci is about to replace.
Save-CWorkRuntimeDependencies -Root $fixture -Runtime $first -Recovery $second -DependenciesChanged $true
if (Test-Path $packages) { throw 'Old packages were not isolated.' }
New-Item -ItemType Directory -Path $packages | Out-Null
[IO.File]::WriteAllText((Join-Path $packages 'sentinel.txt'), 'new packages')
if ((Get-Content (Join-Path $second 'node_modules\sentinel.txt')) -ne 'old packages') { throw 'Recovery packages were overwritten.' }
Save-CWorkRuntimeDependencies -Root $fixture -Runtime $second -Recovery $third -DependenciesChanged $true
if ((Get-Content (Join-Path $third 'node_modules\sentinel.txt')) -ne 'old packages') { throw 'Repeated recovery failed.' }

# Execute the actual update error handler with isolated stubs. No services,
# repository, database or installed application are touched by this test.
$source = Get-Content (Join-Path $repo 'deploy\windows-vds\update.ps1') -Raw
$catchStart = $source.IndexOf('    $updateFailure = $_')
if ($catchStart -lt 0) { throw 'Update recovery handler not found.' }
$handler = $source.Substring($catchStart).TrimEnd()
$handler = $handler.Substring(0, $handler.Length - 1)
$handler = $handler.Replace("& (Join-Path `$PSScriptRoot 'stop.ps1') -Quiet -NoProgress", 'Test-Stop')
$handler = $handler.Replace("& (Join-Path `$PSScriptRoot 'start.ps1') -Quiet -NoProgress", 'Test-Start')
$script:stopped = $false
$script:started = $false
function Test-Stop { $script:stopped = $true }
function Test-Start { $script:started = $true }
$recoveryRoot = $second
$runtimePointer = Join-Path $fixture '.vds\runtime.json'
$wasRunning = $true
try {
    try { throw 'simulated build failure' }
    catch { & ([scriptblock]::Create($handler)) }
    throw 'Update failure was swallowed.'
} catch {
    if ($_.Exception.Message -ne 'simulated build failure') { throw }
}
if (-not $script:stopped -or -not $script:started) { throw 'Recovery did not restart the old application.' }
if ((Get-Content $runtimePointer -Raw | ConvertFrom-Json).path -ne $second) { throw 'Wrong recovery selected.' }
Write-Host 'PASS: dependency isolation, repeated recovery, original error propagation and restart handler.'
Write-Host "Disposable fixtures: $fixture"
