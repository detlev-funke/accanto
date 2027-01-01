using System;
using Accanto;

static class Check {
  static int bad, count;
  static void Is(bool ok, string what) { count++; if (!ok) { bad++; Console.WriteLine("not ok: " + what); } }
  static int Main() {
    var home = Rules.Home; uint m, k;
    Is(Rules.HomeFrom(null) == home && Rules.HomeFrom("https://evil.example/") == home && Rules.HomeFrom("http://localhost.evil.example/") == home && Rules.HomeFrom("http://a@localhost:1/") == home, "only this computer");
    Is(Rules.HomeFrom("http://localhost:8880/") == "http://localhost:8880/", "local server");
    foreach (var a in new[] { home, home + "#/chat/1", home + "?x=1#/", home + "index.html" }) Is(Rules.Ours(home, a) && Rules.Opens(home, a) == Rules.Where.Here, a);
    foreach (var a in new[] { "https://detlev-funke.github.io/", "https://detlev-funke.github.io/other/", "https://detlev-funke.github.io/accanto/../other/", "https://detlev-funke.github.io.evil.example/accanto/", "http://detlev-funke.github.io/accanto/", "https://x@detlev-funke.github.io/accanto/", home + "poster/", null, "" }) Is(!Rules.Ours(home, a), "not ours: " + a);
    Is(Rules.Opens(home, "https://example.org/") == Rules.Where.Browser && Rules.Opens(home, "mailto:a@example.org") == Rules.Where.Browser, "browser");
    foreach (var a in new[] { "file:///C:/Windows/notepad.exe", "javascript:alert(1)", "ms-settings:", "data:text/html,x", "blob:https://example.org/1", "\\\\server\\share", null }) Is(Rules.Opens(home, a) == Rules.Where.Nowhere, "nowhere: " + a);
    Is(Rules.Opens(home, "blob:https://detlev-funke.github.io/1-2") == Rules.Where.Beside && Rules.Opens(home, "about:blank") == Rules.Where.Beside, "file from a message");
    var code = new string('A', 70) + "_-z"; Is(Rules.Invite("accanto:add/" + code + "?n=O'Neil%20(neu)&t=Team") == "add/" + code + "?n=O'Neil%20(neu)&t=Team" && Rules.Invite("accanto://add/" + code) == "add/" + code, "invite");
    foreach (var a in new[] { null, "", "accanto:", "accanto:settings/keys", "accanto:add/short", "accanto:add/" + code + "\" --remove", "accanto:add/" + code + "?n=a b", "accanto:add/" + code + "#/x", "accanto:add/" + code + "\n", "https://example.org/add/" + code }) Is(Rules.Invite(a) == "", "no invite: " + a);
    Is(Rules.Keys("Ctrl+Alt+A", out m, out k) && m == 3 && k == 65, "Ctrl+Alt+A"); Is(Rules.Keys("Win+Shift+F12", out m, out k) && m == 12 && k == 0x7b, "Win+Shift+F12"); Is(Rules.Keys("Ctrl+Space", out m, out k) && k == 32, "Space");
    foreach (var t in new[] { "A", "Shift+A", "", null, "Ctrl", "Ctrl+", "Ctrl+a", "Ctrl+F25", "Ctrl+F01", "Strg+A", "Ctrl+Ö", "Ctrl+Alt" }) Is(!Rules.Keys(t, out m, out k), "no shortcut: " + t);
    var one = new[] { new[] { 0, 0, 1920, 1040 } };
    Is(Rules.Fits(new[] { 100, 100, 1000, 700 }, one) && Rules.Fits(new[] { 1700, 100, 1000, 700 }, one), "on the screen");
    foreach (var w in new[] { null, new[] { 1, 2 }, new[] { 2000, 100, 1000, 700 }, new[] { 100, -300, 1000, 700 }, new[] { 100, 1030, 1000, 700 }, new[] { 0, 0, 100, 100 }, new[] { -900, 0, 1000, 700 } }) Is(!Rules.Fits(w, one), "gone");
    Is(Rules.Fits(new[] { -900, 0, 1000, 700 }, new[] { one[0], new[] { -1920, 0, 1920, 1080 } }), "second screen");
    Is(Rules.Count(0) == "" && Rules.Count(7) == "7" && Rules.Count(1234) == "99", "count");
    Console.WriteLine(bad == 0 ? "ok: " + count + " checks" : bad + " of " + count + " failed"); return bad == 0 ? 0 : 1;
  }
}
