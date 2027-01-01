package org.accanto.app;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import java.util.Locale;
import org.json.JSONObject;

/** What Android puts in the way of messages arriving while the app is closed. */
final class Reach {
  /** maker: some stop apps on top of what Android does. battery: free (exempt from saving), saving (the default, Android may slow it down) or limited (not allowed to run in the background at all) */
  static JSONObject state(Context c) {
    PowerManager p = c.getSystemService(PowerManager.class);
    String battery = c.getSystemService(ActivityManager.class).isBackgroundRestricted() ? "limited" : p.isIgnoringBatteryOptimizations(c.getPackageName()) ? "free" : "saving";
    return Bridge.json("notes", Notes.allowed(c), "battery", battery, "saver", p.isPowerSaveMode(), "vibration", Notes.vibration(c), "maker", Build.MANUFACTURER.toLowerCase(Locale.ROOT));
  }
  /** Android asks in a dialog of its own. */
  static Intent free(Context c) { return new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.fromParts("package", c.getPackageName(), null)); }
  static Intent notes(Context c) { return new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName()); }
}
