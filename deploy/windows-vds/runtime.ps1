# Runtime recovery contains application files only; persistent user data stays at Root.
function Get-CWorkRuntimeRoot {
    param([string]$Root)
    $pointer = Join-Path $Root '.vds\runtime.json'
    if (-not (Test-Path -LiteralPath $pointer)) { return $Root }
    $runtime = [IO.Path]::GetFullPath([string]((Get-Content -LiteralPath $pointer -Raw | ConvertFrom-Json).path))
    $releases = [IO.Path]::GetFullPath((Join-Path $Root '.vds\releases')) + [IO.Path]::DirectorySeparatorChar
    if (-not $runtime.StartsWith($releases, [StringComparison]::OrdinalIgnoreCase)) { throw 'Gecersiz kurtarma uygulamasi yolu.' }
    if (-not (Test-Path -LiteralPath (Join-Path $runtime 'dist\server\wrangler.json'))) { throw 'Kurtarma derlemesi bulunamadi.' }
    return $runtime
}

function Save-CWorkRuntime {
    param([string]$Root, [string]$Runtime, [string]$Commit)
    $folder = Join-Path $Root ('.vds\releases\' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $Runtime 'dist') -Destination $folder -Recurse
    if ($Runtime -eq $Root) {
        # HEAD may already contain the incoming revision; obtain runner sources
        # belonging to the actual previous build, not the new checkout.
        $archive = Join-Path $folder 'runtime.zip'
        & git.exe archive --format=zip "--output=$archive" $Commit -- tools lib package.json
        if ($LASTEXITCODE -ne 0) { throw 'Calisan surumun dosyalari korunamadi.' }
        Expand-Archive -LiteralPath $archive -DestinationPath $folder -Force
        Remove-Item -LiteralPath $archive -Force
    } else {
        foreach ($name in @('tools', 'lib', 'package.json')) {
            Copy-Item -LiteralPath (Join-Path $Runtime $name) -Destination $folder -Recurse
        }
    }
    # Compatibility with runner revisions predating CWORK_DATA_ROOT.
    $storageFile = Join-Path $folder 'tools\runner\storage.mjs'
    $storageSource = Get-Content -LiteralPath $storageFile -Raw
    $storageSource = $storageSource.Replace("resolve(import.meta.dirname, '../../.local-data/users')", "resolve(process.env.CWORK_DATA_ROOT, '.local-data/users')")
    [IO.File]::WriteAllText($storageFile, $storageSource, (New-Object Text.UTF8Encoding($false)))
    return $folder
}

function Save-CWorkRuntimeDependencies {
    param([string]$Root, [string]$Runtime, [string]$Recovery, [bool]$DependenciesChanged)
    $source = Join-Path $Runtime 'node_modules'
    if (-not (Test-Path -LiteralPath $source -PathType Container)) { return }
    # A previous recovery may itself refer to the checkout's packages. Resolve
    # junctions before npm ci, otherwise the recovery would lose its packages too.
    for ($depth = 0; $depth -lt 16; $depth++) {
        $item = Get-Item -LiteralPath $source -Force
        if (-not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { break }
        $target = [string](@($item.Target)[0])
        if (-not $target) { throw 'Kurtarma paket baglantisi okunamadi.' }
        $source = if ([IO.Path]::IsPathRooted($target)) { $target } else { Join-Path $item.Parent.FullName $target }
    }
    $source = [IO.Path]::GetFullPath($source)
    $checkoutPackages = [IO.Path]::GetFullPath((Join-Path $Root 'node_modules'))
    $releasePrefix = [IO.Path]::GetFullPath((Join-Path $Root '.vds\releases')) + [IO.Path]::DirectorySeparatorChar
    $destination = [IO.Path]::GetFullPath((Join-Path $Recovery 'node_modules'))
    if (-not $destination.StartsWith($releasePrefix, [StringComparison]::OrdinalIgnoreCase) -or
        ($source -ne $checkoutPackages -and -not $source.StartsWith($releasePrefix, [StringComparison]::OrdinalIgnoreCase))) {
        throw 'Kurtarma paket yolu dogrulanamadi.'
    }
    if ($DependenciesChanged -and $source -eq $checkoutPackages) {
        Move-Item -LiteralPath $source -Destination $destination
    } else {
        New-Item -ItemType Junction -Path $destination -Target $source | Out-Null
    }
}
