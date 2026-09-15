[CmdletBinding()]
param([string]$RepositoryUrl = '')

. (Join-Path $PSScriptRoot 'common.ps1')
Assert-CWorkAdministrator
$root = Get-CWorkRoot
if (Test-Path -LiteralPath (Join-Path $root '.git') -PathType Container) { throw 'Bu klasor zaten bir Git deposuna bagli.' }
if (-not $RepositoryUrl) { $RepositoryUrl = (Read-Host 'Private repo SSH adresi (git@github.com:KULLANICI/REPO.git)').Trim() }
if ($RepositoryUrl -notmatch '^git@github\.com:[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+\.git$') { throw 'Gecerli bir GitHub SSH repo adresi girilmedi.' }

$sshKeygen = (Get-Command ssh-keygen.exe -ErrorAction Stop).Source
$git = (Get-Command git.exe -ErrorAction Stop).Source
$keyDirectory = Join-Path $root '.vds\github'
$keyPath = Join-Path $keyDirectory 'cwork53_deploy_ed25519'
New-Item -ItemType Directory -Path $keyDirectory -Force | Out-Null
if (-not (Test-Path -LiteralPath $keyPath -PathType Leaf)) {
    & $sshKeygen -q -t ed25519 -C 'cwork53-vds-readonly' -f $keyPath -N '""'
    if ($LASTEXITCODE -ne 0) { throw 'GitHub deploy anahtari olusturulamadi.' }
    & icacls.exe $keyPath /inheritance:r /grant:r "${env:USERNAME}:F" 'Administrators:F' 'SYSTEM:F' | Out-Null
}

Write-Host ''
Write-Host 'GitHub > private repo > Settings > Deploy keys > Add deploy key yoluna gidin.' -ForegroundColor Cyan
Write-Host 'Asagidaki anahtari ekleyin ve Allow write access SECMEYIN:' -ForegroundColor Yellow
Write-Host ''
Get-Content -LiteralPath "$keyPath.pub"
Write-Host ''
Read-Host 'Anahtari GitHub reposuna ekledikten sonra ENTER tusuna basin' | Out-Null

Set-Location -LiteralPath $root
& $git init -b main
if ($LASTEXITCODE -ne 0) { throw 'Yerel Git deposu baslatilamadi.' }
& $git remote add origin $RepositoryUrl
if ($LASTEXITCODE -ne 0) { throw 'GitHub remote eklenemedi.' }
$sshCommand = "ssh.exe -i `"$keyPath`" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
& $git config core.sshCommand $sshCommand
& $git config core.autocrlf false
& $git fetch origin main
if ($LASTEXITCODE -ne 0) { throw 'GitHub deposu okunamadi. Deploy key ve repo adresini kontrol edin.' }

# Yalnizca Git indeksini GitHub surumune baglar; VDS dosyalarini silmez veya uzerine yazmaz.
& $git reset --mixed origin/main
if ($LASTEXITCODE -ne 0) { throw 'Yerel klasor GitHub ana dalina baglanamadi.' }
& $git branch --set-upstream-to=origin/main main
$changes = @(& $git status --porcelain --untracked-files=normal)
if ($changes.Count -gt 0) {
    Write-Warning 'GitHub ile VDS paketinin kaynak dosyalari birebir ayni degil. Yonetim menusundeki guncelleme bu farklar giderilene kadar calismayacak.'
    $changes | Select-Object -First 20 | ForEach-Object { Write-Host $_ }
} else {
Write-Host 'VDS private GitHub reposuna salt-okunur olarak baglandi. Yonetim menusundeki guncelleme kullanilabilir.' -ForegroundColor Green
}
