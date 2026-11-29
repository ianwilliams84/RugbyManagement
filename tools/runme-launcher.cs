// Rugby Management launcher - compiled to runme.exe with the rugby ball icon
// (see tools\build-runme.ps1).
//
// A small window of its own, not a console. Asked for 2026-11-29 ("like TMP
// and Graveney Homework, so the cmd runs inside the exe and doesn't spawn
// separately"). Before, runme.exe was a console app: Windows 11 opened it in
// a separate generic terminal window. Now runme.exe itself starts Node,
// hidden, shows the server's output in its own window, and carries the rugby
// ball icon and title on the taskbar. Closing the window stops the server.
// Starting it again while it's already open just brings the open window to
// the front.
//
// Ported from Graveney Homework Manager's scripts\launcher.cs (itself from
// TaskManager's build\Launcher.cs). This app has no build step, so Restart is
// all a code change needs.
//
//   runme.exe       the normal server (node server/index.js)
//   runme.exe dev   node --watch: restarts itself whenever a file is saved
//
// runme.bat still works for anyone who prefers a console.
//
// NOTE: must stay C# 5 compatible - compiled by the .NET Framework csc.exe
// (no string interpolation, no ?. , no Process.Kill(entireTree)).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Rugby Management")]
[assembly: AssemblyProduct("Rugby Management")]
[assembly: AssemblyDescription("Starts the Rugby Management site")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

class Launcher
{
    const string AppTitle = "Rugby Management";
    const string DefaultPort = "3001";
    const string ServerScript = "server/index.js";

    static string RootDir;
    static string NodeExe;
    static string Port;
    static bool DevMode;
    static string LogFile;

    static Process Server;
    static readonly object serverGate = new object();
    static LauncherForm UI;

    // The install step currently running, so closing the window stops it too.
    static Process CurrentChild;
    static readonly object childGate = new object();

    // Set when the window is closing, so nothing starts a server nobody can stop.
    static volatile bool ShuttingDown;
    // Set while WE are stopping the server (Restart), so its exit isn't reported as a crash.
    static volatile bool StoppingOnPurpose;

    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
    const int SW_RESTORE = 9;

    [STAThread]
    static int Main(string[] args)
    {
        DevMode = args.Length > 0 &&
                  args[0].Trim('-', '/').Equals("dev", StringComparison.OrdinalIgnoreCase);

        RootDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        Directory.SetCurrentDirectory(RootDir);
        LogFile = Path.Combine(Path.GetTempPath(), "rugby-management-launcher.log");
        // RUGBY_LAUNCHER_PORT exists for testing the launcher beside a running copy.
        Port = Environment.GetEnvironmentVariable("RUGBY_LAUNCHER_PORT");
        if (string.IsNullOrEmpty(Port)) Port = ReadPort();

        // One launcher per project folder: a second double-click (or the
        // pinned taskbar icon) brings the open window forward instead.
        string mutexName = "Local\\RugbyManagementLauncher_" +
            Regex.Replace(RootDir.ToLowerInvariant(), "[^a-z0-9]", "_");
        bool firstInstance;
        var mutex = new Mutex(true, mutexName, out firstInstance);
        if (!firstInstance)
        {
            if (!FocusExistingWindow()) OpenBrowser();
            return 0;
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        UI = new LauncherForm();
        Application.Run(UI);
        GC.KeepAlive(mutex);
        return 0;
    }

    static bool FocusExistingWindow()
    {
        string me = Assembly.GetExecutingAssembly().Location;
        int myId = Process.GetCurrentProcess().Id;
        foreach (Process p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(me)))
        {
            try
            {
                if (p.Id == myId) continue;
                if (!string.Equals(p.MainModule.FileName, me, StringComparison.OrdinalIgnoreCase)) continue;
                IntPtr h = p.MainWindowHandle;
                if (h == IntPtr.Zero) continue;
                if (IsIconic(h)) ShowWindow(h, SW_RESTORE);
                SetForegroundWindow(h);
                return true;
            }
            catch { }
        }
        return false;
    }

    // ---- The window --------------------------------------------------------

    class LauncherForm : Form
    {
        readonly TextBox logBox;
        readonly Button openBtn, restartBtn;
        readonly LinkLabel urlLink;
        readonly Label statusLabel;
        bool closing;

        public LauncherForm()
        {
            Text = AppTitle + (DevMode ? " (dev)" : "");
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            ClientSize = new Size(900, 540);
            MinimumSize = new Size(560, 320);
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Segoe UI", 9.5f);
            BackColor = Color.White;

            var bar = new FlowLayoutPanel();
            bar.Dock = DockStyle.Top;
            bar.Height = 48;
            bar.Padding = new Padding(10, 9, 10, 6);
            bar.WrapContents = false;
            bar.BackColor = Color.FromArgb(0x1C, 0x77, 0x32);   // rugby green

            openBtn = MakeButton("Open in browser", delegate { OpenBrowser(); });
            restartBtn = MakeButton("Restart", delegate
            {
                RunInBackground(delegate
                {
                    Log("Restarting...");
                    StopServer();
                    if (StartServer()) SetRunning();
                    else UI.SetStatus("Didn't start", Color.Salmon);
                });
            });
            bar.Controls.Add(openBtn);
            if (!DevMode) bar.Controls.Add(restartBtn);

            urlLink = new LinkLabel();
            urlLink.Text = "http://localhost:" + Port;
            urlLink.AutoSize = true;
            urlLink.Margin = new Padding(14, 7, 0, 0);
            urlLink.LinkColor = Color.White;
            urlLink.ActiveLinkColor = Color.FromArgb(220, 240, 225);
            urlLink.LinkClicked += delegate { OpenBrowser(); };
            bar.Controls.Add(urlLink);

            statusLabel = new Label();
            statusLabel.AutoSize = true;
            statusLabel.Margin = new Padding(14, 7, 0, 0);
            bar.Controls.Add(statusLabel);

            logBox = new TextBox();
            logBox.Multiline = true;
            logBox.ReadOnly = true;
            logBox.ScrollBars = ScrollBars.Vertical;
            logBox.WordWrap = true;
            logBox.Dock = DockStyle.Fill;
            logBox.BorderStyle = BorderStyle.None;
            logBox.Font = new Font("Consolas", 9.5f);
            logBox.BackColor = Color.FromArgb(20, 28, 23);
            logBox.ForeColor = Color.FromArgb(220, 232, 224);

            Controls.Add(logBox);
            Controls.Add(bar);
            logBox.BringToFront();

            SetBusy(true);
            SetStatus("Starting...", Color.Gainsboro);
        }

        Button MakeButton(string text, EventHandler onClick)
        {
            var b = new Button();
            b.Text = text;
            b.AutoSize = true;
            b.Height = 30;
            b.Margin = new Padding(0, 0, 8, 0);
            b.Padding = new Padding(6, 0, 6, 0);
            b.FlatStyle = FlatStyle.System;
            b.Click += onClick;
            return b;
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            var t = new Thread(delegate()
            {
                try { Startup(); }
                catch (Exception ex)
                {
                    Log("Error: " + ex.Message);
                    SetStatus("Error", Color.Salmon);
                }
            });
            t.IsBackground = true;
            t.Start();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!closing)
            {
                closing = true;
                ShuttingDown = true;
                Text = AppTitle + " - stopping...";
                Cursor = Cursors.WaitCursor;
                KillChild();
                StopServer();
            }
            base.OnFormClosing(e);
        }

        void OnUi(Action a)
        {
            if (IsDisposed || closing) return;
            try
            {
                if (InvokeRequired) BeginInvoke(a);
                else a();
            }
            catch (InvalidOperationException) { } // window already gone
        }

        public void Append(string line)
        {
            OnUi(delegate
            {
                // Keep the box from growing without bound on a long-running session.
                if (logBox.TextLength > 400000) logBox.Text = logBox.Text.Substring(200000);
                logBox.AppendText(line + Environment.NewLine);
            });
        }

        public void SetBusy(bool busy)
        {
            OnUi(delegate { restartBtn.Enabled = !busy; });
        }

        public void SetStatus(string text, Color color)
        {
            OnUi(delegate
            {
                statusLabel.Text = text;
                statusLabel.ForeColor = color;
            });
        }
    }

    static readonly Regex Ansi = new Regex("\u001B\\[[0-9;?]*[ -/]*[@-~]");
    static readonly object logGate = new object();

    // Every line goes to the window AND to %TEMP%\rugby-management-launcher.log,
    // so there is something to read after the window has been closed.
    static void Log(string line)
    {
        if (line == null) return;
        line = Ansi.Replace(line, "");
        lock (logGate)
        {
            try { File.AppendAllText(LogFile, line + Environment.NewLine); } catch { }
        }
        if (UI != null) UI.Append(line);
    }

    static void Log()
    {
        Log("");
    }

    static void SetRunning()
    {
        UI.SetStatus(DevMode ? "● Running (restarts on save)" : "● Running", Color.FromArgb(200, 255, 210));
    }

    static void RunInBackground(ThreadStart work)
    {
        UI.SetBusy(true);
        var t = new Thread(delegate()
        {
            try { work(); }
            catch (Exception ex) { Log("Error: " + ex.Message); }
            finally { UI.SetBusy(false); }
        });
        t.IsBackground = true;
        t.Start();
    }

    // ---- Startup (runs on a background thread) -----------------------------

    static void Startup()
    {
        try { File.WriteAllText(LogFile, ""); } catch { }
        Log("==========================================");
        Log("  " + AppTitle + (DevMode ? "  (dev - restarts on save)" : ""));
        Log("==========================================");
        Log();

        NodeExe = FindNode();
        if (NodeExe == null)
        {
            Log("ERROR: Node.js not found.");
            Log("Install Node 20 or newer (the LTS build) from https://nodejs.org and re-run.");
            UI.SetStatus("Node.js not found", Color.Salmon);
            return;
        }
        // npm (a .cmd) finds node through PATH, so make sure it's there.
        Environment.SetEnvironmentVariable(
            "PATH", Path.GetDirectoryName(NodeExe) + ";" + Environment.GetEnvironmentVariable("PATH"));
        Log("Using Node " + RunCapture(NodeExe, "--version").Trim());
        Log();

        if (!Directory.Exists(Path.Combine(RootDir, "node_modules")))
        {
            Log("Installing dependencies (first run only, this takes a minute)...");
            UI.SetStatus("Installing...", Color.Orange);
            if (RunStreaming("cmd.exe", "/c npm install") != 0)
            {
                Log("npm install failed.");
                UI.SetStatus("Install failed", Color.Salmon);
                return;
            }
            Log();
        }

        // A failed start (e.g. NAS unreachable) leaves the window open, so you
        // can fix it and click Restart instead of relaunching.
        if (!StartServer())
        {
            UI.SetStatus("Didn't start", Color.Salmon);
            UI.SetBusy(false);
            return;
        }
        SetRunning();
        OpenBrowser();

        Log();
        if (DevMode) Log("Saving a file restarts the server by itself.");
        else Log("Changed the code or pulled from GitHub?  Click Restart (a few seconds).");
        Log("Close this window to stop the server.");
        Log();
        UI.SetBusy(false);
    }

    // ---- Server control ---------------------------------------------------

    static bool StartServer()
    {
        if (ShuttingDown) return false;
        KillLeftoverServer();

        // Something else still holding the port would make the readiness check
        // below pass against the wrong server - say so instead.
        List<int> holders = FindPidsListeningOn(Port);
        if (holders.Count > 0)
        {
            Log("Port " + Port + " is already in use by PID " + holders[0] +
                ", which isn't a Rugby Management server this launcher can stop.");
            Log("Close whatever is using it (Task Manager > Details > that PID), then click Restart.");
            return false;
        }

        var psi = new ProcessStartInfo(NodeExe, (DevMode ? "--watch " : "") + ServerScript);
        psi.UseShellExecute = false;
        psi.WorkingDirectory = RootDir;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        // No console window. Node still gets a hidden console of its own, so
        // anything IT starts (the Claude CLI for match reports) shares that and
        // doesn't pop up a window either.
        psi.CreateNoWindow = true;
        // Bind the port we're about to wait on. dotenv doesn't override a
        // variable that's already set, so this matches what the env file says.
        psi.EnvironmentVariables["PORT"] = Port;
        NoColour(psi);

        var proc = new Process();
        proc.StartInfo = psi;
        proc.EnableRaisingEvents = true;
        proc.OutputDataReceived += delegate(object o, DataReceivedEventArgs e) { Log(e.Data); };
        proc.ErrorDataReceived  += delegate(object o, DataReceivedEventArgs e) { Log(e.Data); };
        proc.Exited += delegate
        {
            if (ShuttingDown || StoppingOnPurpose) return;
            int code = -1;
            try { code = proc.ExitCode; } catch { }
            Log();
            Log("The server stopped (exit code " + code + "). Click Restart to start it again.");
            UI.SetStatus("Stopped", Color.Salmon);
        };

        try
        {
            proc.Start();
            proc.BeginOutputReadLine();
            proc.BeginErrorReadLine();
        }
        catch (Exception ex)
        {
            Log("Could not start the server: " + ex.Message);
            return false;
        }
        lock (serverGate) Server = proc;

        Log("Starting the server...");
        UI.SetStatus("Starting...", Color.Orange);
        var sw = Stopwatch.StartNew();
        // A cold NAS share can make the first start slow.
        if (!WaitForSite(proc, 120000))
        {
            if (proc.HasExited) Log("The server stopped while starting up. See the output above.");
            else
            {
                Log("The site did not answer within 2 minutes. See the output above.");
                StopServer();
            }
            return false;
        }

        Log("Ready on http://localhost:" + Port + " (" + sw.Elapsed.TotalSeconds.ToString("0.0") + "s)");
        return true;
    }

    static void StopServer()
    {
        Process p;
        lock (serverGate) { p = Server; Server = null; }
        if (p == null) return;
        StoppingOnPurpose = true;
        try
        {
            if (!p.HasExited)
            {
                // The whole tree: a match report in progress has the Claude CLI under Node.
                KillTree(p.Id);
                p.WaitForExit(10000);
            }
        }
        catch { }
        StoppingOnPurpose = false;
    }

    static void KillTree(int pid)
    {
        RunWait("taskkill", "/PID " + pid + " /T /F");
    }

    static void KillChild()
    {
        lock (childGate)
        {
            if (CurrentChild == null) return;
            try { if (!CurrentChild.HasExited) KillTree(CurrentChild.Id); } catch { }
            CurrentChild = null;
        }
    }

    /// Stops a Rugby Management server left over from a previous session - an
    /// old console launcher, or a window that died without stopping it. Only a
    /// node.exe LISTENING on our port whose command line is this app's server
    /// is touched; anything else on the port is reported, not killed.
    static void KillLeftoverServer()
    {
        bool killedAny = false;
        foreach (int pid in FindPidsListeningOn(Port))
        {
            if (!LooksLikeOurServer(pid)) continue;
            Log("Found a Rugby Management server already running (PID " + pid + ") - stopping it first.");
            try { KillTree(pid); } catch { }
            killedAny = true;
        }
        if (killedAny) Thread.Sleep(800); // let Windows release the socket
    }

    static List<int> FindPidsListeningOn(string port)
    {
        var pids = new List<int>();
        foreach (string rawLine in RunCapture("netstat", "-ano -p TCP").Split('\n'))
        {
            string line = rawLine.Trim();
            if (line.IndexOf("LISTENING", StringComparison.OrdinalIgnoreCase) < 0) continue;
            string[] parts = line.Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
            // Expected columns: Proto  LocalAddress  ForeignAddress  State  PID
            if (parts.Length < 5) continue;
            int colon = parts[1].LastIndexOf(':');
            if (colon < 0 || parts[1].Substring(colon + 1) != port) continue;
            int pid;
            if (int.TryParse(parts[parts.Length - 1], out pid) && !pids.Contains(pid)) pids.Add(pid);
        }
        return pids;
    }

    static bool LooksLikeOurServer(int pid)
    {
        // wmic is gone from current Windows 11, so ask CIM through PowerShell
        // (prints "Name=node.exe" then the command line).
        string info = RunCapture("powershell.exe",
            "-NoProfile -NonInteractive -Command \"$p = Get-CimInstance Win32_Process -Filter 'ProcessId=" + pid +
            "'; if ($p) { 'Name=' + $p.Name; $p.CommandLine }\"");
        if (info.IndexOf("Name=node.exe", StringComparison.OrdinalIgnoreCase) < 0) return false;
        return info.IndexOf("server/index.js", StringComparison.OrdinalIgnoreCase) >= 0
            || info.IndexOf("server\\index.js", StringComparison.OrdinalIgnoreCase) >= 0;
    }

    /// Ready means the site actually answers, not just that the port is open.
    /// "/" redirects (to /squad, or /setup until setup is finished), so any
    /// answer below 500 counts.
    static bool WaitForSite(Process proc, int timeoutMs)
    {
        var sw = Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < timeoutMs)
        {
            if (ShuttingDown || proc.HasExited) return false;
            try
            {
                var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + Port + "/");
                req.Timeout = 2000;
                req.AllowAutoRedirect = false;
                using (var resp = (HttpWebResponse)req.GetResponse())
                {
                    if ((int)resp.StatusCode < 500) return true;
                }
            }
            catch (WebException ex)
            {
                var r = ex.Response as HttpWebResponse;
                if (r != null && (int)r.StatusCode < 500) return true;
            }
            catch { }
            Thread.Sleep(300);
        }
        return false;
    }

    // ---- Plumbing ---------------------------------------------------------

    static void OpenBrowser()
    {
        if (Environment.GetEnvironmentVariable("RUGBY_LAUNCHER_NO_BROWSER") == "1") return; // tests
        try
        {
            var psi = new ProcessStartInfo("http://localhost:" + Port);
            psi.UseShellExecute = true;
            Process.Start(psi);
        }
        catch { /* not fatal - the address is shown in the window */ }
    }

    /// The bundled node\node.exe (the shareable download ships one), else
    /// node.exe on PATH, else the usual install folders. A full path either
    /// way, so PATH can be fixed up for npm.
    static string FindNode()
    {
        string bundled = Path.Combine(RootDir, "node", "node.exe");
        if (File.Exists(bundled)) return bundled;

        string onPath = RunCapture("cmd.exe", "/c where node").Split('\n')[0].Trim();
        if (onPath.Length > 0 && File.Exists(onPath)) return onPath;

        foreach (string cand in new[]
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "nodejs", "node.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "nodejs", "node.exe"),
        })
        {
            if (File.Exists(cand)) return cand;
        }
        return null;
    }

    /// The server reads PORT from the same env files, in the same order, as
    /// server/envPath.js: RUGBY_ENV (or the pre-1.0 IRONSIDES_ENV), a secrets
    /// file next to the app folder, then pw.env and .env in the app folder.
    /// The first one that sets PORT wins. Falls back to 3001, the server's own
    /// default.
    static string ReadPort()
    {
        string secrets = Path.Combine(Path.GetDirectoryName(RootDir), "secrets");
        var files = new List<string>();
        string named = Environment.GetEnvironmentVariable("RUGBY_ENV");
        if (string.IsNullOrEmpty(named)) named = Environment.GetEnvironmentVariable("IRONSIDES_ENV");
        if (!string.IsNullOrEmpty(named)) files.Add(named);
        else
        {
            files.Add(Path.Combine(secrets, "rugby-management.env"));
            files.Add(Path.Combine(secrets, "ironsides.env"));
        }
        files.Add(Path.Combine(RootDir, "pw.env"));
        files.Add(Path.Combine(RootDir, ".env"));

        foreach (string envFile in files)
        {
            try
            {
                if (!File.Exists(envFile)) continue;
                foreach (string raw in File.ReadAllLines(envFile))
                {
                    string line = raw.Trim();
                    if (!line.StartsWith("PORT=")) continue;
                    string v = line.Substring(5).Trim().Trim('"', '\'');
                    int n;
                    if (int.TryParse(v, out n) && n > 0 && n < 65536) return v;
                }
            }
            catch { }
        }
        return DefaultPort;
    }

    /// Plain text output: the window doesn't render colour codes, and Node
    /// writes UTF-8 (the app's dashes would come out garbled in the ANSI codepage).
    static void NoColour(ProcessStartInfo psi)
    {
        psi.EnvironmentVariables["FORCE_COLOR"] = "0";
        psi.EnvironmentVariables["NO_COLOR"] = "1";
        psi.StandardOutputEncoding = System.Text.Encoding.UTF8;
        psi.StandardErrorEncoding = System.Text.Encoding.UTF8;
    }

    /// Runs a process with its output streamed into the window, and waits.
    /// Every child must be CreateNoWindow: from a windowed app, a console
    /// child would otherwise pop up its own terminal window.
    static int RunStreaming(string file, string args)
    {
        var psi = new ProcessStartInfo(file, args);
        psi.UseShellExecute = false;
        psi.WorkingDirectory = RootDir;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        psi.CreateNoWindow = true;
        NoColour(psi);

        var p = new Process();
        p.StartInfo = psi;
        p.OutputDataReceived += delegate(object o, DataReceivedEventArgs e) { Log(e.Data); };
        p.ErrorDataReceived  += delegate(object o, DataReceivedEventArgs e) { Log(e.Data); };
        p.Start();
        lock (childGate) CurrentChild = p;
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();
        p.WaitForExit();
        lock (childGate) { if (CurrentChild == p) CurrentChild = null; }
        return p.ExitCode;
    }

    static int RunWait(string file, string args)
    {
        var psi = new ProcessStartInfo(file, args);
        psi.UseShellExecute = false;
        psi.WorkingDirectory = RootDir;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        psi.CreateNoWindow = true;
        var p = Process.Start(psi);
        p.WaitForExit();
        return p.ExitCode;
    }

    static string RunCapture(string file, string args)
    {
        try
        {
            var psi = new ProcessStartInfo(file, args);
            psi.UseShellExecute = false;
            psi.WorkingDirectory = RootDir;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.CreateNoWindow = true;
            var p = Process.Start(psi);
            string output = p.StandardOutput.ReadToEnd();
            p.WaitForExit();
            return output;
        }
        catch { return ""; }
    }
}
