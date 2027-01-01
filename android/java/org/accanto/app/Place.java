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

/** Location and heading, only as long as the page wants them. If the app is not visible, it only continues with an interval and the service (live location). Without Play services. Everything on the main thread. */
@SuppressLint("MissingPermission") // checked in permitted(); resume() catches revoked permissions
final class Place implements LocationListener, SensorEventListener {
  static final String[] RIGHTS = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};
  static final String[] ROUGH = {Manifest.permission.ACCESS_COARSE_LOCATION};
  private static final long MAX_AGE = 10_000, ROUGH_AGE = 1_800_000, SETTLE = 20_000, VAGUE = 5_000;

  interface Events { void place(double lat, double lon, double acc, long at); void heading(double deg); }

  private final Context context;
  private final Events events;
  private final LocationManager places;
  private final SensorManager sensors;
  private Track track = new Track();
  private boolean wanted, visible, running, rough, fine; // fine: the compass is visible, it needs every step
  private final Handler main = new Handler(Looper.getMainLooper());
  private final Runnable settled = () -> request(gap());
  private int pace; // seconds, 0 = only while the app is visible
  private float declination; // declination at this place: magnetic → geographic north

  Place(Context context, Events events) {
    this.context = context; this.events = events;
    places = context.getSystemService(LocationManager.class); sensors = context.getSystemService(SensorManager.class);
  }

  /** The approximate location is enough too; every report states the accuracy. */
  boolean permitted() { for (String r : RIGHTS) if (context.checkSelfPermission(r) == PackageManager.PERMISSION_GRANTED) return true; return false; }
  boolean on() { return places != null && places.isLocationEnabled(); }

  /** If the permission is missing or location is off, it starts as soon as the app is visible again afterwards. With rough the mobile network is enough, without GPS and compass. */
  void start(boolean rough, int pace, boolean fine) { wanted = true; this.rough = rough; this.fine = fine; this.pace = rough ? 0 : Math.max(0, Math.min(pace, 3600)); again(); }
  void again() { pause(); resume(); share(); }
  void stop() { wanted = false; pause(); share(); }
  void visible(boolean on) { visible = on; pause(); resume(); if (on) share(); }
  /** Android only allows the service with location to be started while the app is visible. */
  private void share() { boolean on = wanted && pace > 0 && permitted(); if (!on || visible) BackgroundService.sharing(context, on); }

  private void resume() {
    if (!wanted || (!visible && (pace == 0 || !BackgroundService.isSharing())) || running || places == null || !permitted()) return;
    running = true; track = new Track();
    if (rough && known()) return;
    request(visible ? 2_000 : gap()); // get accurate quickly at the start
    if (!running) return;
    if (visible && gap() > 2_000) main.postDelayed(settled, SETTLE);
    Sensor s = sensors == null || rough || !visible ? null : sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
    if (s != null) sensors.registerListener(this, s, SensorManager.SENSOR_DELAY_UI);
  }
  /** Roughly, what the phone already knows from someone else is enough: then nothing is switched on. */
  private boolean known() {
    Location best = null;
    for (String p : places.getAllProviders()) {
      Location l = null;
      try { l = places.getLastKnownLocation(p); } catch (SecurityException e) { /* up to Android 11 some of them want the exact location */ }
      if (l != null && l.hasAccuracy() && l.getAccuracy() <= VAGUE && age(l) <= ROUGH_AGE && (best == null || age(l) < age(best))) best = l;
    }
    if (best != null) onLocationChanged(best);
    return best != null;
  }
  private static long age(Location l) { return SystemClock.elapsedRealtime() - l.getElapsedRealtimeNanos() / 1_000_000; }
  /** Time between fixes: the interval that is set; on the open map at most 15 seconds, so that one's own dot keeps up. */
  private long gap() { return rough || (visible && fine) ? 2_000 : Math.max(2_000, (visible ? Math.min(pace, 15) : pace) * 1_000L); }
  /** The same receiver again: Android replaces the old request. */
  private void request(long gap) {
    if (!running) return;
    try {
      List<String> all = places.getAllProviders();
      // Roughly: Wi-Fi and mobile network alone. Only phones without that fall back to what Android picks itself.
      boolean net = all.contains(LocationManager.NETWORK_PROVIDER) && places.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
      for (String p : !rough ? new String[]{LocationManager.GPS_PROVIDER, "fused"} : net ? new String[]{LocationManager.NETWORK_PROVIDER} : all.contains("fused") ? new String[]{"fused"} : new String[]{LocationManager.GPS_PROVIDER}) {
        if (!all.contains(p)) continue;
        if (p.equals(LocationManager.GPS_PROVIDER) && context.checkSelfPermission(RIGHTS[0]) != PackageManager.PERMISSION_GRANTED) continue;
        places.requestLocationUpdates(p, gap, 0, this, Looper.getMainLooper());
      }
    } catch (SecurityException | IllegalArgumentException e) { Log.w("Accanto", "Location refused: " + e.getClass().getSimpleName()); }
  }
  private void pause() {
    if (!running) return;
    running = false; main.removeCallbacks(settled);
    places.removeUpdates(this);
    if (sensors != null) sensors.unregisterListener(this);
  }

  @Override public void onLocationChanged(Location l) {
    long now = SystemClock.elapsedRealtime();
    if (!running || !l.hasAccuracy() || age(l) > (rough ? ROUGH_AGE : MAX_AGE)) return; // old data from the cache
    if (!track.fix(l.getLatitude(), l.getLongitude(), Math.max(1, l.getAccuracy()), now)) return;
    declination = new GeomagneticField((float) l.getLatitude(), (float) l.getLongitude(), (float) l.getAltitude(), System.currentTimeMillis()).getDeclination();
    events.place(l.getLatitude(), l.getLongitude(), l.getAccuracy(), l.getTime());
  }
  // Up to Android 10 the system calls these three and crashes if they are missing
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
