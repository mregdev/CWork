using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Sockets;
using System.Media;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.VisualBasic;

[assembly: System.Reflection.AssemblyTitle("CWork 53 Yönetim")]
[assembly: System.Reflection.AssemblyProduct("CWork 53")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.0.0.0")]

namespace CWork53Manager
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            if (args.Length > 0 && string.Equals(args[0], "--self-test", StringComparison.OrdinalIgnoreCase))
                return SelfTest();
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs eventArgs)
            {
                ReportCrash(eventArgs.Exception, true);
            };
            AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs eventArgs)
            {
                ReportCrash(eventArgs.ExceptionObject as Exception, false);
            };
            bool created;
            using (var mutex = new Mutex(true, @"Global\CWork53Manager", out created))
            {
                if (!created)
                {
                    MessageBox.Show("CWork 53 yönetim uygulaması zaten açık.", "CWork 53",
                        MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return 0;
                }
                var identity = WindowsIdentity.GetCurrent();
                var principal = new WindowsPrincipal(identity);
                if (!principal.IsInRole(WindowsBuiltInRole.Administrator))
                {
                    MessageBox.Show("Uygulamayı yönetici olarak çalıştırın.", "CWork 53",
                        MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return 1;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                try { Application.Run(new ManagerForm()); }
                catch (Exception error) { ReportCrash(error, true); }
            }
            return 0;
        }

        private static int SelfTest()
        {
            try
            {
                var root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", ".."));
                var scripts = Path.Combine(root, "deploy", "windows-vds");
                foreach (var name in new[] { "start.ps1", "stop.ps1", "restart.ps1", "update.ps1", "manager-watchdog.ps1" })
                    if (!File.Exists(Path.Combine(scripts, name))) return 2;
                return 0;
            }
            catch { return 3; }
        }

        private static void ReportCrash(Exception error, bool showMessage)
        {
            var detail = error == null ? "Bilinmeyen hata" : error.ToString();
            try
            {
                var root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", ".."));
                var directory = Path.Combine(root, ".vds", "logs");
                Directory.CreateDirectory(directory);
                File.AppendAllText(Path.Combine(directory, "manager-crash.log"),
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + Environment.NewLine + detail +
                    Environment.NewLine + new string('-', 72) + Environment.NewLine, Encoding.UTF8);
            }
            catch { }
            if (showMessage)
                MessageBox.Show("Yönetim uygulamasında beklenmeyen bir hata oluştu. Ayrıntı manager-crash.log dosyasına yazıldı.\n\n" +
                    (error == null ? "Bilinmeyen hata" : error.Message), "CWork 53",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    internal sealed class StatusCard
    {
        internal Panel Panel;
        internal Panel Dot;
        internal Label Value;
    }

    internal sealed class ManagerForm : Form
    {
        private readonly string root;
        private readonly string scripts;
        private readonly string logs;
        private readonly Color background = Color.FromArgb(16, 20, 24);
        private readonly Color surface = Color.FromArgb(27, 32, 38);
        private readonly Color surfaceAlt = Color.FromArgb(34, 41, 48);
        private readonly Color border = Color.FromArgb(55, 65, 74);
        private readonly Color text = Color.FromArgb(234, 239, 242);
        private readonly Color muted = Color.FromArgb(148, 160, 170);
        private readonly Color accent = Color.FromArgb(66, 198, 202);
        private readonly Color accentDark = Color.FromArgb(24, 105, 110);
        private readonly Color green = Color.FromArgb(85, 201, 132);
        private readonly Color red = Color.FromArgb(235, 91, 105);
        private readonly Color amber = Color.FromArgb(235, 182, 77);

        private StatusCard webCard;
        private StatusCard testCard;
        private StatusCard vpnCard;
        private StatusCard usersCard;
        private StatusCard versionCard;
        private RichTextBox logBox;
        private Label operationLabel;
        private Label progressPercent;
        private ProgressBar progress;
        private Button dismissProgressButton;
        private readonly List<Button> buttons = new List<Button>();
        private Button startButton;
        private Button stopButton;
        private Button restartButton;
        private Process activeProcess;
        private Process watchdog;
        private string activeAction = "";
        private string operationStage = "Hazır";
        private int operationPercent;
        private DateTime operationStartedAt;
        private DateTime lastOutputAt;
        private bool busy;
        private readonly System.Windows.Forms.Timer statusTimer;
        private readonly System.Windows.Forms.Timer operationTimer;

        internal ManagerForm()
        {
            root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", ".."));
            scripts = Path.Combine(root, "deploy", "windows-vds");
            logs = Path.Combine(root, ".vds", "logs");
            Directory.CreateDirectory(logs);
            Environment.SetEnvironmentVariable("CWORK53_MANAGER_PID", Process.GetCurrentProcess().Id.ToString());

            Text = "CWork 53 Yönetim";
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(1040, 720);
            MinimumSize = new Size(760, 560);
            FormBorderStyle = FormBorderStyle.Sizable;
            MaximizeBox = true;
            MinimizeBox = true;
            SizeGripStyle = SizeGripStyle.Show;
            ShowInTaskbar = true;
            BackColor = background;
            ForeColor = text;
            Font = new Font("Segoe UI", 9F);
            AutoScaleMode = AutoScaleMode.Dpi;

            BuildInterface();
            DisableStartupTask();
            StartWatchdog();
            statusTimer = new System.Windows.Forms.Timer();
            statusTimer.Interval = 2500;
            statusTimer.Tick += delegate { if (!busy) RefreshStatus(); };
            statusTimer.Start();
            operationTimer = new System.Windows.Forms.Timer();
            operationTimer.Interval = 1000;
            operationTimer.Tick += delegate { if (busy) UpdateOperationDisplay(); };
            operationTimer.Start();
            Shown += delegate
            {
                EnsureWindowVisible();
                Activate();
                BringToFront();
                AppendLog("Yönetim uygulaması hazır. Otomatik yedekleme kapalıdır.");
                RefreshStatus();
            };
            Activated += delegate { if (WindowState == FormWindowState.Normal) EnsureWindowVisible(); };
        }

        private void BuildInterface()
        {
            var layout = new TableLayoutPanel();
            layout.Dock = DockStyle.Fill;
            layout.Padding = new Padding(22);
            layout.ColumnCount = 1;
            layout.RowCount = 5;
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 74));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 180));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 46));
            Controls.Add(layout);

            var header = new Panel { Dock = DockStyle.Fill };
            header.Controls.Add(new Label
            {
                Text = "CWORK 53",
                Font = new Font("Segoe UI Semibold", 20F),
                ForeColor = text,
                AutoSize = true,
                Location = new Point(0, 5)
            });
            header.Controls.Add(new Label
            {
                Text = "Sunucu yönetimi · Pencere kapanırsa site kapanır, VPN açık kalır.",
                ForeColor = muted,
                AutoSize = true,
                Location = new Point(2, 45)
            });
            layout.Controls.Add(header, 0, 0);

            var statuses = new FlowLayoutPanel
            {
                Dock = DockStyle.Fill,
                WrapContents = false,
                AutoScroll = true,
                FlowDirection = FlowDirection.LeftToRight
            };
            webCard = CreateStatusCard("WEB");
            testCard = CreateStatusCard("TEST MOTORU");
            vpnCard = CreateStatusCard("WIREGUARD");
            usersCard = CreateStatusCard("VPN ÜYELERİ");
            versionCard = CreateStatusCard("SÜRÜM");
            foreach (var card in new[] { webCard, testCard, vpnCard, usersCard, versionCard })
                statuses.Controls.Add(card.Panel);
            layout.Controls.Add(statuses, 0, 1);

            var actions = new FlowLayoutPanel
            {
                Dock = DockStyle.Fill,
                WrapContents = true,
                AutoScroll = true,
                FlowDirection = FlowDirection.LeftToRight
            };
            startButton = CreateButton("Siteyi Başlat", true, delegate { RunScript("start.ps1", "Site başlatma", ""); });
            stopButton = CreateButton("Siteyi Durdur", false, delegate { RunScript("stop.ps1", "Site durdurma", ""); });
            restartButton = CreateButton("Yeniden Başlat", false, delegate
            {
                if (Confirm("Site yeniden başlatılsın mı?")) RunScript("restart.ps1", "Siteyi yeniden başlatma", "");
            });
            CreateButton("Güncellemeleri Uygula", true, delegate { RunScript("update.ps1", "Güncellemeleri uygulama", ""); });
            CreateButton("Durumu Yenile", false, delegate { RefreshStatus(); AppendLog("Durum yenilendi."); });
            CreateButton("VPN Kullanıcısı Ekle", false, delegate { AddVpnUser(); });
            CreateButton("VPN Kullanıcısı Sil", false, delegate { RemoveVpnUser(); });
            CreateButton("VPN Dosyalarını Aç", false, delegate { OpenFolder(Path.Combine(root, ".vds", "vpn-clients")); });
            CreateButton("Elle Yedek Al", false, delegate
            {
                if (Confirm("Şimdi elle yedek alınsın mı?")) RunScript("backup.ps1", "Yedekleme", "");
            });
            CreateButton("Log Klasörünü Aç", false, delegate { OpenFolder(logs); });
            foreach (var button in buttons) actions.Controls.Add(button);
            layout.Controls.Add(actions, 0, 2);

            var logPanel = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                BackColor = surface,
                BorderStyle = BorderStyle.FixedSingle,
                Padding = new Padding(14, 8, 14, 10),
                ColumnCount = 1,
                RowCount = 2
            };
            logPanel.RowStyles.Add(new RowStyle(SizeType.Absolute, 25));
            logPanel.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            logPanel.Controls.Add(new Label
            {
                Text = "İŞLEM GÜNLÜĞÜ",
                ForeColor = accent,
                Font = new Font("Segoe UI Semibold", 8F),
                AutoSize = true,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                Margin = new Padding(0)
            }, 0, 0);
            logBox = new RichTextBox
            {
                ReadOnly = true,
                BorderStyle = BorderStyle.None,
                BackColor = surface,
                ForeColor = text,
                Font = new Font("Consolas", 9.5F),
                Dock = DockStyle.Fill,
                Margin = new Padding(0, 2, 0, 2),
                DetectUrls = false,
                WordWrap = false,
                ScrollBars = RichTextBoxScrollBars.Both
            };
            logPanel.Controls.Add(logBox, 0, 1);
            layout.Controls.Add(logPanel, 0, 3);

            var footer = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 4, RowCount = 1 };
            footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 63));
            footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 27));
            footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 5));
            footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 5));
            operationLabel = new Label
            {
                Text = "Hazır",
                AutoEllipsis = true,
                ForeColor = muted,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                Margin = new Padding(0)
            };
            progress = new ProgressBar
            {
                Style = ProgressBarStyle.Continuous,
                Minimum = 0,
                Maximum = 100,
                Visible = false,
                Dock = DockStyle.Fill,
                Margin = new Padding(8, 16, 8, 15)
            };
            progressPercent = new Label
            {
                Text = "",
                ForeColor = accent,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleRight,
                Margin = new Padding(0)
            };
            dismissProgressButton = new Button
            {
                Text = "×",
                Visible = false,
                Dock = DockStyle.Fill,
                FlatStyle = FlatStyle.Flat,
                BackColor = background,
                ForeColor = muted,
                Font = new Font("Segoe UI", 11F),
                Margin = new Padding(6, 7, 0, 6),
                Cursor = Cursors.Hand,
                TabStop = false
            };
            dismissProgressButton.FlatAppearance.BorderColor = border;
            dismissProgressButton.Click += delegate
            {
                progress.Visible = false;
                progressPercent.Text = "";
                dismissProgressButton.Visible = false;
                operationLabel.Text = "Hazır";
                operationLabel.ForeColor = muted;
            };
            footer.Controls.Add(operationLabel, 0, 0);
            footer.Controls.Add(progress, 1, 0);
            footer.Controls.Add(progressPercent, 2, 0);
            footer.Controls.Add(dismissProgressButton, 3, 0);
            layout.Controls.Add(footer, 0, 4);
        }

        private StatusCard CreateStatusCard(string title)
        {
            var panel = new Panel
            {
                Width = 184,
                Height = 82,
                Margin = new Padding(0, 0, 10, 0),
                BackColor = surface,
                BorderStyle = BorderStyle.FixedSingle
            };
            var dot = new Panel { Size = new Size(8, 8), Location = new Point(15, 18), BackColor = muted };
            panel.Controls.Add(dot);
            panel.Controls.Add(new Label
            {
                Text = title,
                AutoSize = true,
                Location = new Point(31, 13),
                ForeColor = muted,
                Font = new Font("Segoe UI Semibold", 8F)
            });
            var value = new Label
            {
                Text = "Kontrol ediliyor",
                AutoEllipsis = true,
                Size = new Size(150, 25),
                Location = new Point(15, 43),
                ForeColor = text,
                Font = new Font("Segoe UI Semibold", 11F)
            };
            panel.Controls.Add(value);
            return new StatusCard { Panel = panel, Dot = dot, Value = value };
        }

        private Button CreateButton(string label, bool primary, EventHandler action)
        {
            var button = new Button
            {
                Text = label,
                Size = new Size(165, 45),
                Margin = new Padding(0, 0, 8, 10),
                FlatStyle = FlatStyle.Flat,
                BackColor = primary ? accentDark : surface,
                ForeColor = text,
                Cursor = Cursors.Hand,
                Tag = primary
            };
            button.FlatAppearance.BorderSize = 1;
            button.FlatAppearance.BorderColor = primary ? accent : border;
            button.MouseEnter += delegate { if (button.Enabled) button.BackColor = surfaceAlt; };
            button.MouseLeave += delegate { button.BackColor = (bool)button.Tag ? accentDark : surface; };
            button.Click += action;
            buttons.Add(button);
            return button;
        }

        private void RunScript(string file, string action, string extraArguments)
        {
            if (busy) return;
            var script = Path.Combine(scripts, file);
            if (!File.Exists(script)) { AppendLog("Dosya bulunamadı: " + script); return; }
            SetBusy(true, action);
            AppendLog(action + " başlatıldı.");
            var info = new ProcessStartInfo
            {
                FileName = "powershell.exe",
                Arguments = "-NoProfile -ExecutionPolicy Bypass -File " + Quote(script) + " " + extraArguments,
                WorkingDirectory = root,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            var process = new Process { StartInfo = info, EnableRaisingEvents = true };
            process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (args.Data != null) SafeUi(delegate { HandleProcessLine(args.Data); });
            };
            process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (args.Data != null) SafeUi(delegate { HandleProcessLine(args.Data); });
            };
            process.Exited += delegate
            {
                SafeUi(delegate { CompleteAction(process); });
            };
            try
            {
                activeProcess = process;
                activeAction = action;
                process.Start();
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
            }
            catch (Exception error)
            {
                AppendLog(action + " başlatılamadı: " + error.Message);
                process.Dispose();
                activeProcess = null;
                activeAction = "";
                FinishOperation(false, action + " başlatılamadı");
            }
        }

        private void HandleProcessLine(string line)
        {
            lastOutputAt = DateTime.Now;
            var marker = Regex.Match(line, "^::CWORK_PROGRESS::([0-9]{1,3})::(.*)$");
            if (marker.Success)
            {
                int value;
                if (int.TryParse(marker.Groups[1].Value, out value))
                    SetOperationProgress(value, marker.Groups[2].Value.Trim());
                return;
            }
            AppendLog(line);
        }

        private void CompleteAction(Process process)
        {
            int exitCode = -1;
            // Exited olayi bu noktada ana PowerShell isleminin bittigini zaten
            // garanti eder. WaitForExit() cagirmak, baslatilan uzun omurlu alt
            // islemler stdout taniticisini miras aldiginda UI is parcacigini
            // sonsuza kadar kilitleyebilir.
            try { exitCode = process.ExitCode; } catch { }
            var completedAction = activeAction;
            AppendLog(exitCode == 0
                ? completedAction + " tamamlandı."
                : completedAction + " hata kodu " + exitCode + " ile bitti.");
            try { process.CancelOutputRead(); } catch { }
            try { process.CancelErrorRead(); } catch { }
            process.Dispose();
            activeProcess = null;
            activeAction = "";
            FinishOperation(exitCode == 0, completedAction);
            RefreshStatus();
            if (exitCode == 0 && completedAction == "Güncellemeleri uygulama" && ManagerUpdateWaiting())
            {
                AppendLog("Yönetim uygulamasının yeni sürümü indirildi. Bu pencereyi kapatıp CWork-Yonetim.cmd dosyasını yeniden açın.");
                MessageBox.Show("Yönetim uygulaması da güncellendi. Yeni sürüm için bu pencereyi kapatıp CWork-Yonetim.cmd dosyasını yeniden açın.",
                    "CWork 53", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }

        private bool ManagerUpdateWaiting()
        {
            try
            {
                var source = Path.Combine(scripts, "manager-app", "CWork53Manager.cs");
                var executable = Application.ExecutablePath;
                return File.Exists(source) && File.Exists(executable) &&
                    File.GetLastWriteTimeUtc(source) > File.GetLastWriteTimeUtc(executable);
            }
            catch { return false; }
        }

        private void SafeUi(Action action)
        {
            if (IsDisposed || !IsHandleCreated) return;
            try { BeginInvoke(action); } catch { }
        }

        private void SetBusy(bool value, string message)
        {
            busy = value;
            if (value)
            {
                operationStartedAt = DateTime.Now;
                lastOutputAt = operationStartedAt;
                operationStage = message;
                operationPercent = 1;
                progress.Style = ProgressBarStyle.Continuous;
                progress.Value = operationPercent;
                progress.Visible = true;
                progressPercent.Text = operationPercent + "%";
                dismissProgressButton.Visible = false;
                operationLabel.ForeColor = accent;
                UpdateOperationDisplay();
            }
            foreach (var button in buttons) button.Enabled = !value;
        }

        private void SetOperationProgress(int value, string stage)
        {
            operationPercent = Math.Max(0, Math.Min(100, value));
            if (!string.IsNullOrWhiteSpace(stage)) operationStage = stage;
            var indeterminateStage = operationStage.IndexOf("uzun surebilir", StringComparison.OrdinalIgnoreCase) >= 0;
            progress.Style = indeterminateStage ? ProgressBarStyle.Marquee : ProgressBarStyle.Continuous;
            progress.MarqueeAnimationSpeed = indeterminateStage ? 24 : 0;
            if (!indeterminateStage) progress.Value = operationPercent;
            progress.Visible = true;
            progressPercent.Text = operationPercent + (indeterminateStage ? "%+" : "%");
            UpdateOperationDisplay();
        }

        private void UpdateOperationDisplay()
        {
            var elapsed = DateTime.Now - operationStartedAt;
            var silent = DateTime.Now - lastOutputAt;
            operationLabel.Text = operationStage + " · " + FormatDuration(elapsed) + " geçti · son çıktı " +
                Math.Max(0, (int)silent.TotalSeconds) + " sn önce";
            operationLabel.ForeColor = silent.TotalSeconds >= 60 ? amber : accent;
        }

        private void FinishOperation(bool succeeded, string action)
        {
            busy = false;
            var elapsed = DateTime.Now - operationStartedAt;
            if (succeeded)
            {
                operationPercent = 100;
                progress.Style = ProgressBarStyle.Continuous;
                progress.Value = 100;
                progressPercent.Text = "100%";
                operationLabel.Text = action + " tamamlandı · " + FormatDuration(elapsed);
                operationLabel.ForeColor = green;
                SystemSounds.Asterisk.Play();
            }
            else
            {
                progress.Style = ProgressBarStyle.Continuous;
                progress.Value = operationPercent;
                progressPercent.Text = operationPercent + "%";
                operationLabel.Text = action + " · hata oluştu · " + FormatDuration(elapsed);
                operationLabel.ForeColor = red;
                SystemSounds.Exclamation.Play();
            }
            progress.Visible = true;
            dismissProgressButton.Visible = true;
            foreach (var button in buttons) button.Enabled = true;
        }

        private static string FormatDuration(TimeSpan elapsed)
        {
            if (elapsed.TotalHours >= 1) return ((int)elapsed.TotalHours) + " sa " + elapsed.Minutes + " dk";
            if (elapsed.TotalMinutes >= 1) return ((int)elapsed.TotalMinutes) + " dk " + elapsed.Seconds + " sn";
            return Math.Max(0, (int)elapsed.TotalSeconds) + " sn";
        }

        private void AppendLog(string message)
        {
            if (string.IsNullOrWhiteSpace(message)) return;
            var clean = Regex.Replace(message, "\\x1B\\[[0-9;?]*[ -/]*[@-~]", "");
            if (logBox.TextLength > 250000)
            {
                logBox.Select(0, 50000);
                logBox.SelectedText = "";
            }
            var color = text;
            if (Regex.IsMatch(clean, "hata|error|failed|basarisiz", RegexOptions.IgnoreCase)) color = red;
            else if (Regex.IsMatch(clean, "tamam|hazir|eklendi|guncelleme hazir|başar", RegexOptions.IgnoreCase)) color = green;
            else if (Regex.IsMatch(clean, "uyari|warning|atlandi", RegexOptions.IgnoreCase)) color = amber;
            logBox.SelectionStart = logBox.TextLength;
            logBox.SelectionColor = muted;
            logBox.AppendText("[" + DateTime.Now.ToString("HH:mm:ss") + "] ");
            logBox.SelectionColor = color;
            logBox.AppendText(clean + Environment.NewLine);
            logBox.SelectionStart = logBox.TextLength;
            logBox.SelectionLength = 0;
            logBox.ScrollToCaret();
        }

        private void EnsureWindowVisible()
        {
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            if (WindowState == FormWindowState.Maximized) return;
            var area = Screen.FromRectangle(Bounds).WorkingArea;
            if (!area.IntersectsWith(Bounds)) area = Screen.PrimaryScreen.WorkingArea;
            var targetWidth = Math.Min(Width, area.Width);
            var targetHeight = Math.Min(Height, area.Height);
            if (targetWidth < MinimumSize.Width || targetHeight < MinimumSize.Height)
                MinimumSize = new Size(Math.Min(MinimumSize.Width, area.Width), Math.Min(MinimumSize.Height, area.Height));
            Size = new Size(targetWidth, targetHeight);
            var x = Math.Max(area.Left, Math.Min(Left, area.Right - Width));
            var y = Math.Max(area.Top, Math.Min(Top, area.Bottom - Height));
            Location = new Point(x, y);
        }

        private void RefreshStatus()
        {
            try
            {
                var web = TestPort(3000, 150);
                var tester = TestPort(43142, 150);
                var vpn = ServiceRunning("WireGuardTunnel$CWork53");
                var users = CountVpnUsers();
                var version = CaptureOutput("git.exe", "-C " + Quote(root) + " rev-parse --short HEAD").Trim();
                SetCard(webCard, web ? "Çalışıyor" : "Kapalı", web ? green : red);
                SetCard(testCard, tester ? "Hazır" : "Kapalı", tester ? green : red);
                SetCard(vpnCard, vpn ? "Bağlı" : "Kapalı", vpn ? green : red);
                SetCard(usersCard, users + " kullanıcı", green);
                SetCard(versionCard, string.IsNullOrWhiteSpace(version) ? "Bilinmiyor" : version, muted);
                if (!busy)
                {
                    startButton.Enabled = !web;
                    stopButton.Enabled = web || tester;
                    restartButton.Enabled = web || tester;
                }
            }
            catch (Exception error) { AppendLog("Durum okunamadı: " + error.Message); }
        }

        private void SetCard(StatusCard card, string value, Color dot)
        {
            card.Value.Text = value;
            card.Dot.BackColor = dot;
        }

        private static bool TestPort(int port, int timeout)
        {
            using (var client = new TcpClient())
            {
                try
                {
                    var result = client.BeginConnect("127.0.0.1", port, null, null);
                    using (result.AsyncWaitHandle)
                    {
                        if (!result.AsyncWaitHandle.WaitOne(timeout, false)) return false;
                        client.EndConnect(result);
                        return true;
                    }
                }
                catch { return false; }
            }
        }

        private static bool ServiceRunning(string name)
        {
            try
            {
                using (var service = new ServiceController(name)) return service.Status == ServiceControllerStatus.Running;
            }
            catch { return false; }
        }

        private int CountVpnUsers()
        {
            var path = Path.Combine(root, ".vds", "wireguard", "server.json");
            if (!File.Exists(path)) return 0;
            return Regex.Matches(File.ReadAllText(path), "\\\"name\\\"\\s*:").Count;
        }

        private void AddVpnUser()
        {
            var name = Interaction.InputBox("Yeni VPN kullanıcı adı:", "VPN kullanıcısı ekle", "").Trim();
            if (name.Length == 0) return;
            if (!Regex.IsMatch(name, "^[A-Za-z0-9_-]{2,32}$"))
            {
                MessageBox.Show("Ad 2-32 karakter olmalı; yalnızca harf, rakam, _ ve - kullanılabilir.",
                    "Geçersiz ad", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            RunScript("vpn-add-user.ps1", "VPN kullanıcısı ekleme", "-Name " + name);
        }

        private void RemoveVpnUser()
        {
            var name = Interaction.InputBox("Silinecek VPN kullanıcı adı:", "VPN kullanıcısı sil", "").Trim();
            if (name.Length == 0) return;
            if (MessageBox.Show(name + " kullanıcısının VPN erişimi kaldırılsın mı?", "CWork 53",
                MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes)
                RunScript("vpn-remove-user.ps1", "VPN kullanıcısı silme", "-Name " + name);
        }

        private bool Confirm(string message)
        {
            return MessageBox.Show(message, "CWork 53", MessageBoxButtons.YesNo,
                MessageBoxIcon.Question) == DialogResult.Yes;
        }

        private static string Quote(string value) { return "\"" + value.Replace("\"", "\\\"") + "\""; }

        private void OpenFolder(string path)
        {
            Directory.CreateDirectory(path);
            Process.Start("explorer.exe", Quote(path));
        }

        private static string CaptureOutput(string file, string arguments)
        {
            try
            {
                var info = new ProcessStartInfo
                {
                    FileName = file,
                    Arguments = arguments,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true
                };
                using (var process = Process.Start(info))
                {
                    var output = process.StandardOutput.ReadToEndAsync();
                    if (!process.WaitForExit(2000))
                    {
                        try { process.Kill(); } catch { }
                        return "";
                    }
                    return output.Wait(1000) ? output.Result : "";
                }
            }
            catch { return ""; }
        }

        private void DisableStartupTask()
        {
            RunHidden("schtasks.exe", "/Delete /TN CWork53 /F", false);
        }

        private void StartWatchdog()
        {
            var path = Path.Combine(scripts, "manager-watchdog.ps1");
            if (!File.Exists(path)) return;
            var current = Process.GetCurrentProcess();
            var args = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File " + Quote(path) +
                " -ManagerProcessId " + current.Id + " -ManagerStartedAt " + Quote(current.StartTime.ToUniversalTime().ToString("o"));
            watchdog = RunHidden("powershell.exe", args, true);
        }

        private static Process RunHidden(string file, string arguments, bool returnProcess)
        {
            try
            {
                var process = Process.Start(new ProcessStartInfo
                {
                    FileName = file,
                    Arguments = arguments,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                });
                if (!returnProcess && process != null) process.Dispose();
                return returnProcess ? process : null;
            }
            catch { return null; }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if ((busy || File.Exists(Path.Combine(root, ".vds", "state.json"))) &&
                MessageBox.Show("Uygulama kapanırsa site ve test motoru da kapanacak. Devam edilsin mi?",
                    "CWork 53", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes)
            {
                e.Cancel = true;
                return;
            }
            base.OnFormClosing(e);
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            statusTimer.Stop();
            operationTimer.Stop();
            if (activeProcess != null && !activeProcess.HasExited)
                RunHidden("taskkill.exe", "/PID " + activeProcess.Id + " /T /F", false);
            RunStopSynchronously();
            if (watchdog != null && !watchdog.HasExited)
                RunHidden("taskkill.exe", "/PID " + watchdog.Id + " /T /F", false);
            base.OnFormClosed(e);
        }

        private void RunStopSynchronously()
        {
            var path = Path.Combine(scripts, "stop.ps1");
            if (!File.Exists(path)) return;
            try
            {
                var process = Process.Start(new ProcessStartInfo
                {
                    FileName = "powershell.exe",
                    Arguments = "-NoProfile -ExecutionPolicy Bypass -File " + Quote(path) + " -Quiet -NoProgress",
                    WorkingDirectory = root,
                    UseShellExecute = false,
                    CreateNoWindow = true
                });
                if (process != null) { process.WaitForExit(10000); process.Dispose(); }
            }
            catch { }
        }
    }
}
