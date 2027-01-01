// Setting up without an installer: Accanto.exe copies itself to where programs of one person belong, no administrator needed. “Remove” in the Windows settings undoes it.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Accanto {
  static class Setup {
    const string Uninstall = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Accanto", Run = @"Software\Microsoft\Windows\CurrentVersion\Run", Links = @"Software\Classes\accanto";
    const string Approved = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"; // where the task manager and the Windows settings switch a program off: then the first byte is odd
    static string Local { get { return Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData); } }
    static string Folder { get { return Path.Combine(Local, "Programs", "Accanto"); } }
    static string Target { get { return Path.Combine(Folder, "Accanto.exe"); } }
    static string Shortcut { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Accanto.lnk"); } }
    public static string Self { get { return Assembly.GetExecutingAssembly().Location; } }
    public static string Version { get { return FileVersionInfo.GetVersionInfo(Self).ProductVersion; } }
    public static bool Installed { get { return string.Equals(Self, Target, StringComparison.OrdinalIgnoreCase); } }

    /// <summary>→ true: carry on in this process; false: the installed one has taken over or nothing should start</summary>
    public static bool Offer(string data) {
      if (Installed) return true;
      var there = File.Exists(Target) ? FileVersionInfo.GetVersionInfo(Target).ProductVersion : null;
      if (there == Version) { Start(Target, ""); return false; }
      var answer = MessageBox.Show(there != null ? Text.Say("Accanto {0} is installed. Replace it with {1}?", there, Version) : Text.Say("Set up Accanto on this computer?\n\nIt then appears in the start menu. “No” just starts it from here."), "Accanto", MessageBoxButtons.YesNoCancel, MessageBoxIcon.None);
      if (answer == DialogResult.Cancel) return false; if (answer == DialogResult.No) return true;
      try { Install(data); } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is COMException) { MessageBox.Show(Text.Say("That didn’t work: {0}", e.Message), "Accanto"); return false; }
      Start(Target, ""); return false;
    }
    public static void Install(string data) {
      Program.QuitRunning(data); Directory.CreateDirectory(Folder);
      for (var i = 0; ; i++) try { File.Copy(Self, Target, true); break; } catch (IOException) when (i < 20) { Thread.Sleep(250); } // the old one is just closing
      dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")); var link = shell.CreateShortcut(Shortcut); link.TargetPath = Target; link.WorkingDirectory = Folder; link.Description = "Accanto"; link.Save();
      using (var k = Registry.CurrentUser.CreateSubKey(Uninstall)) {
        k.SetValue("DisplayName", "Accanto"); k.SetValue("DisplayVersion", Version); k.SetValue("Publisher", "Accanto"); k.SetValue("DisplayIcon", Target); k.SetValue("InstallLocation", Folder); k.SetValue("URLInfoAbout", "https://github.com/detlev-funke/accanto");
        k.SetValue("UninstallString", "\"" + Target + "\" --remove"); k.SetValue("QuietUninstallString", "\"" + Target + "\" --remove --quiet"); k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1); k.SetValue("EstimatedSize", (int)(new FileInfo(Target).Length / 1024));
      }
      Listen();
    }
    /// <summary>accanto: addresses open here, so that an invite gets from the browser into the app.</summary>
    static void Listen() {
      using (var k = Registry.CurrentUser.CreateSubKey(Links)) {
        k.SetValue("", "URL:Accanto"); k.SetValue("URL Protocol", "");
        using (var i = k.CreateSubKey("DefaultIcon")) i.SetValue("", "\"" + Target + "\",0"); using (var c = k.CreateSubKey(@"shell\open\command")) c.SetValue("", "\"" + Target + "\" --link \"%1\"");
      }
    }
    public static void Remove(string data, bool quiet) {
      if (!quiet && MessageBox.Show(Text.Say("Remove Accanto from this computer?"), "Accanto", MessageBoxButtons.OKCancel) != DialogResult.OK) return;
      var all = !quiet && MessageBox.Show(Text.Say("Also delete your key, contacts and messages on this computer?\n\nWithout a backup or another device they can’t be recovered."), "Accanto", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
      Program.QuitRunning(data); Autostart = false; File.Delete(Shortcut); Registry.CurrentUser.DeleteSubKeyTree(Uninstall, false); Registry.CurrentUser.DeleteSubKeyTree(Links, false);
      if (all) for (var i = 0; Directory.Exists(data); i++) try { Directory.Delete(data, true); } catch (Exception e) when ((e is IOException || e is UnauthorizedAccessException) && i < 20) { Thread.Sleep(250); }
      // A running program cannot delete itself: a moment later the command line does it
      if (Installed) Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & del /q \"" + Target + "\" & rmdir \"" + Folder + "\"") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Local });
    }
    static void Start(string file, string args) { Process.Start(new ProcessStartInfo(file, args) { UseShellExecute = false }); }

    public static bool Autostart {
      get { using (var k = Registry.CurrentUser.OpenSubKey(Run)) using (var a = Registry.CurrentUser.OpenSubKey(Approved)) { var off = a == null ? null : a.GetValue("Accanto") as byte[]; return k != null && k.GetValue("Accanto") != null && (off == null || off.Length == 0 || off[0] % 2 == 0); } }
      set { using (var k = Registry.CurrentUser.CreateSubKey(Run)) if (value) k.SetValue("Accanto", "\"" + Self + "\" --tray"); else k.DeleteValue("Accanto", false); using (var a = Registry.CurrentUser.OpenSubKey(Approved, true)) if (a != null) a.DeleteValue("Accanto", false); }
    }

    /// <summary>The libraries of WebView2 are inside this one file. .NET loads its own from there, the native one has to lie somewhere.</summary>
    public static void Unpack() {
      var known = new Dictionary<string, Assembly>(); // loaded twice, the same type would be two different ones
      AppDomain.CurrentDomain.AssemblyResolve += (s, e) => { var name = new AssemblyName(e.Name).Name + ".dll"; Assembly a; lock (known) { if (!known.TryGetValue(name, out a)) { var bytes = Inside(name); known[name] = a = bytes == null ? null : Assembly.Load(bytes); } } return a; };
    }
    public static string Loader(string data) {
      var kind = RuntimeInformation.ProcessArchitecture.ToString().ToLowerInvariant(); var folder = Path.Combine(data, "lader-" + kind); var file = Path.Combine(folder, "WebView2Loader.dll"); var bytes = Inside(kind + ".WebView2Loader.dll");
      Directory.CreateDirectory(folder); if (!File.Exists(file) || !File.ReadAllBytes(file).SequenceEqual(bytes)) File.WriteAllBytes(file, bytes);
      return folder;
    }
    static byte[] Inside(string name) {
      using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name)) { if (s == null) return null; using (var m = new MemoryStream()) { s.CopyTo(m); return m.ToArray(); } }
    }
  }
}
