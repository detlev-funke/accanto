package org.accanto.app;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

/** Keeps the process alive including WebView and Bluetooth, always if wanted, otherwise only during a call or while someone is sharing their location. Everything on the main thread. */
public final class BackgroundService extends Service {
  private static BackgroundService running;
  private static boolean wanted, talking, sharing;
  static final String STOP = "org.accanto.stop", REVIVE = "org.accanto.revive";

  static boolean isRunning() { return running != null; }
  static boolean isTalking() { return talking; }
  static boolean isSharing() { return sharing; }
  private static boolean busy() { return talking || sharing; }

  /** A call begins (the app is open then) or ends. While it is running, the microphone may stay on in the background too. */
  static void talking(Context c, boolean on) {
    if (talking == on) return;
    talking = on;
    changed(c, on);
  }
  /** The live location continues while the phone is in a pocket. Only starts while the app is visible. */
  static void sharing(Context c, boolean on) {
    if (sharing == on) return;
    sharing = on;
    changed(c, on);
  }
  private static void changed(Context c, boolean on) {
    if (running != null) { if (wanted || busy()) running.show(); else running.stop(); return; }
    if (on) try { c.startForegroundService(new Intent(c, BackgroundService.class)); } catch (IllegalStateException e) { Log.w("Accanto", "Without service"); }
  }

  static void set(Context c, boolean on) throws Bridge.Fail {
    boolean before = wanted;
    wanted = on; Memo.background(c, on);
    if (!on) { if (running != null) { if (busy()) running.show(); else running.stop(); } return; } // if it is still starting, it ends right afterwards: stopService would crash the app then
    if (running != null && before) return;
    try { c.startForegroundService(new Intent(c, BackgroundService.class)); }
    catch (IllegalStateException e) { throw new Bridge.Fail("background", "This only works while the app is open."); }
  }

  /** The phone has restarted or Accanto was updated: carry on as before without anyone having to open the app. Only right after these two does Android allow this from the background. */
  static void revive(Context c) {
    if (running != null || wanted || !Memo.background(c)) return;
    try { c.startForegroundService(new Intent(c, BackgroundService.class).setAction(REVIVE)); } catch (IllegalStateException e) { Log.w("Accanto", "Not started again"); }
  }

  /** The texts of the ongoing notification have changed. */
  static void renamed() { if (running != null) Notes.refresh(running); }

  @Override public IBinder onBind(Intent i) { return null; }

  @Override public int onStartCommand(Intent intent, int flags, int startId) {
    if (intent != null && STOP.equals(intent.getAction())) {
      wanted = false; Memo.background(this, false);
      Shell.get(this).stopped();
      if (running != null && busy()) show(); else stop();
      return START_NOT_STICKY;
    }
    if (!show()) { stopSelf(); return START_NOT_STICKY; }
    boolean revived = intent == null || REVIVE.equals(intent.getAction()); // null: Android ended the process and restarted the service
    if (running == null) Trail.note("App", "background service running" + (intent == null ? ", restarted by Android" : revived ? ", after a restart or an update" : ""));
    running = this;
    if (revived && !wanted) { wanted = true; Shell.get(this).open(null); }
    if (!wanted && !busy()) { stop(); return START_NOT_STICKY; }
    return wanted ? START_STICKY : START_NOT_STICKY;
  }
  /** Ongoing notification with the service types needed right now */
  private boolean show() {
    int microphone = talking && Build.VERSION.SDK_INT >= 30 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0;
    // Up to Android 11 the Bluetooth scan in the background also needs the service type location
    int location = sharing ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
    int device = wanted || !busy() || (talking && microphone == 0) ? ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE | (Build.VERSION.SDK_INT < 31 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0) : 0;
    return show(device | microphone | location) || ((microphone | location) != 0 && show(ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE));
  }
  private boolean show(int type) {
    try { startForeground(Notes.SERVICE, Notes.background(this), type); return true; }
    catch (RuntimeException e) { Log.w("Accanto", "Service not allowed: " + e.getClass().getSimpleName()); return false; }
  }
  private void stop() { running = null; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
  @Override public void onDestroy() { if (running == this) running = null; super.onDestroy(); }
}
