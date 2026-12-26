package org.accanto.app;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

/** Hält den Prozess samt WebView und Funk am Leben. Alles auf dem Haupt-Thread. */
public final class BackgroundService extends Service {
  private static BackgroundService running;
  private static boolean wanted;
  static final String STOP = "org.accanto.stop";

  static boolean isRunning() { return running != null; }

  static void set(Context c, boolean on) throws Bridge.Fail {
    wanted = on;
    if (!on) { if (running != null) running.stop(); return; } // startet er gerade noch, endet er gleich danach: stopService ließe die App dann abstürzen
    if (running != null) return;
    try { c.startForegroundService(new Intent(c, BackgroundService.class)); }
    catch (IllegalStateException e) { throw new Bridge.Fail("background", "Das geht nur, solange die App offen ist."); }
  }

  /** Die Texte der Daueranzeige haben sich geändert. */
  static void renamed() { if (running != null) Notes.refresh(running); }

  @Override public IBinder onBind(Intent i) { return null; }

  @Override public int onStartCommand(Intent intent, int flags, int startId) {
    if (intent != null && STOP.equals(intent.getAction())) {
      wanted = false;
      Shell.get(this).stopped();
      stop();
      return START_NOT_STICKY;
    }
    try {
      // Bis Android 11 braucht die Bluetooth-Suche im Hintergrund zusätzlich den Diensttyp Standort
      int type = ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE | (Build.VERSION.SDK_INT < 31 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0);
      startForeground(Notes.SERVICE, Notes.background(this), type);
    } catch (RuntimeException e) {
      Log.w("Accanto", "Hintergrundbetrieb nicht erlaubt: " + e.getClass().getSimpleName());
      stopSelf();
      return START_NOT_STICKY;
    }
    if (running == null) Trail.note("App", "Hintergrunddienst läuft" + (intent == null ? ", von Android neu gestartet" : ""));
    running = this;
    if (intent == null) { wanted = true; Shell.get(this).open(null); } // Android hat den Prozess beendet und den Dienst neu gestartet
    if (!wanted) { stop(); return START_NOT_STICKY; }
    return START_STICKY;
  }
  private void stop() { running = null; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
  @Override public void onDestroy() { if (running == this) running = null; super.onDestroy(); }
}
