package org.accanto.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;

/**
 * Alarm for planned messages and the diary reminder. The shell only knows the next point in time; what happens then is known to the page alone.
 * It is started for this if need be, even without background operation. After a phone restart alarms are gone, so it is set again here; the background service starts again from here too, likewise after an update.
 */
public final class Due extends BroadcastReceiver {
  private static final String RING = "org.accanto.app.FAELLIG";
  private static final long HOLD = 30_000, STAY = 9_000; // how long the phone stays awake; how long Android still considers the process busy

  /** @param at milliseconds, 0: nothing planned */
  static void set(Context c, long at) { Memo.due(c, at); arm(c); }
  /** From Android 12 alarms are only exact with permission. Without it Android delays them, usually by a few minutes. */
  static boolean exact(Context c) { return Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms(); }
  static Intent permission(Context c) { return Build.VERSION.SDK_INT < 31 ? null : new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.fromParts("package", c.getPackageName(), null)); }

  private static void arm(Context c) {
    AlarmManager alarms = c.getSystemService(AlarmManager.class);
    PendingIntent ring = PendingIntent.getBroadcast(c, 0, new Intent(c, Due.class).setAction(RING), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    long at = Memo.due(c);
    if (at <= 0) { alarms.cancel(ring); return; }
    if (exact(c)) try { alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring); return; } catch (SecurityException e) { Trail.note("Alarm", "exact is no longer allowed"); }
    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring);
  }

  @Override public void onReceive(Context c, Intent i) {
    String what = i.getAction();
    if (!RING.equals(what)) { // phone restarted, Accanto updated or permission changed
      arm(c);
      if (Intent.ACTION_BOOT_COMPLETED.equals(what) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(what)) BackgroundService.revive(c.getApplicationContext());
      return;
    }
    Context app = c.getApplicationContext();
    PowerManager.WakeLock wake = app.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "accanto:faellig");
    wake.acquire(HOLD);
    Memo.due(app, 0); // the page names the next one
    PendingResult busy = goAsync();
    Shell.get(app).due();
    new Handler(Looper.getMainLooper()).postDelayed(busy::finish, STAY);
  }
}
