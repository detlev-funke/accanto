// The few things that .NET does not offer itself
using System;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Accanto {
  static class Native {
    [DllImport("user32.dll", SetLastError = true)] public static extern bool RegisterHotKey(IntPtr window, int id, uint mods, uint key);
    [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr window, int id);
    [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr icon);
    /// <summary>What a process isn’t using right now no longer takes up memory; it comes back when needed</summary>
    [DllImport("psapi.dll")] public static extern bool EmptyWorkingSet(IntPtr process);
    /// <summary>-1: any program may come to the front, as far as this one was allowed to itself</summary>
    [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int process);
    [DllImport("user32.dll")] static extern bool FlashWindowEx(ref Flash f);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int what, ref int value, int size);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern bool Shell_NotifyIcon(int what, NoteData data);

    [StructLayout(LayoutKind.Sequential)] struct Flash { public int size; public IntPtr window; public int flags, count, pause; }
    /// <summary>The taskbar button blinks until someone looks</summary>
    public static void Blink(Form f) { var x = new Flash { window = f.Handle, flags = 2 | 12, count = int.MaxValue }; x.size = Marshal.SizeOf(x); FlashWindowEx(ref x); }
    /// <summary>Title bar dark or light; Windows versions that do not know this ignore it.</summary>
    public static void Dark(Form f, bool on) { var v = on ? 1 : 0; try { DwmSetWindowAttribute(f.Handle, 20, ref v, 4); } catch (DllNotFoundException) { } }

    // --- Notifications ---
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] class NoteData {
      public int size = Marshal.SizeOf(typeof(NoteData)); public IntPtr window; public int id, flags, message; public IntPtr icon;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string tip = ""; public int state, mask;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string text = ""; public int wait;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string title = ""; public int kind; public Guid guid; public IntPtr large;
    }
    static string Fit(string s, int n) { s = s ?? ""; return s.Length < n ? s : s.Substring(0, n - 2) + "…"; }
    /// <summary>NotifyIcon can do this too, but always with a sound and without a picture. An empty text takes the last one away.</summary>
    public static bool Note(NotifyIcon tray, string title, string text, bool silent, Icon picture) {
      var all = BindingFlags.Instance | BindingFlags.NonPublic; var own = typeof(NotifyIcon);
      var window = (NativeWindow)own.GetField("window", all).GetValue(tray); var id = (int)own.GetField("id", all).GetValue(tray);
      return Shell_NotifyIcon(1, new NoteData { window = window.Handle, id = id, flags = 0x10, title = Fit(title, 64), text = Fit(text, 256), kind = 4 | 0x20 | (silent ? 0x10 : 0), large = picture == null ? IntPtr.Zero : picture.Handle });
    }

    // --- Number on the taskbar button ---
    [ComImport, Guid("ea1afb91-9e28-4b86-90e9-9e9f8a5eefaf"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface ITaskbarList3 {
      void HrInit(); void AddTab(IntPtr w); void DeleteTab(IntPtr w); void ActivateTab(IntPtr w); void SetActiveAlt(IntPtr w);
      void MarkFullscreenWindow(IntPtr w, bool on); void SetProgressValue(IntPtr w, ulong done, ulong total); void SetProgressState(IntPtr w, int state);
      void RegisterTab(IntPtr tab, IntPtr w); void UnregisterTab(IntPtr tab); void SetTabOrder(IntPtr tab, IntPtr before); void SetTabActive(IntPtr tab, IntPtr w, int x);
      void ThumbBarAddButtons(IntPtr w, int n, IntPtr buttons); void ThumbBarUpdateButtons(IntPtr w, int n, IntPtr buttons); void ThumbBarSetImageList(IntPtr w, IntPtr list);
      void SetOverlayIcon(IntPtr w, IntPtr icon, [MarshalAs(UnmanagedType.LPWStr)] string text);
    }
    [ComImport, Guid("56fdf344-fd6d-11d0-958a-006097c9a090")] class TaskbarList { }
    static ITaskbarList3 bar;
    public static void Overlay(IntPtr window, Icon icon, string text) {
      try { if (bar == null) { bar = (ITaskbarList3)new TaskbarList(); bar.HrInit(); } bar.SetOverlayIcon(window, icon == null ? IntPtr.Zero : icon.Handle, text); } catch (COMException) { /* no taskbar */ }
    }
  }
}
