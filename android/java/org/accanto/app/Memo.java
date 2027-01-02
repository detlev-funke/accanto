package org.accanto.app;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.os.Build;
import org.json.JSONObject;

/** The little that the shell has to know even without a page: light or dark, its texts in the chosen language, whether it should be reachable in the background, whether someone tapped “Turn off” when something planned is due and which notification channels are in use. */
final class Memo {
  private static final String LOOK = "ansicht", STOPPED = "gestoppt", DUE = "faellig", BACKGROUND = "hintergrund", CHANNEL = "kanal.", COVER = "verdeckt";
  static final String[] WORDS = {"title", "text", "stop", "hide", "messages", "others", "games", "nearby", "background", "calls", "talking", "sharing", "silent"};

  private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("huelle", Context.MODE_PRIVATE); }

  static boolean stopped(Context c) { return prefs(c).getBoolean(STOPPED, false); }
  static void stopped(Context c, boolean on) { if (stopped(c) != on) prefs(c).edit().putBoolean(STOPPED, on).apply(); }

  /** What the user wants, not what is running right now */
  static boolean background(Context c) { return prefs(c).getBoolean(BACKGROUND, false); }
  static void background(Context c, boolean on) { if (background(c) != on) prefs(c).edit().putBoolean(BACKGROUND, on).apply(); }

  /** The app lock is on: no picture of the app in the overview of recent apps */
  static boolean cover(Context c) { return prefs(c).getBoolean(COVER, false); }
  static void cover(Context c, boolean on) { if (cover(c) != on) prefs(c).edit().putBoolean(COVER, on).apply(); }

  static long due(Context c) { return prefs(c).getLong(DUE, 0); }
  static void due(Context c, long at) { if (due(c) != at) prefs(c).edit().putLong(DUE, at).apply(); }

  /** Current id of a notification channel, see Notes.vibrate */
  static String channel(Context c, String base) { int n = prefs(c).getInt(CHANNEL + base, 0); return n == 0 ? base : base + n; }
  static void nextChannel(Context c, String base) { prefs(c).edit().putInt(CHANNEL + base, prefs(c).getInt(CHANNEL + base, 0) + 1).apply(); }

  static String word(Context c, String name, String german) { return prefs(c).getString("text." + name, german); }
  /** @return whether anything has changed */
  static boolean words(Context c, JSONObject all) {
    SharedPreferences p = prefs(c); SharedPreferences.Editor e = p.edit(); boolean changed = false;
    for (String name : WORDS) {
      String s = all.optString(name);
      if (s.isEmpty() || s.length() > 200 || s.equals(p.getString("text." + name, null))) continue;
      e.putString("text." + name, s); changed = true;
    }
    e.apply();
    return changed;
  }

  /** auto, light or dark. From Android 12 the system remembers the choice and shows the splash screen accordingly too; before that {@link #dress} helps. */
  static void look(Context app, String mode, Activity window) {
    if (mode.equals(prefs(app).getString(LOOK, "auto"))) return;
    prefs(app).edit().putString(LOOK, mode).apply();
    if (Build.VERSION.SDK_INT >= 31) app.getSystemService(UiModeManager.class).setApplicationNightMode(
        mode.equals("light") ? UiModeManager.MODE_NIGHT_NO : mode.equals("dark") ? UiModeManager.MODE_NIGHT_YES : UiModeManager.MODE_NIGHT_AUTO);
    else if (window != null) window.recreate();
  }
  /** Before the window first accesses its colours */
  static void dress(Activity a, Context base) {
    String mode = Build.VERSION.SDK_INT >= 31 ? "auto" : prefs(base).getString(LOOK, "auto");
    if (mode.equals("auto")) return;
    Configuration c = new Configuration();
    c.uiMode = mode.equals("dark") ? Configuration.UI_MODE_NIGHT_YES : Configuration.UI_MODE_NIGHT_NO;
    a.applyOverrideConfiguration(c);
  }
}
