// Accanto for Windows: a window of its own for the web version, which stays reachable next to the clock when it is closed. The page brings everything else.
// Accanto.exe [--tray] [--link ADDRESS] [--install] [--quit] [--remove [--quiet]]; for trying out: --home=http://localhost:PORT/ --data=FOLDER --debug=PORT
using System;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace Accanto {
  static class Program {
    static string NameOf(string data, string what) { using (var h = SHA256.Create()) return @"Local\Accanto-" + BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(data.ToLowerInvariant())), 0, 8) + "-" + what; }
    /// <summary>Asks a running Accanto to quit and waits until it is gone</summary>
    public static void QuitRunning(string data) {
      using (var quit = new EventWaitHandle(false, EventResetMode.AutoReset, NameOf(data, "quit"))) using (var one = new Mutex(false, NameOf(data, "one"))) {
        bool free; try { free = one.WaitOne(0); } catch (AbandonedMutexException) { free = true; }
        if (!free) { quit.Set(); try { free = one.WaitOne(10000); } catch (AbandonedMutexException) { free = true; } }
        if (free) one.ReleaseMutex(); quit.Reset();
      }
    }

    /// <summary>Invites that were clicked elsewhere wait here until the running Accanto picks them up.</summary>
    static string Post(string data) { return Path.Combine(data, "einladung.txt"); }
    static void Put(string data, string link) { if (link != "") try { Directory.CreateDirectory(data); File.WriteAllText(Post(data), link); } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { /* then it only comes to the front */ } }
    static string Take(string data) { try { if (!File.Exists(Post(data))) return ""; var link = File.ReadAllText(Post(data)); File.Delete(Post(data)); return Rules.Invite("accanto:" + link); } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { return ""; } }

    [STAThread] static int Main(string[] all) {
      // What comes after --link was written by some website: it is never read as a switch
      var args = all.TakeWhile(a => a != "--link").ToArray(); var link = Rules.Invite(all.SkipWhile(a => a != "--link").Skip(1).FirstOrDefault());
      Setup.Unpack(); Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
      Func<string, string> given = name => args.Where(a => a.StartsWith("--" + name + "=", StringComparison.Ordinal)).Select(a => a.Substring(name.Length + 3)).FirstOrDefault();
      var home = Rules.HomeFrom(given("home")); var trying = home != Rules.Home; // the other switches only count together with a local address
      var data = trying && given("data") != null ? Path.GetFullPath(given("data")) : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Accanto");
      if (trying) Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException); // to the console instead of a window
      if (args.Contains("--install")) { Setup.Install(data); return 0; } // without asking, for whoever looks after many computers
      if (args.Contains("--quit")) { QuitRunning(data); return 0; }
      if (args.Contains("--remove")) { Setup.Remove(data, args.Contains("--quiet")); return 0; }
      if (!trying && !Setup.Offer(data)) return 0;
      using (var one = new Mutex(false, NameOf(data, "one"))) using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, NameOf(data, "show"))) using (var quit = new EventWaitHandle(false, EventResetMode.AutoReset, NameOf(data, "quit"))) {
        bool first; try { first = one.WaitOne(0); } catch (AbandonedMutexException) { first = true; }
        Put(data, link); if (!first) { Native.AllowSetForegroundWindow(-1); show.Set(); return 0; } // already running: bring it to the front
        try { Go(home, data, args.Contains("--tray"), trying ? given("debug") : null, show, quit); } finally { one.ReleaseMutex(); }
      }
      return 0;
    }
    static void Run(Shell shell, Action what) { try { shell.BeginInvoke(what); } catch (InvalidOperationException) { /* just quitting */ } }
    static void Go(string home, string data, bool hidden, string debug, WaitHandle show, WaitHandle quit) {
      Directory.CreateDirectory(data);
      using (var shell = new Shell(home, data, debug)) {
        var ui = shell.Handle; // exists even if the window is never shown
        ThreadPool.RegisterWaitForSingleObject(show, (s, t) => Run(shell, () => { shell.Bring(); shell.Follow(Take(data)); }), null, -1, false);
        ThreadPool.RegisterWaitForSingleObject(quit, (s, t) => Run(shell, shell.Quit), null, -1, false);
        shell.Follow(Take(data)); shell.Begin(hidden); Application.Run();
      }
    }
  }
}
