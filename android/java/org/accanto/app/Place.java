package org.accanto.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.display.DisplayManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.Display;
import java.util.List;
import org.accanto.link.Track;

/** Standort und Blickrichtung, nur solange die Seite sie will. Ist die App nicht zu sehen, geht es nur mit Takt und Dienst weiter (Live-Standort). Ohne Play-Dienste. Alles auf dem Haupt-Thread. */
@SuppressLint("MissingPermission") // geprüft in permitted(); entzogene Rechte fängt resume() ab
final class Place implements LocationListener, SensorEventListener {
  static final String[] RIGHTS = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};
  static final String[] ROUGH = {Manifest.permission.ACCESS_COARSE_LOCATION};
  private static final long MAX_AGE = 10_000, ROUGH_AGE = 1_800_000, SETTLE = 20_000;

  interface Events { void place(double lat, double lon, double acc, long at); void heading(double deg); }

  private final Context context;
  private final Events events;
  private final LocationManager places;
  private final SensorManager sensors;
  private Track track = new Track();
  private boolean wanted, visible, running, rough, fine; // fine: Der Kompass ist zu sehen, er braucht jeden Schritt
  private final Handler main = new Handler(Looper.getMainLooper());
  private final Runnable settled = () -> request(gap());
  private int pace; // Sekunden, 0 = nur bei sichtbarer App
  private float declination; // Missweisung am Ort: magnetisch → geografisch Nord

  Place(Context context, Events events) {
    this.context = context; this.events = events;
    places = context.getSystemService(LocationManager.class); sensors = context.getSystemService(SensorManager.class);
  }

  /** Auch der ungefähre Standort genügt; die Genauigkeit steht in jeder Meldung. */
  boolean permitted() { for (String r : RIGHTS) if (context.checkSelfPermission(r) == PackageManager.PERMISSION_GRANTED) return true; return false; }
  boolean on() { return places != null && places.isLocationEnabled(); }

  /** Fehlt das Recht oder ist der Standort aus, geht es los, sobald die App danach wieder zu sehen ist. Bei rough reicht das Funknetz, ohne GPS und Kompass. */
  void start(boolean rough, int pace, boolean fine) { wanted = true; this.rough = rough; this.fine = fine; this.pace = rough ? 0 : Math.max(0, Math.min(pace, 3600)); again(); }
  void again() { pause(); resume(); share(); }
  void stop() { wanted = false; pause(); share(); }
  void visible(boolean on) { visible = on; pause(); resume(); if (on) share(); }
  /** Den Dienst mit Standort erlaubt Android nur anzufangen, solange die App zu sehen ist. */
  private void share() { boolean on = wanted && pace > 0 && permitted(); if (!on || visible) BackgroundService.sharing(context, on); }

  private void resume() {
    if (!wanted || (!visible && (pace == 0 || !BackgroundService.isSharing())) || running || places == null || !permitted()) return;
    running = true; track = new Track();
    request(visible ? 2_000 : gap()); // am Anfang schnell genau werden
    if (!running) return;
    if (visible && gap() > 2_000) main.postDelayed(settled, SETTLE);
    Sensor s = sensors == null || rough || !visible ? null : sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
    if (s != null) sensors.registerListener(this, s, SensorManager.SENSOR_DELAY_UI);
  }
  /** Abstand der Ortungen: der eingestellte Takt; auf der offenen Karte höchstens 15 Sekunden, damit der eigene Punkt mitkommt. */
  private long gap() { return rough || (visible && fine) ? 2_000 : Math.max(2_000, (visible ? Math.min(pace, 15) : pace) * 1_000L); }
  /** Derselbe Empfänger noch einmal: Android ersetzt den alten Auftrag. */
  private void request(long gap) {
    if (!running) return;
    try {
      List<String> all = places.getAllProviders();
      boolean net = rough && (all.contains("fused") || all.contains(LocationManager.NETWORK_PROVIDER));
      for (String p : net ? new String[]{"fused", LocationManager.NETWORK_PROVIDER} : new String[]{LocationManager.GPS_PROVIDER, "fused"}) {
        if (!all.contains(p)) continue;
        if (p.equals(LocationManager.GPS_PROVIDER) && context.checkSelfPermission(RIGHTS[0]) != PackageManager.PERMISSION_GRANTED) continue;
        Location known = rough ? places.getLastKnownLocation(p) : null;
        if (known != null) { onLocationChanged(known); if (!running) return; }
        places.requestLocationUpdates(p, gap, 0, this, Looper.getMainLooper());
      }
    } catch (SecurityException | IllegalArgumentException e) { Log.w("Accanto", "Standort abgelehnt: " + e.getClass().getSimpleName()); }
  }
  private void pause() {
    if (!running) return;
    running = false; main.removeCallbacks(settled);
    places.removeUpdates(this);
    if (sensors != null) sensors.unregisterListener(this);
  }

  @Override public void onLocationChanged(Location l) {
    long now = SystemClock.elapsedRealtime();
    if (!running || !l.hasAccuracy() || now - l.getElapsedRealtimeNanos() / 1_000_000 > (rough ? ROUGH_AGE : MAX_AGE)) return; // Altes aus dem Speicher
    if (!track.fix(l.getLatitude(), l.getLongitude(), Math.max(1, l.getAccuracy()), now)) return;
    declination = new GeomagneticField((float) l.getLatitude(), (float) l.getLongitude(), (float) l.getAltitude(), System.currentTimeMillis()).getDeclination();
    events.place(l.getLatitude(), l.getLongitude(), l.getAccuracy(), l.getTime());
  }
  // Bis Android 10 ruft das System diese drei auf und stürzt ab, wenn sie fehlen
  @Override public void onProviderEnabled(String p) { }
  @Override public void onProviderDisabled(String p) { }
  @Override @SuppressWarnings("deprecation") public void onStatusChanged(String p, int status, Bundle extras) { }

  @Override public void onSensorChanged(SensorEvent e) {
    if (!running) return;
    float[] r = new float[9];
    SensorManager.getRotationMatrixFromVector(r, e.values);
    Display d = context.getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
    double deg = track.turn(Track.heading(r, d == null ? 0 : d.getRotation()) + declination, SystemClock.elapsedRealtime());
    if (deg >= 0) events.heading(deg);
  }
  @Override public void onAccuracyChanged(Sensor s, int accuracy) { }
}
