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
 * In the background the page is by far the most expensive part. If nothing is going on, it is ended; listening continues here: at the relays ({@link Ears}) and on Bluetooth.
 * This class cannot read anything, for that it restarts the page. Everything on the main thread, except the reports from the relays and from Bluetooth.
 */
final class Nap implements Ears.Owner {
  private static final long PATIENCE = 15_000, TURN = 11 * 60_000, SLOWLY = 15 * 60_000, BOOT = 20_000;
  private static final int ALIVE = 6 * 60; // seconds: whoever was heard from just now is alive
  private static final int ROUND = 4; // check the relays that do not stay connected every this many times: about hourly
  private static final String ALARM = "org.accanto.app.SCHLAF";

  private final Shell shell;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final PowerManager.WakeLock wake;
  private final AlarmManager alarms;
  private final Budget strangers = new Budget(5, 10 * 60_000); // anyone who often passes by with a new ID should not cost battery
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
    // Only as a broadcast are there alarms that Android delivers even in deep sleep
    long token = new SecureRandom().nextLong(); // before Android 13 other apps could otherwise ring here
    BroadcastReceiver ring = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { if (i.getLongExtra("token", token + 1) == token) tick(); } };
    if (Build.VERSION.SDK_INT >= 33) shell.app.registerReceiver(ring, new IntentFilter(ALARM), Context.RECEIVER_NOT_EXPORTED); else shell.app.registerReceiver(ring, new IntentFilter(ALARM));
    alarm = PendingIntent.getBroadcast(shell.app, 0, new Intent(ALARM).setPackage(shell.app.getPackageName()).putExtra("token", token), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }

  /** Listen in, the page is still awake. near: something is waiting for someone that would go out over Bluetooth. Answers as soon as all relays have answered or failed. */
  void listen(List<String> relays, List<String> filters, String slow, long minutes, boolean near, Radio.Result<Object> r) {
    awake();
    if (shell.isVisible() || !BackgroundService.isRunning()) { r.fail("busy", "app is open"); return; }
    asked = r; this.near = near; longest = minutes * 60_000;
    Trail.note("Sleep", "listening on " + relays.size() + " servers");
    Ears e = ears = new Ears(relays, filters, slow, this, () -> System.currentTimeMillis() / 1000);
    e.start();
    main.postDelayed(e::enough, PATIENCE);
  }
  @Override public void ready(int live) { main.post(() -> { Radio.Result<Object> r = asked; asked = null; if (r != null) r.ok(Bridge.json("live", live)); }); }

  void sleep(String path) throws Bridge.Fail {
    if (ears == null || ears.stirred() || shell.isVisible() || !BackgroundService.isRunning() || !shell.isOpen()) { Trail.note("Sleep", "not after all: something is going on right now"); awake(); throw new Bridge.Fail("busy", "busy right now"); }
    asleep = true; missed = false; since = SystemClock.elapsedRealtime(); slowAt = 0;
    Trail.note("Sleep", "page asleep");
    shell.bridge.sleep();
    shell.close(path);
    shell.radio.asleep(near);
    turns = 0; ears.thrifty(keep());
    schedule();
  }
  /** Awake: stop listening in. */
  void awake() {
    asleep = false; shell.radio.awake();
    if (ears != null) { ears.close(); ears = null; }
    alarms.cancel(alarm);
  }
  private void wake(String why) {
    if (!asleep) return;
    Trail.note("Sleep", "page wakes up: " + why + ", after " + (SystemClock.elapsedRealtime() - since) / 1000 + " s");
    shell.open(null);
  }

  private void hold() { wake.acquire(BOOT); } // until the page is up and has fetched what is there
  @Override public void news() { hold(); main.post(() -> wake("message")); }
  @Override public void slow() { main.post(() -> { if (asleep && slowAt == 0) slowAt = SystemClock.elapsedRealtime() + SLOWLY; }); }
  /** Radio thread: someone new is here. That only counts if something is waiting for someone; whoever wants to bring me something calls. */
  void around() { if (near) someone(); }
  /** Radio thread: someone is calling. */
  void someone() { hold(); main.post(() -> { if (!asleep) return; if (strangers.take(SystemClock.elapsedRealtime())) wake("Radio"); else missed = true; }); }
  void net() { main.post(() -> { if (ears == null) return; ears.again(); if (asleep) ears.thrifty(keep()); }); }
  /** How many relays stay connected: every nudge wakes the phone, and keeps the mobile connection awake for many seconds afterwards. On Wi-Fi the two quietest are enough. */
  private int keep() { return shell.app.getSystemService(ConnectivityManager.class).isActiveNetworkMetered() ? 1 : 2; }

  /** Android batches it with other alarms: after 11 to about 19 minutes, 15 on average. */
  private void schedule() { alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + TURN, alarm); }
  private void tick() {
    if (!asleep) return;
    long now = SystemClock.elapsedRealtime();
    if (now - since >= longest || slowAt > 0 && now >= slowAt || missed && strangers.take(now)) { hold(); wake("time"); return; }
    shell.radio.turn();
    Trail.note("Sleep", "alarm, " + (now - since) / 1000 + " s after falling asleep");
    Ears e = ears;
    if (e != null) {
      boolean ask = e.ping(ALIVE), look = turns++ % ROUND == 0; // the first time straight away, then the busiest relay is spotted quickly
      wake.acquire(ask || look ? Ears.ECHO + 1_000 : 1_000);
      if (look) e.round();
    }
    schedule();
  }
}
