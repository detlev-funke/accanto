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
 * Wecker für geplante Nachrichten und die Erinnerung ans Tagebuch. Die Hülle kennt nur den nächsten Zeitpunkt; was dann geschieht, weiß allein die Seite.
 * Sie wird dafür notfalls gestartet, auch ohne Hintergrundbetrieb. Nach einem Neustart des Handys sind Wecker weg, dann wird er hier neu gestellt.
 */
public final class Due extends BroadcastReceiver {
  private static final String RING = "org.accanto.app.FAELLIG";
  private static final long HOLD = 30_000, STAY = 9_000; // so lange bleibt das Handy wach; so lange gilt der Prozess Android noch als beschäftigt

  /** @param at Millisekunden, 0: nichts geplant */
  static void set(Context c, long at) { Memo.due(c, at); arm(c); }
  /** Genau gehen Wecker ab Android 12 nur mit Erlaubnis. Ohne sie verspätet Android sie, meist um wenige Minuten. */
  static boolean exact(Context c) { return Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms(); }
  static Intent permission(Context c) { return Build.VERSION.SDK_INT < 31 ? null : new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.fromParts("package", c.getPackageName(), null)); }

  private static void arm(Context c) {
    AlarmManager alarms = c.getSystemService(AlarmManager.class);
    PendingIntent ring = PendingIntent.getBroadcast(c, 0, new Intent(c, Due.class).setAction(RING), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    long at = Memo.due(c);
    if (at <= 0) { alarms.cancel(ring); return; }
    if (exact(c)) try { alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring); return; } catch (SecurityException e) { Trail.note("Wecker", "genau ist nicht mehr erlaubt"); }
    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring);
  }

  @Override public void onReceive(Context c, Intent i) {
    if (!RING.equals(i.getAction())) { arm(c); return; } // Handy neu gestartet oder Erlaubnis geändert
    Context app = c.getApplicationContext();
    PowerManager.WakeLock wake = app.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "accanto:faellig");
    wake.acquire(HOLD);
    Memo.due(app, 0); // den nächsten nennt die Seite
    PendingResult busy = goAsync();
    Shell.get(app).due();
    new Handler(Looper.getMainLooper()).postDelayed(busy::finish, STAY);
  }
}
