// The window with the page in it, the symbol next to the clock and what the page may ask for (src/platform/desk.js).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Accanto {
  sealed class Shell : Form {
    /// <summary>What stays on this computer: where the window was, whether closing keeps it running, the shortcuts</summary>
    public sealed class Kept { public int[] Window { get; set; } public bool Large { get; set; } public bool Stay { get; set; } = true; public Dictionary<string, string> Keys { get; set; } = new Dictionary<string, string> { ["show"] = "", ["mic"] = "" }; public Dictionary<string, string> Words { get; set; } = new Dictionary<string, string>(); }

    const string Timers = "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-features=IntensiveWakeUpThrottling"; // closed does not mean asleep: messages should still arrive
    const string Get = "https://developer.microsoft.com/microsoft-edge/webview2/";
    readonly string home, data, debug, file; readonly WebView2 web = new WebView2(); readonly NotifyIcon tray = new NotifyIcon(); readonly JavaScriptSerializer json = new JavaScriptSerializer();
    readonly ToolStripMenuItem open = new ToolStripMenuItem(), auto = new ToolStripMenuItem(), leave = new ToolStripMenuItem(); readonly Panel sorry = new Panel { Dock = DockStyle.Fill, Visible = false };
    readonly Icon large, small; readonly Dictionary<string, bool> taken = new Dictionary<string, bool>();
    readonly Timer rest = new Timer { Interval = 10000 };
    Kept kept; bool quitting, started; string tag = "", path = "", wanted = ""; int count = -1; Icon number, dotted;

    public Shell(string home, string data, string debug) {
      this.home = home; this.data = data; this.debug = debug; file = Path.Combine(data, "fenster.json"); kept = Known();
      Icon icon; using (var s = typeof(Shell).Assembly.GetManifestResourceStream("accanto.ico")) icon = new Icon(s); large = new Icon(icon, SystemInformation.IconSize); small = new Icon(icon, SystemInformation.SmallIconSize);
      Text = "Accanto"; Icon = icon; AutoScaleMode = AutoScaleMode.Dpi; MinimumSize = new Size(360, 480); BackColor = Color.FromArgb(0xf5, 0xf2, 0xf7);
      var screens = Screen.AllScreens.Select(s => new[] { s.WorkingArea.X, s.WorkingArea.Y, s.WorkingArea.Width, s.WorkingArea.Height }).ToList();
      if (Rules.Fits(kept.Window, screens)) { StartPosition = FormStartPosition.Manual; Bounds = new Rectangle(kept.Window[0], kept.Window[1], kept.Window[2], kept.Window[3]); } else { StartPosition = FormStartPosition.CenterScreen; var room = Screen.PrimaryScreen.WorkingArea.Size; Size = new Size(Math.Min(1120, room.Width * 9 / 10), Math.Min(780, room.Height * 9 / 10)); }
      if (kept.Large) WindowState = FormWindowState.Maximized;
      web.Dock = DockStyle.Fill; web.DefaultBackgroundColor = BackColor; Controls.Add(web); Controls.Add(sorry);
      var again = new Button { AutoSize = true, Text = Accanto.Text.Say("Try again") }; again.Click += (s, e) => { sorry.Hide(); web.Show(); web.CoreWebView2.Navigate(home); };
      var row = new FlowLayoutPanel { FlowDirection = FlowDirection.TopDown, AutoSize = true, Location = new Point(40, 60) }; row.Controls.Add(new Label { AutoSize = true, MaximumSize = new Size(420, 0), Font = new Font("Segoe UI", 11), Text = Accanto.Text.Say("No connection. The first time, Accanto has to load once from the internet."), Margin = new Padding(3, 3, 3, 16) }); row.Controls.Add(again); sorry.Controls.Add(row);
      var menu = new ContextMenuStrip(); open.Font = new Font(open.Font, FontStyle.Bold); open.Click += (s, e) => Bring(); leave.Click += (s, e) => Quit(); menu.Items.AddRange(new ToolStripItem[] { open, auto, leave });
      auto.Click += (s, e) => Startup(); menu.Opening += (s, e) => { auto.Visible = Setup.Installed; auto.Checked = Setup.Autostart; }; // asked each time: the task manager can change it too
      rest.Tick += (s, e) => Rest();
      tray.Icon = small; tray.Text = "Accanto"; tray.ContextMenuStrip = menu; tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) Bring(); }; tray.BalloonTipClicked += (s, e) => { var to = path; Bring(); if (to != "") Tell("open", "path", to); };
      Words(kept.Words);
    }

    // --- Window ---
    public async void Begin(bool hidden) {
      tray.Visible = true; if (!hidden) { Show(); Activate(); }
      try {
        CoreWebView2Environment.SetLoaderDllFolderPath(Setup.Loader(data));
        var options = new CoreWebView2EnvironmentOptions(Timers + (debug == null ? "" : " --remote-debugging-port=" + int.Parse(debug) + " --use-fake-device-for-media-stream")) { IsCustomCrashReportingEnabled = true };
        var about = await CoreWebView2Environment.CreateAsync(null, Path.Combine(data, "seite"), options);
        web.CreateControl(); var needed = web.Handle; await web.EnsureCoreWebView2Async(about);
      } catch (WebView2RuntimeNotFoundException) {
        if (MessageBox.Show(Accanto.Text.Say("Accanto needs the WebView2 component from Microsoft, which is missing here. Open the download page?"), "Accanto", MessageBoxButtons.OKCancel) == DialogResult.OK) Outside(Get);
        Quit(); return;
      }
      var c = web.CoreWebView2; var s = c.Settings; s.AreDevToolsEnabled = debug != null; s.IsStatusBarEnabled = false; s.IsPasswordAutosaveEnabled = false; s.IsGeneralAutofillEnabled = false; s.AreHostObjectsAllowed = false;
      s.IsReputationCheckingRequired = false; // would send every address to Microsoft. Nothing but Accanto opens in here
      c.PermissionRequested += (o, e) => e.State = Rules.Ours(home, e.Uri) || e.Uri == Origin ? Asked(e.PermissionKind) : CoreWebView2PermissionState.Deny;
      c.NavigationStarting += (o, e) => { var to = Rules.Opens(home, e.Uri); if (to == Rules.Where.Here) return; e.Cancel = true; if (to == Rules.Where.Browser) Outside(e.Uri); };
      c.NewWindowRequested += (o, e) => { switch (Rules.Opens(home, e.Uri)) { case Rules.Where.Beside: return; case Rules.Where.Browser: Outside(e.Uri); break; case Rules.Where.Here: c.Navigate(e.Uri); break; } e.Handled = true; };
      c.NavigationCompleted += (o, e) => { if (e.IsSuccess || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled || started) return; web.Hide(); sorry.Show(); };
      c.ProcessFailed += (o, e) => { if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) c.Reload(); else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) { Application.Restart(); Quit(); } };
      c.WebMessageReceived += (o, e) => { if (Rules.Ours(home, e.Source)) Hear(e.WebMessageAsJson); };
      await c.AddScriptToExecuteOnDocumentCreatedAsync("if (self === top && location.href.startsWith(" + json.Serialize(home) + ")) globalThis.accantoDesk = { os: 'windows', version: " + json.Serialize(Setup.Version) + " };");
      c.IsDocumentPlayingAudioChanged += (o, e) => { if (c.IsDocumentPlayingAudio) Rest(); else rest.Start(); };
      Hotkeys(); c.Navigate(home); if (!Visible) rest.Start();
    }
    /// <summary>While the window is closed, memory is given back once it has been quiet for a moment; the page goes on running. Not during a call, which would stutter.</summary>
    void Rest() {
      rest.Stop(); var c = web.CoreWebView2; if (quitting || c == null) return;
      try {
        c.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal; if (Visible || c.IsDocumentPlayingAudio) return;
        c.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low; // only the change to it clears up, so it is made each time
      } catch (Exception e) when (e is NotImplementedException || e is InvalidCastException || e is System.Runtime.InteropServices.COMException) { Debug.WriteLine(e.Message); } // an older WebView2 can’t
      Native.EmptyWorkingSet(new IntPtr(-1)); // this process
    }
    void Startup() {
      try { Setup.Autostart = !Setup.Autostart; } catch (Exception e) when (e is UnauthorizedAccessException || e is System.Security.SecurityException || e is IOException) { MessageBox.Show(Accanto.Text.Say("That didn’t work: {0}", e.Message), "Accanto"); }
      Tell("settings", "settings", Settings());
    }
    string Origin { get { return new Uri(home).GetLeftPart(UriPartial.Authority) + "/"; } }
    static CoreWebView2PermissionState Asked(CoreWebView2PermissionKind kind) {
      switch (kind) {
        case CoreWebView2PermissionKind.Camera: case CoreWebView2PermissionKind.Microphone: case CoreWebView2PermissionKind.ClipboardRead: case CoreWebView2PermissionKind.Autoplay: return CoreWebView2PermissionState.Allow; // Windows has its own switches for camera and microphone
        default: return CoreWebView2PermissionState.Default; // location, folders: ask
      }
    }
    static void Outside(string address) { try { Process.Start(new ProcessStartInfo(address) { UseShellExecute = true }); } catch (System.ComponentModel.Win32Exception) { /* no program for it */ } }

    public void Bring() { if (WindowState == FormWindowState.Minimized) WindowState = kept.Large ? FormWindowState.Maximized : FormWindowState.Normal; Show(); Activate(); web.Focus(); }
    /// <summary>An invite that was clicked elsewhere. Until the page is there it waits.</summary>
    public void Follow(string to) { if (to == "") return; if (started) Tell("open", "path", to); else wanted = to; }
    public void Quit() { if (quitting) return; Remember(); quitting = true; tray.Visible = false; Close(); Application.Exit(); } // closing also puts away the browser and the symbol
    protected override void OnFormClosing(FormClosingEventArgs e) {
      if (!quitting) Remember();
      if (!quitting && kept.Stay && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); }
      base.OnFormClosing(e);
    }
    protected override void OnFormClosed(FormClosedEventArgs e) { base.OnFormClosed(e); if (quitting) return; quitting = true; tray.Visible = false; Application.Exit(); } // also when Windows shuts down or another program asks: nothing stays behind without a window
    protected override void OnActivated(EventArgs e) { base.OnActivated(e); Seen(true); if (started) Native.Note(tray, "", "", true, null); }
    protected override void OnDeactivate(EventArgs e) { base.OnDeactivate(e); Seen(false); }
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Badge(Math.Max(0, count)); if (started) Hotkeys(); }
    protected override void OnResize(EventArgs e) { base.OnResize(e); if (started && (WindowState == FormWindowState.Minimized) == shown) Seen(!shown); }
    protected override void OnVisibleChanged(EventArgs e) { base.OnVisibleChanged(e); if (started) Seen(Visible && ActiveForm == this); if (Visible) Rest(); else if (!quitting) rest.Start(); }
    bool shown;
    void Seen(bool on) { shown = Visible && WindowState != FormWindowState.Minimized; Tell(new Dictionary<string, object> { ["t"] = "visible", ["on"] = on && shown, ["shown"] = shown }); }

    // --- What stays ---
    Kept Known() { try { return json.Deserialize<Kept>(File.ReadAllText(file)) ?? new Kept(); } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is ArgumentException || e is InvalidOperationException) { return new Kept(); } }
    void Save() { try { File.WriteAllText(file + ".neu", json.Serialize(kept)); File.Copy(file + ".neu", file, true); File.Delete(file + ".neu"); } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { Debug.WriteLine(e.Message); } }
    void Remember() { if (WindowState != FormWindowState.Minimized) kept.Large = WindowState == FormWindowState.Maximized; var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds; if (b.Width > 0) kept.Window = new[] { b.X, b.Y, b.Width, b.Height }; Save(); }

    // --- Shortcuts that work everywhere ---
    static readonly string[] Names = { "show", "mic" };
    void Hotkeys() {
      for (var i = 0; i < Names.Length; i++) {
        Native.UnregisterHotKey(Handle, i + 1); uint mods, key; string keys; kept.Keys.TryGetValue(Names[i], out keys);
        taken[Names[i]] = Rules.Keys(keys, out mods, out key) && !Native.RegisterHotKey(Handle, i + 1, mods | 0x4000, key); // another program has it. 0x4000: only once while it is held down
      }
    }
    protected override void WndProc(ref Message m) {
      if (m.Msg == 0x312) { if ((int)m.WParam == 1) { if (Visible && ActiveForm == this) Hide(); else Bring(); } else Tell("press", "key", "mic"); }
      base.WndProc(ref m);
    }

    // --- Page ---
    void Tell(string type, string name, object value) { Tell(new Dictionary<string, object> { ["t"] = type, [name] = value }); }
    void Tell(object x) { if (!quitting && web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsJson(json.Serialize(x)); } // quitting: the browser may already be gone, even asking for it would fail then
    void Hear(string text) {
      var x = json.Deserialize<Dictionary<string, object>>(text); object id; if (x == null || !x.TryGetValue("id", out id)) return;
      var answer = new Dictionary<string, object> { ["t"] = "result", ["id"] = id };
      try { answer["value"] = Do(Of(x, "method"), x.ContainsKey("args") ? x["args"] as Dictionary<string, object> ?? new Dictionary<string, object>() : new Dictionary<string, object>()); answer["ok"] = true; }
      catch (Exception e) when (!(e is OutOfMemoryException)) { answer["ok"] = false; answer["error"] = e.Message; }
      if (!quitting) web.CoreWebView2.PostWebMessageAsJson(json.Serialize(answer));
    }
    static string Of(Dictionary<string, object> x, string name) { object v; return x.TryGetValue(name, out v) ? v as string ?? "" : ""; }
    static bool Yes(Dictionary<string, object> x, string name) { object v; return x.TryGetValue(name, out v) && v is bool && (bool)v; }
    object Do(string method, Dictionary<string, object> a) {
      if (!Visible) { rest.Stop(); rest.Start(); } // something was going on
      switch (method) {
        case "ready": started = true; Hotkeys(); if (wanted != "") { var to = wanted; wanted = ""; BeginInvoke(new Action(() => Follow(to))); } return new Dictionary<string, object> { ["visible"] = ActiveForm == this, ["shown"] = shown = Visible && WindowState != FormWindowState.Minimized, ["settings"] = Settings() };
        case "notify": tag = Of(a, "tag"); path = Of(a, "path"); var sent = Native.Note(tray, Of(a, "title"), Of(a, "text"), Yes(a, "silent"), large); if (Yes(a, "ring") && Visible) Native.Blink(this); return sent;
        case "clear": if (Of(a, "tag") == tag && tag != "") { tag = path = ""; Native.Note(tray, "", "", true, null); } return null;
        case "badge": object n; a.TryGetValue("n", out n); Badge(n is int ? (int)n : 0); return null;
        case "look": var dark = Yes(a, "dark"); BackColor = dark ? Color.FromArgb(0x16, 0x10, 0x18) : Color.FromArgb(0xf5, 0xf2, 0xf7); web.DefaultBackgroundColor = BackColor; Native.Dark(this, dark); return null;
        case "words": kept.Words = a.Where(x => x.Value is string).ToDictionary(x => x.Key, x => (string)x.Value); Words(kept.Words); Save(); return null;
        case "settings": Change(a); return Settings();
        default: throw new NotSupportedException(method);
      }
    }
    Dictionary<string, object> Settings() { return new Dictionary<string, object> { ["autostart"] = Setup.Autostart, ["stay"] = kept.Stay, ["keys"] = kept.Keys, ["taken"] = taken, ["installed"] = Setup.Installed }; }
    void Change(Dictionary<string, object> a) {
      if (a.ContainsKey("autostart")) Setup.Autostart = Yes(a, "autostart"); if (a.ContainsKey("stay")) kept.Stay = Yes(a, "stay");
      var name = Of(a, "name"); if (Names.Contains(name)) { uint m, k; var keys = Of(a, "keys"); if (keys != "" && !Rules.Keys(keys, out m, out k)) throw new ArgumentException("That shortcut doesn’t work"); kept.Keys[name] = keys; Hotkeys(); }
      if (Yes(a, "pause")) for (var i = 1; i <= Names.Length; i++) Native.UnregisterHotKey(Handle, i); // a new one is being typed: it should reach the page
      if (Yes(a, "resume")) Hotkeys(); Save();
    }
    void Words(Dictionary<string, string> w) { string x; open.Text = w.TryGetValue("open", out x) ? x : Accanto.Text.Say("Open"); auto.Text = w.TryGetValue("autostart", out x) ? x : Accanto.Text.Say("Start with the computer"); leave.Text = w.TryGetValue("quit", out x) ? x : Accanto.Text.Say("Quit"); }

    /// <summary>Unread messages: a number on the taskbar button, a dot on the symbol next to the clock</summary>
    void Badge(int n) {
      if (n == count && number != null) { Native.Overlay(Handle, number, n.ToString()); return; } if (n == count) return; count = n;
      var before = new[] { number, dotted }; number = dotted = null;
      if (n > 0) { number = Draw(32, g => { Disc(g, 0, 0, 31); using (var f = new Font("Segoe UI", Rules.Count(n).Length > 1 ? 17 : 21, FontStyle.Bold, GraphicsUnit.Pixel)) using (var mid = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center }) g.DrawString(Rules.Count(n), f, Brushes.White, new RectangleF(0, 1, 32, 32), mid); }); dotted = Draw(32, g => { using (var b = small.ToBitmap()) g.DrawImage(b, 0, 0, 32, 32); Disc(g, 16, 16, 15); }); }
      Native.Overlay(Handle, number, n > 0 ? n.ToString() : ""); tray.Icon = dotted ?? small; tray.Text = n > 0 ? "Accanto (" + n + ")" : "Accanto";
      foreach (var i in before) if (i != null) { Native.DestroyIcon(i.Handle); i.Dispose(); }
    }
    static void Disc(Graphics g, int x, int y, int d) { using (var b = new SolidBrush(Color.FromArgb(0xd0, 0x2a, 0x3e))) g.FillEllipse(b, x, y, d, d); }
    static Icon Draw(int n, Action<Graphics> paint) { using (var b = new Bitmap(n, n)) { using (var g = Graphics.FromImage(b)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias; paint(g); } return Icon.FromHandle(b.GetHicon()); } }
    protected override void Dispose(bool all) { if (all) { rest.Dispose(); tray.Dispose(); web.Dispose(); } base.Dispose(all); }
  }
}
