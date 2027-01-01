// What the shell decides without a window: which addresses belong to Accanto, how shortcuts are written. Without Windows, so it can be tested anywhere.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace Accanto {
  public static class Rules {
    public const string Home = "https://detlev-funke.github.io/accanto/";
    public enum Where { Here, Beside, Browser, Nowhere }

    /// <summary>For trying out: another address, but only on this computer</summary>
    public static string HomeFrom(string wanted) {
      Uri u; if (wanted == null || !Uri.TryCreate(wanted, UriKind.Absolute, out u)) return Home;
      return u.Scheme == "http" && u.Host == "localhost" && u.AbsolutePath == "/" && u.UserInfo == "" ? "http://localhost:" + u.Port + "/" : Home;
    }
    /// <summary>The app itself, not just the same server: others may live next to it.</summary>
    public static bool Ours(string home, string address) {
      Uri a, b; if (address == null || !Uri.TryCreate(address, UriKind.Absolute, out a)) return false; b = new Uri(home);
      return a.Scheme == b.Scheme && a.Host == b.Host && a.Port == b.Port && a.UserInfo == "" && (a.AbsolutePath == b.AbsolutePath || a.AbsolutePath == b.AbsolutePath + "index.html");
    }
    /// <summary>A link or a new window: Beside is a file that the page itself shows (a PDF from a message).</summary>
    public static Where Opens(string home, string address) {
      if (Ours(home, address)) return Where.Here;
      if (address == "about:blank" || (address != null && address.StartsWith("blob:" + new Uri(home).GetLeftPart(UriPartial.Authority) + "/", StringComparison.Ordinal))) return Where.Beside;
      Uri u; return address != null && Uri.TryCreate(address, UriKind.Absolute, out u) && new[] { "https", "http", "mailto", "tel", "geo" }.Contains(u.Scheme) ? Where.Browser : Where.Nowhere;
    }

    /// <summary>accanto:add/CODE?n=NAME, as the browser hands it over → path for the page, otherwise empty. Any website can send one, so nothing but an invite gets through; the page then asks before accepting it.</summary>
    public static string Invite(string link) {
      var m = Regex.Match(link ?? "", @"\Aaccanto:/{0,3}(add/[A-Za-z0-9_-]{66,1000}(\?[A-Za-z0-9_=&%.~!'()*-]{0,1000})?)\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant); return m.Success ? m.Groups[1].Value : "";
    }

    static readonly string[] Mods = { "Alt", "Ctrl", "Shift", "Win" }; // in the order of their bits in RegisterHotKey
    /// <summary>“Ctrl+Alt+A” → bits and key code. At least two keys besides Shift, otherwise ordinary typing would stop working everywhere.</summary>
    public static bool Keys(string text, out uint mods, out uint key) {
      mods = 0; key = 0; if (string.IsNullOrEmpty(text)) return false;
      var parts = text.Split('+');
      foreach (var p in parts.Take(parts.Length - 1)) { var i = Array.IndexOf(Mods, p); if (i < 0) return false; mods |= 1u << i; }
      var last = parts[parts.Length - 1]; int f;
      if (last.Length == 1 && ((last[0] >= 'A' && last[0] <= 'Z') || (last[0] >= '0' && last[0] <= '9'))) key = last[0];
      else if (last.Length > 1 && last[0] == 'F' && int.TryParse(last.Substring(1), out f) && f >= 1 && f <= 24 && last == "F" + f) key = (uint)(0x70 + f - 1);
      else if (last == "Space") key = 0x20; else return false;
      return (mods & (1 | 2 | 8)) != 0; // Shift alone is not enough
    }

    /// <summary>A window from last time is only used if a good part of it is on a screen that still exists. All as x, y, width, height.</summary>
    public static bool Fits(int[] window, IEnumerable<int[]> screens) {
      if (window == null || window.Length != 4 || window[2] < 320 || window[3] < 400) return false;
      return screens.Any(s => Math.Min(window[0] + window[2], s[0] + s[2]) - Math.Max(window[0], s[0]) >= 200 && window[1] >= s[1] - 10 && window[1] <= s[1] + s[3] - 80);
    }
    /// <summary>For the badge</summary>
    public static string Count(int n) { return n < 1 ? "" : n > 99 ? "99" : n.ToString(); }
  }
}
