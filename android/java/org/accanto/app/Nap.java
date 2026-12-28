package org.accanto.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import java.security.SecureRandom;
import java.util.List;
import org.accanto.link.Budget;
import org.accanto.link.Ears;

/**
 * Im Hintergrund ist die Seite mit Abstand das Teuerste. Ist nichts los, wird sie beendet; hier wird weiter zugehört: an den Relays ({@link Ears}) und am Funk.
 * Lesen kann diese Klasse nichts, dafür startet sie die Seite neu. Alles auf dem Haupt-Thread, außer den Meldungen der Relays und des Funks.
 */
final class Nap implements Ears.Owner {
  private static final long PATIENCE = 15_000, TURN = 11 * 60_000, SLOWLY = 15 * 60_000, BOOT = 20_000;
  private static final int ALIVE = 6 * 60; // Sekunden: Wer sich eben noch gemeldet hat, lebt
  private static final int ROUND = 4; // bei den Relays, die nicht verbunden bleiben, jedes so vielte Mal nachsehen: etwa stündlich
  private static final String ALARM = "org.accanto.app.SCHLAF";

  private final Shell shell;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final PowerManager.WakeLock wake;
  private final AlarmManager alarms;
  private final Budget strangers = new Budget(5, 10 * 60_000); // wer oft mit neuer Kennung vorbeikommt, soll keinen Akku kosten
  private final PendingIntent alarm;
  private Ears ears;
  private Radio.Result<Object> asked;
  private boolean asleep, missed, near;
  private long since, longest, slowAt;
  private int turns;

  Nap(Shell shell) {
    this.shell = shell;
    wake = shell.app.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "accanto:schlaf");
    wake.setReferenceCounted(false);
    alarms = shell.app.getSystemService(AlarmManager.class);
    // Nur als Broadcast gibt es Wecker, die Android auch im Tiefschlaf zustellt
    long token = new SecureRandom().nextLong(); // vor Android 13 könnten sonst andere Apps hier klingeln
    BroadcastReceiver ring = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { if (i.getLongExtra("token", token + 1) == token) tick(); } };
    if (Build.VERSION.SDK_INT >= 33) shell.app.registerReceiver(ring, new IntentFilter(ALARM), Context.RECEIVER_NOT_EXPORTED); else shell.app.registerReceiver(ring, new IntentFilter(ALARM));
    alarm = PendingIntent.getBroadcast(shell.app, 0, new Intent(ALARM).setPackage(shell.app.getPackageName()).putExtra("token", token), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }

  /** Mithören, die Seite ist noch wach. near: Für jemanden wartet etwas, das über Funk hinausginge. Antwortet, sobald alle Relays geantwortet oder versagt haben. */
  void listen(List<String> relays, List<String> filters, String slow, long minutes, boolean near, Radio.Result<Object> r) {
    awake();
    if (shell.isVisible() || !BackgroundService.isRunning()) { r.fail("busy", "Die App ist gerade offen."); return; }
    asked = r; this.near = near; longest = minutes * 60_000;
    Trail.note("Schlaf", "hört mit an " + relays.size() + " Servern");
    Ears e = ears = new Ears(relays, filters, slow, this, () -> System.currentTimeMillis() / 1000);
    e.start();
    main.postDelayed(e::enough, PATIENCE);
  }
  @Override public void ready(int live) { main.post(() -> { Radio.Result<Object> r = asked; asked = null; if (r != null) r.ok(Bridge.json("live", live)); }); }

  void sleep(String path) throws Bridge.Fail {
    if (ears == null || ears.stirred() || shell.isVisible() || !BackgroundService.isRunning() || !shell.isOpen()) { Trail.note("Schlaf", "doch nicht: es ist gerade etwas los"); awake(); throw new Bridge.Fail("busy", "Es ist gerade etwas los."); }
    asleep = true; missed = false; since = SystemClock.elapsedRealtime(); slowAt = 0;
    Trail.note("Schlaf", "Seite schläft");
    shell.bridge.sleep();
    shell.close(path);
    shell.radio.asleep(near);
    turns = 0; ears.thrifty(keep());
    schedule();
  }
  /** Wach: nicht länger mithören. */
  void awake() {
    asleep = false; shell.radio.awake();
    if (ears != null) { ears.close(); ears = null; }
    alarms.cancel(alarm);
  }
  private void wake(String why) {
    if (!asleep) return;
    Trail.note("Schlaf", "Seite wacht auf: " + why + ", nach " + (SystemClock.elapsedRealtime() - since) / 1000 + " s");
    shell.open(null);
  }

  private void hold() { wake.acquire(BOOT); } // bis die Seite steht und geholt hat, was da ist
  @Override public void news() { hold(); main.post(() -> wake("Nachricht")); }
  @Override public void slow() { main.post(() -> { if (asleep && slowAt == 0) slowAt = SystemClock.elapsedRealtime() + SLOWLY; }); }
  /** Funk-Thread: Jemand Neues ist da. Das zählt nur, wenn etwas auf jemanden wartet; wer mir etwas bringen will, ruft an. */
  void around() { if (near) someone(); }
  /** Funk-Thread: Jemand ruft an. */
  void someone() { hold(); main.post(() -> { if (!asleep) return; if (strangers.take(SystemClock.elapsedRealtime())) wake("Funk"); else missed = true; }); }
  void net() { main.post(() -> { if (ears == null) return; ears.again(); if (asleep) ears.thrifty(keep()); }); }
  /** Wie viele Relays verbunden bleiben: Jeder Anstoß weckt das Handy, und den Mobilfunk hält er danach noch viele Sekunden wach. Im WLAN reichen die zwei ruhigsten. */
  private int keep() { return shell.app.getSystemService(ConnectivityManager.class).isActiveNetworkMetered() ? 1 : 2; }

  /** Android legt ihn mit anderen Weckern zusammen: nach 11 bis etwa 19 Minuten, im Mittel nach 15. */
  private void schedule() { alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + TURN, alarm); }
  private void tick() {
    if (!asleep) return;
    long now = SystemClock.elapsedRealtime();
    if (now - since >= longest || slowAt > 0 && now >= slowAt || missed && strangers.take(now)) { hold(); wake("Zeit"); return; }
    shell.radio.turn();
    Trail.note("Schlaf", "Wecker, " + (now - since) / 1000 + " s nach dem Einschlafen");
    Ears e = ears;
    if (e != null) {
      boolean ask = e.ping(ALIVE), look = turns++ % ROUND == 0; // das erste Mal gleich, dann ist das unruhigste Relay schnell erkannt
      wake.acquire(ask || look ? Ears.ECHO + 1_000 : 1_000);
      if (look) e.round();
    }
    schedule();
  }
}
