package org.accanto.app;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.os.Build;
import org.json.JSONObject;

/** Das wenige, was die Hülle auch ohne Seite wissen muss: hell oder dunkel, ihre Texte in der gewählten Sprache und ob jemand auf „Stopp“ getippt hat und wann etwas Geplantes dran ist. */
final class Memo {
  private static final String LOOK = "ansicht", STOPPED = "gestoppt", DUE = "faellig";
  static final String[] WORDS = {"title", "text", "stop", "hide", "messages", "background", "calls", "talking", "sharing", "silent"};

  private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("huelle", Context.MODE_PRIVATE); }

  static boolean stopped(Context c) { return prefs(c).getBoolean(STOPPED, false); }
  static void stopped(Context c, boolean on) { if (stopped(c) != on) prefs(c).edit().putBoolean(STOPPED, on).apply(); }

  static long due(Context c) { return prefs(c).getLong(DUE, 0); }
  static void due(Context c, long at) { if (due(c) != at) prefs(c).edit().putLong(DUE, at).apply(); }

  static String word(Context c, String name, String german) { return prefs(c).getString("text." + name, german); }
  /** @return ob sich etwas geändert hat */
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

  /** auto, light oder dark. Ab Android 12 merkt sich das System die Wahl und zeigt auch den Startbildschirm danach; davor hilft {@link #dress}. */
  static void look(Context app, String mode, Activity window) {
    if (mode.equals(prefs(app).getString(LOOK, "auto"))) return;
    prefs(app).edit().putString(LOOK, mode).apply();
    if (Build.VERSION.SDK_INT >= 31) app.getSystemService(UiModeManager.class).setApplicationNightMode(
        mode.equals("light") ? UiModeManager.MODE_NIGHT_NO : mode.equals("dark") ? UiModeManager.MODE_NIGHT_YES : UiModeManager.MODE_NIGHT_AUTO);
    else if (window != null) window.recreate();
  }
  /** Vor dem ersten Zugriff des Fensters auf seine Farben */
  static void dress(Activity a, Context base) {
    String mode = Build.VERSION.SDK_INT >= 31 ? "auto" : prefs(base).getString(LOOK, "auto");
    if (mode.equals("auto")) return;
    Configuration c = new Configuration();
    c.uiMode = mode.equals("dark") ? Configuration.UI_MODE_NIGHT_YES : Configuration.UI_MODE_NIGHT_NO;
    a.applyOverrideConfiguration(c);
  }
}
