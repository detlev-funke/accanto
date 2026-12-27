package org.accanto.app;

import android.app.AlarmManager;
import android.net.ConnectivityManager;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import java.util.List;
import org.accanto.link.Budget;
import org.accanto.link.Ears;

/**
 * Im Hintergrund ist die Seite mit Abstand das Teuerste. Ist nichts los, wird sie beendet; hier wird weiter zugehört: an den Relays ({@link Ears}) und am Funk.
 * Lesen kann diese Klasse nichts, dafür startet sie die Seite neu. Alles auf dem Haupt-Thread, außer den Meldungen der Relays und des Funks.
 */
final class Nap implements Ears.Owner {
  private static final long PATIENCE = 15_000, TURN = 15 * 60_000, SLOWLY = 15 * 60_000, BOOT = 20_000;
  private static final int ROUND = 4; // bei den Relays, die über Mobilfunk nicht verbunden bleiben, jedes so vielte Mal nachsehen: stündlich

  private final Shell shell;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final PowerManager.WakeLock wake;
  private final AlarmManager alarms;
  private final Budget strangers = new Budget(5, 10 * 60_000); // wer oft mit neuer Kennung vorbeikommt, soll keinen Akku kosten
  private final AlarmManager.OnAlarmListener alarm = this::tick;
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
    shell.radio.deaf(!near);
    turns = 0; ears.thrifty(metered());
    schedule();
  }
  /** Wach: nicht länger mithören. */
  void awake() {
    asleep = false; shell.radio.deaf(false);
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
  void net() { main.post(() -> { if (ears == null) return; ears.again(); if (asleep) ears.thrifty(metered()); }); }
  /** Jeder Anstoß eines Relays hält den Mobilfunk danach noch viele Sekunden wach, das WLAN kaum. */
  private boolean metered() { return shell.app.getSystemService(ConnectivityManager.class).isActiveNetworkMetered(); }

  private void schedule() { alarms.setWindow(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + TURN, TURN / 3, "accanto:schlaf", alarm, main); }
  private void tick() {
    if (!asleep) return;
    long now = SystemClock.elapsedRealtime();
    if (now - since >= longest || slowAt > 0 && now >= slowAt || missed && strangers.take(now)) { hold(); wake("Zeit"); return; }
    shell.radio.turn();
    Ears e = ears;
    if (e != null) {
      wake.acquire(Ears.ECHO + 1_000);
      e.ping();
      if (++turns % ROUND == 0) e.round();
    }
    schedule();
  }
}
