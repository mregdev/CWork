[CmdletBinding()]
param([string]$ScriptDirectory = '')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName Microsoft.VisualBasic
[Windows.Forms.Application]::EnableVisualStyles()

if (-not $ScriptDirectory) { $ScriptDirectory = $PSScriptRoot }
. (Join-Path $ScriptDirectory 'common.ps1')
Assert-CWorkAdministrator
$root = Get-CWorkRoot

$managerMutex = New-Object Threading.Mutex($false, 'Global\CWork53Manager')
$ownsManagerMutex = $false
try {
    $ownsManagerMutex = $managerMutex.WaitOne(0, $false)
} catch [Threading.AbandonedMutexException] {
    $ownsManagerMutex = $true
}
if (-not $ownsManagerMutex) {
    $managerMutex.Dispose()
    [void][Windows.Forms.MessageBox]::Show(
        'CWork 53 yonetim uygulamasi zaten acik.',
        'CWork 53',
        [Windows.Forms.MessageBoxButtons]::OK,
        [Windows.Forms.MessageBoxIcon]::Information
    )
    return
}

[void](Disable-CWorkStartupTask)
$env:CWORK53_MANAGER_PID = [string]$PID
$managerStartedAt = (Get-Process -Id $PID).StartTime.ToUniversalTime().ToString('o')
$watchdogPath = Join-Path $ScriptDirectory 'manager-watchdog.ps1'
$watchdogArguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$watchdogPath`" -ManagerProcessId $PID -ManagerStartedAt `"$managerStartedAt`""
$watchdog = Start-Process -FilePath 'powershell.exe' -ArgumentList $watchdogArguments -WindowStyle Hidden -PassThru -ErrorAction Stop

$colors = @{
    Background = [Drawing.Color]::FromArgb(16, 20, 24)
    Surface = [Drawing.Color]::FromArgb(27, 32, 38)
    SurfaceAlt = [Drawing.Color]::FromArgb(33, 39, 46)
    Border = [Drawing.Color]::FromArgb(55, 65, 74)
    Text = [Drawing.Color]::FromArgb(234, 239, 242)
    Muted = [Drawing.Color]::FromArgb(148, 160, 170)
    Accent = [Drawing.Color]::FromArgb(66, 198, 202)
    AccentDark = [Drawing.Color]::FromArgb(24, 105, 110)
    Green = [Drawing.Color]::FromArgb(85, 201, 132)
    Red = [Drawing.Color]::FromArgb(235, 91, 105)
    Amber = [Drawing.Color]::FromArgb(235, 182, 77)
}

$form = New-Object Windows.Forms.Form
$form.Text = 'CWork 53 Yönetim'
$form.StartPosition = 'CenterScreen'
$form.ClientSize = New-Object Drawing.Size(1040, 720)
$form.MinimumSize = New-Object Drawing.Size(900, 640)
$form.BackColor = $colors.Background
$form.ForeColor = $colors.Text
$form.Font = New-Object Drawing.Font('Segoe UI', 9)
$form.AutoScaleMode = 'Dpi'

$layout = New-Object Windows.Forms.TableLayoutPanel
$layout.Dock = 'Fill'
$layout.Padding = New-Object Windows.Forms.Padding(22)
$layout.ColumnCount = 1
$layout.RowCount = 5
[void]$layout.RowStyles.Add((New-Object Windows.Forms.RowStyle('Absolute', 74)))
[void]$layout.RowStyles.Add((New-Object Windows.Forms.RowStyle('Absolute', 100)))
[void]$layout.RowStyles.Add((New-Object Windows.Forms.RowStyle('Absolute', 150)))
[void]$layout.RowStyles.Add((New-Object Windows.Forms.RowStyle('Percent', 100)))
[void]$layout.RowStyles.Add((New-Object Windows.Forms.RowStyle('Absolute', 34)))
$form.Controls.Add($layout)

$header = New-Object Windows.Forms.Panel
$header.Dock = 'Fill'
$title = New-Object Windows.Forms.Label
$title.Text = 'CWORK 53'
$title.Font = New-Object Drawing.Font('Segoe UI Semibold', 20)
$title.ForeColor = $colors.Text
$title.AutoSize = $true
$title.Location = New-Object Drawing.Point(0, 5)
$subtitle = New-Object Windows.Forms.Label
$subtitle.Text = 'Sunucu yönetimi · Bu pencere kapanırsa site kapanır, VPN açık kalır.'
$subtitle.Font = New-Object Drawing.Font('Segoe UI', 9)
$subtitle.ForeColor = $colors.Muted
$subtitle.AutoSize = $true
$subtitle.Location = New-Object Drawing.Point(2, 43)
$header.Controls.Add($title)
$header.Controls.Add($subtitle)
$layout.Controls.Add($header, 0, 0)

function New-StatusCard {
    param([string]$Title)
    $panel = New-Object Windows.Forms.Panel
    $panel.Width = 184
    $panel.Height = 82
    $panel.Margin = New-Object Windows.Forms.Padding(0, 0, 10, 0)
    $panel.BackColor = $colors.Surface
    $panel.BorderStyle = 'FixedSingle'

    $dot = New-Object Windows.Forms.Panel
    $dot.Size = New-Object Drawing.Size(8, 8)
    $dot.Location = New-Object Drawing.Point(15, 18)
    $dot.BackColor = $colors.Muted
    $label = New-Object Windows.Forms.Label
    $label.Text = $Title.ToUpperInvariant()
    $label.AutoSize = $true
    $label.Location = New-Object Drawing.Point(31, 13)
    $label.ForeColor = $colors.Muted
    $label.Font = New-Object Drawing.Font('Segoe UI Semibold', 8)
    $value = New-Object Windows.Forms.Label
    $value.Text = 'Kontrol ediliyor'
    $value.AutoEllipsis = $true
    $value.Size = New-Object Drawing.Size(150, 25)
    $value.Location = New-Object Drawing.Point(15, 43)
    $value.ForeColor = $colors.Text
    $value.Font = New-Object Drawing.Font('Segoe UI Semibold', 11)
    $panel.Controls.Add($dot)
    $panel.Controls.Add($label)
    $panel.Controls.Add($value)
    return @{ Panel = $panel; Dot = $dot; Value = $value }
}

$statusFlow = New-Object Windows.Forms.FlowLayoutPanel
$statusFlow.Dock = 'Fill'
$statusFlow.WrapContents = $false
$statusFlow.AutoScroll = $true
$statusFlow.FlowDirection = 'LeftToRight'
$webCard = New-StatusCard 'Web'
$testCard = New-StatusCard 'Test motoru'
$vpnCard = New-StatusCard 'WireGuard'
$usersCard = New-StatusCard 'VPN üyeleri'
$versionCard = New-StatusCard 'Sürüm'
foreach ($card in @($webCard, $testCard, $vpnCard, $usersCard, $versionCard)) {
    [void]$statusFlow.Controls.Add($card.Panel)
}
$layout.Controls.Add($statusFlow, 0, 1)

function New-ActionButton {
    param([string]$Text, [bool]$Primary = $false)
    $button = New-Object Windows.Forms.Button
    $button.Text = $Text
    $button.Size = New-Object Drawing.Size(184, 45)
    $button.Margin = New-Object Windows.Forms.Padding(0, 0, 10, 10)
    $button.FlatStyle = 'Flat'
    $button.FlatAppearance.BorderSize = 1
    $button.FlatAppearance.BorderColor = if ($Primary) { $colors.Accent } else { $colors.Border }
    $button.BackColor = if ($Primary) { $colors.AccentDark } else { $colors.Surface }
    $button.ForeColor = $colors.Text
    $button.Cursor = 'Hand'
    $button.Tag = if ($Primary) { 'primary' } else { 'normal' }
    $button.Add_MouseEnter({
        param($sender)
        if ($sender.Enabled) { $sender.BackColor = $colors.SurfaceAlt }
    })
    $button.Add_MouseLeave({
        param($sender)
        $sender.BackColor = if ($sender.Tag -eq 'primary') { $colors.AccentDark } else { $colors.Surface }
    })
    return $button
}

$actions = New-Object Windows.Forms.FlowLayoutPanel
$actions.Dock = 'Fill'
$actions.WrapContents = $true
$actions.FlowDirection = 'LeftToRight'
$startButton = New-ActionButton 'Siteyi Başlat' $true
$stopButton = New-ActionButton 'Siteyi Durdur'
$restartButton = New-ActionButton 'Yeniden Başlat'
$updateButton = New-ActionButton 'Güncellemeleri Uygula' $true
$refreshButton = New-ActionButton 'Durumu Yenile'
$vpnAddButton = New-ActionButton 'VPN Kullanıcısı Ekle'
$vpnRemoveButton = New-ActionButton 'VPN Kullanıcısı Sil'
$vpnFolderButton = New-ActionButton 'VPN Dosyalarını Aç'
$backupButton = New-ActionButton 'Elle Yedek Al'
$logsButton = New-ActionButton 'Log Klasörünü Aç'
$actionButtons = @(
    $startButton, $stopButton, $restartButton, $updateButton, $refreshButton,
    $vpnAddButton, $vpnRemoveButton, $vpnFolderButton, $backupButton, $logsButton
)
foreach ($button in $actionButtons) { [void]$actions.Controls.Add($button) }
$layout.Controls.Add($actions, 0, 2)

$logPanel = New-Object Windows.Forms.Panel
$logPanel.Dock = 'Fill'
$logPanel.BackColor = $colors.Surface
$logPanel.BorderStyle = 'FixedSingle'
$logTitle = New-Object Windows.Forms.Label
$logTitle.Text = 'İŞLEM GÜNLÜĞÜ'
$logTitle.AutoSize = $true
$logTitle.Location = New-Object Drawing.Point(14, 12)
$logTitle.ForeColor = $colors.Accent
$logTitle.Font = New-Object Drawing.Font('Segoe UI Semibold', 8)
$log = New-Object Windows.Forms.RichTextBox
$log.ReadOnly = $true
$log.BorderStyle = 'None'
$log.BackColor = $colors.Surface
$log.ForeColor = $colors.Text
$log.Font = New-Object Drawing.Font('Consolas', 9)
$log.Location = New-Object Drawing.Point(14, 36)
$log.Anchor = 'Top,Bottom,Left,Right'
$log.Size = New-Object Drawing.Size(962, 225)
$log.DetectUrls = $false
$logPanel.Controls.Add($logTitle)
$logPanel.Controls.Add($log)
$layout.Controls.Add($logPanel, 0, 3)

$footer = New-Object Windows.Forms.Panel
$footer.Dock = 'Fill'
$operationLabel = New-Object Windows.Forms.Label
$operationLabel.Text = 'Hazır'
$operationLabel.AutoSize = $true
$operationLabel.ForeColor = $colors.Muted
$operationLabel.Location = New-Object Drawing.Point(0, 10)
$busyBar = New-Object Windows.Forms.ProgressBar
$busyBar.Style = 'Marquee'
$busyBar.MarqueeAnimationSpeed = 28
$busyBar.Visible = $false
$busyBar.Anchor = 'Top,Right'
$busyBar.Size = New-Object Drawing.Size(210, 6)
$busyBar.Location = New-Object Drawing.Point(770, 13)
$footer.Controls.Add($operationLabel)
$footer.Controls.Add($busyBar)
$layout.Controls.Add($footer, 0, 4)

$script:busy = $false
$script:activeProcess = $null
$script:activeAction = ''

function Add-UiLog {
    param([string]$Message)
    if ([string]::IsNullOrWhiteSpace($Message)) { return }
    $escapePattern = "$([char]27)\[[0-9;?]*[ -/]*[@-~]"
    $clean = [regex]::Replace($Message, $escapePattern, '')
    $color = $colors.Text
    if ($clean -match '(?i)hata|error|failed|basarisiz') { $color = $colors.Red }
    elseif ($clean -match '(?i)tamam|hazir|eklendi|guncelleme hazir|başar') { $color = $colors.Green }
    elseif ($clean -match '(?i)uyari|warning|atlandi') { $color = $colors.Amber }
    $log.SelectionStart = $log.TextLength
    $log.SelectionColor = $colors.Muted
    $log.AppendText("[$(Get-Date -Format 'HH:mm:ss')] ")
    $log.SelectionColor = $color
    $log.AppendText($clean + [Environment]::NewLine)
    $log.SelectionStart = $log.TextLength
    $log.ScrollToCaret()
}

function Set-CardState {
    param($Card, [string]$Text, [string]$State = 'neutral')
    $Card.Value.Text = $Text
    $Card.Dot.BackColor = switch ($State) {
        'ok' { $colors.Green }
        'error' { $colors.Red }
        'warning' { $colors.Amber }
        default { $colors.Muted }
    }
}

function Refresh-Dashboard {
    try {
        $webReady = Test-CWorkTcpPort -Port 3000 -TimeoutMs 150
        $testReady = Test-CWorkTcpPort -Port 43142 -TimeoutMs 150
        $vpnService = Get-Service -Name 'WireGuardTunnel$CWork53' -ErrorAction SilentlyContinue
        $vpnReady = $vpnService -and $vpnService.Status -eq 'Running'
        $vpnSettingsPath = Join-Path $root '.vds\wireguard\server.json'
        $userCount = 0
        if (Test-Path -LiteralPath $vpnSettingsPath -PathType Leaf) {
            $userCount = @((Get-Content -LiteralPath $vpnSettingsPath -Raw | ConvertFrom-Json).peers).Count
        }
        $version = (& git.exe -C $root rev-parse --short HEAD 2>$null | Select-Object -First 1)
        Set-CardState $webCard $(if ($webReady) { 'Çalışıyor' } else { 'Kapalı' }) $(if ($webReady) { 'ok' } else { 'error' })
        Set-CardState $testCard $(if ($testReady) { 'Hazır' } else { 'Kapalı' }) $(if ($testReady) { 'ok' } else { 'error' })
        Set-CardState $vpnCard $(if ($vpnReady) { 'Bağlı' } else { 'Kapalı' }) $(if ($vpnReady) { 'ok' } else { 'error' })
        Set-CardState $usersCard "$userCount kullanıcı" 'ok'
        Set-CardState $versionCard $(if ($version) { [string]$version } else { 'Bilinmiyor' }) 'neutral'
        if (-not $script:busy) {
            $startButton.Enabled = -not $webReady
            $stopButton.Enabled = $webReady -or $testReady
            $restartButton.Enabled = $webReady -or $testReady
        }
    } catch {
        Add-UiLog "Durum okunamadi: $($_.Exception.Message)"
    }
}

function Set-BusyState {
    param([bool]$Busy, [string]$Text = 'Hazır')
    $script:busy = $Busy
    $operationLabel.Text = $Text
    $operationLabel.ForeColor = if ($Busy) { $colors.Accent } else { $colors.Muted }
    $busyBar.Visible = $Busy
    foreach ($button in $actionButtons) { $button.Enabled = -not $Busy }
}

$appendLogDelegate = [Action[string]]{ param($message) Add-UiLog $message }
$completeDelegate = [Action[object]]{
    param($processObject)
    $exitCode = -1
    try { $exitCode = $processObject.ExitCode } catch {}
    if ($exitCode -eq 0) {
        Add-UiLog "$($script:activeAction) tamamlandi."
    } else {
        Add-UiLog "$($script:activeAction) hata kodu $exitCode ile bitti."
    }
    try { $processObject.Dispose() } catch {}
    $script:activeProcess = $null
    $script:activeAction = ''
    Set-BusyState $false
    Refresh-Dashboard
}

function Invoke-UiScript {
    param(
        [string]$ScriptName,
        [string]$ActionName,
        [string]$ExtraArguments = ''
    )
    if ($script:busy) { return }
    $scriptPath = Join-Path $ScriptDirectory $ScriptName
    if (-not (Test-Path -LiteralPath $scriptPath -PathType Leaf)) {
        Add-UiLog "Dosya bulunamadi: $scriptPath"
        return
    }
    Set-BusyState $true "$ActionName çalışıyor..."
    Add-UiLog "$ActionName başlatıldı."
    $startInfo = New-Object Diagnostics.ProcessStartInfo
    $startInfo.FileName = 'powershell.exe'
    $startInfo.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$scriptPath`" $ExtraArguments"
    $startInfo.WorkingDirectory = $root
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $process = New-Object Diagnostics.Process
    $process.StartInfo = $startInfo
    $process.EnableRaisingEvents = $true
    $outputHandler = [Diagnostics.DataReceivedEventHandler]{
        param($sender, $eventArgs)
        if ($null -ne $eventArgs.Data -and -not $form.IsDisposed) {
            try { [void]$form.BeginInvoke($appendLogDelegate, [object[]]@($eventArgs.Data)) } catch {}
        }
    }
    $exitHandler = [EventHandler]{
        param($sender)
        if (-not $form.IsDisposed) {
            try { [void]$form.BeginInvoke($completeDelegate, [object[]]@($sender)) } catch {}
        }
    }
    $process.add_OutputDataReceived($outputHandler)
    $process.add_ErrorDataReceived($outputHandler)
    $process.add_Exited($exitHandler)
    try {
        $script:activeProcess = $process
        $script:activeAction = $ActionName
        if (-not $process.Start()) { throw 'Islem baslatilamadi.' }
        $process.BeginOutputReadLine()
        $process.BeginErrorReadLine()
    } catch {
        Add-UiLog "$ActionName baslatilamadi: $($_.Exception.Message)"
        try { $process.Dispose() } catch {}
        $script:activeProcess = $null
        $script:activeAction = ''
        Set-BusyState $false
    }
}

$startButton.Add_Click({ Invoke-UiScript 'start.ps1' 'Site başlatma' })
$stopButton.Add_Click({ Invoke-UiScript 'stop.ps1' 'Site durdurma' })
$restartButton.Add_Click({
    if ([Windows.Forms.MessageBox]::Show('Site yeniden başlatılsın mı?', 'CWork 53', 'YesNo', 'Question') -eq 'Yes') {
        Invoke-UiScript 'restart.ps1' 'Siteyi yeniden başlatma'
    }
})
$updateButton.Add_Click({ Invoke-UiScript 'update.ps1' 'Güncellemeleri uygulama' })
$refreshButton.Add_Click({ Refresh-Dashboard; Add-UiLog 'Durum yenilendi.' })
$vpnAddButton.Add_Click({
    $name = [Microsoft.VisualBasic.Interaction]::InputBox('Yeni VPN kullanıcı adı:', 'VPN kullanıcısı ekle', '').Trim()
    if ($name) {
        if ($name -notmatch '^[A-Za-z0-9_-]{2,32}$') {
            [void][Windows.Forms.MessageBox]::Show('Ad 2-32 karakter olmalı; yalnızca harf, rakam, _ ve - kullanılabilir.', 'Geçersiz ad', 'OK', 'Warning')
        } else {
            Invoke-UiScript 'vpn-add-user.ps1' 'VPN kullanıcısı ekleme' "-Name $name"
        }
    }
})
$vpnRemoveButton.Add_Click({
    $name = [Microsoft.VisualBasic.Interaction]::InputBox('Silinecek VPN kullanıcı adı:', 'VPN kullanıcısı sil', '').Trim()
    if ($name -and [Windows.Forms.MessageBox]::Show("$name kullanıcısının VPN erişimi kaldırılsın mı?", 'CWork 53', 'YesNo', 'Warning') -eq 'Yes') {
        Invoke-UiScript 'vpn-remove-user.ps1' 'VPN kullanıcısı silme' "-Name $name"
    }
})
$vpnFolderButton.Add_Click({
    $path = Join-Path $root '.vds\vpn-clients'
    New-Item -ItemType Directory -Path $path -Force | Out-Null
    Start-Process explorer.exe -ArgumentList $path
})
$backupButton.Add_Click({
    if ([Windows.Forms.MessageBox]::Show('Şimdi elle yedek alınsın mı?', 'CWork 53', 'YesNo', 'Question') -eq 'Yes') {
        Invoke-UiScript 'backup.ps1' 'Yedekleme'
    }
})
$logsButton.Add_Click({
    $path = Join-Path $root '.vds\logs'
    New-Item -ItemType Directory -Path $path -Force | Out-Null
    Start-Process explorer.exe -ArgumentList $path
})

$statusTimer = New-Object Windows.Forms.Timer
$statusTimer.Interval = 2500
$statusTimer.Add_Tick({ if (-not $script:busy) { Refresh-Dashboard } })
$statusTimer.Start()

$form.Add_Shown({
    Add-UiLog 'Yönetim uygulaması hazır. Otomatik yedekleme kapalıdır.'
    Refresh-Dashboard
})
$form.Add_FormClosing({
    param($sender, $eventArgs)
    $state = Get-CWorkState
    if (($state -or $script:busy) -and [Windows.Forms.MessageBox]::Show(
        'Yönetim uygulaması kapatılırsa site ve test motoru da kapanacak. Devam edilsin mi?',
        'CWork 53', 'YesNo', 'Warning'
    ) -ne 'Yes') {
        $eventArgs.Cancel = $true
    }
})

try {
    [void]$form.ShowDialog()
} finally {
    $statusTimer.Stop()
    if ($script:activeProcess -and -not $script:activeProcess.HasExited) {
        Stop-CWorkProcessTree -ProcessId $script:activeProcess.Id
    }
    try { & (Join-Path $ScriptDirectory 'stop.ps1') -Quiet } catch {}
    if ($watchdog -and -not $watchdog.HasExited) {
        Stop-Process -Id $watchdog.Id -Force -ErrorAction SilentlyContinue
    }
    if ($ownsManagerMutex) {
        try { $managerMutex.ReleaseMutex() } catch {}
    }
    $managerMutex.Dispose()
    $form.Dispose()
}
