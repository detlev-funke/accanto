package org.accanto.app;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

/** Hält den Prozess samt WebView und Funk am Leben, auf Wunsch immer, sonst nur während eines Anrufs oder solange jemand seinen Standort teilt. Alles auf dem Haupt-Thread. */
public final class BackgroundService extends Service {
  private static BackgroundService running;
  private static boolean wanted, talking, sharing;
  static final String STOP = "org.accanto.stop";

  static boolean isRunning() { return running != null; }
  static boolean isTalking() { return talking; }
  static boolean isSharing() { return sharing; }
  private static boolean busy() { return talking || sharing; }

  /** Ein Anruf beginnt (die App ist dann offen) oder endet. Solange er läuft, darf das Mikrofon auch im Hintergrund an sein. */
  static void talking(Context c, boolean on) {
    if (talking == on) return;
    talking = on;
    changed(c, on);
  }
  /** Der Live-Standort läuft weiter, während das Handy in der Tasche steckt. Beginnt nur bei sichtbarer App. */
  static void sharing(Context c, boolean on) {
    if (sharing == on) return;
    sharing = on;
    changed(c, on);
  }
  private static void changed(Context c, boolean on) {
    if (running != null) { if (wanted || busy()) running.show(); else running.stop(); return; }
    if (on) try { c.startForegroundService(new Intent(c, BackgroundService.class)); } catch (IllegalStateException e) { Log.w("Accanto", "Ohne Dienst"); }
  }

  static void set(Context c, boolean on) throws Bridge.Fail {
    boolean before = wanted;
    wanted = on;
    if (!on) { if (running != null) { if (busy()) running.show(); else running.stop(); } return; } // startet er gerade noch, endet er gleich danach: stopService ließe die App dann abstürzen
    if (running != null && before) return;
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
      if (running != null && busy()) show(); else stop();
      return START_NOT_STICKY;
    }
    if (!show()) { stopSelf(); return START_NOT_STICKY; }
    if (running == null) Trail.note("App", "Hintergrunddienst läuft" + (intent == null ? ", von Android neu gestartet" : ""));
    running = this;
    if (intent == null && !wanted) { wanted = true; Shell.get(this).open(null); } // Android hat den Prozess beendet und den Dienst neu gestartet
    if (!wanted && !busy()) { stop(); return START_NOT_STICKY; }
    return wanted ? START_STICKY : START_NOT_STICKY;
  }
  /** Daueranzeige mit den Diensttypen, die gerade gebraucht werden */
  private boolean show() {
    int microphone = talking && Build.VERSION.SDK_INT >= 30 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0;
    // Bis Android 11 braucht die Bluetooth-Suche im Hintergrund zusätzlich den Diensttyp Standort
    int location = sharing ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
    int device = wanted || !busy() || (talking && microphone == 0) ? ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE | (Build.VERSION.SDK_INT < 31 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0) : 0;
    return show(device | microphone | location) || ((microphone | location) != 0 && show(ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE));
  }
  private boolean show(int type) {
    try { startForeground(Notes.SERVICE, Notes.background(this), type); return true; }
    catch (RuntimeException e) { Log.w("Accanto", "Dienst nicht erlaubt: " + e.getClass().getSimpleName()); return false; }
  }
  private void stop() { running = null; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
  @Override public void onDestroy() { if (running == this) running = null; super.onDestroy(); }
}
