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
import java.util.ArrayList;
import java.util.List;
import org.accanto.link.Budget;
import org.accanto.link.Ears;
import org.json.JSONArray;

/**
 * In the background the page is by far the most expensive part. If nothing is going on, it is ended; listening continues here: at the relays ({@link Ears}) and on Bluetooth.
 * This class cannot read anything, for that it restarts the page. Everything on the main thread, except the reports from the relays and from Bluetooth.
 */
final class Nap {
  private static final long PATIENCE = 15_000, TURN = 11 * 60_000, SLOWLY = 15 * 60_000, BOOT = 20_000;
  private static final int ALIVE = 6 * 60; // seconds: whoever was heard from just now is alive
  private static final int ROUND = 4; // check the relays that do not stay connected every this many times: about hourly
  private static final String ALARM = "org.accanto.app.SCHLAF";

  /** Relays, and what to listen for there */
  static final class Group {
    final List<String> relays, filters; final String slow;
    Group(List<String> relays, List<String> filters, String slow) { this.relays = relays; this.filters = filters; this.slow = slow; }
  }

  private final Shell shell;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final PowerManager.WakeLock wake;
  private final AlarmManager alarms;
  private final Budget strangers = new Budget(5, 10 * 60_000); // anyone who often passes by with a new ID should not cost battery
  private final PendingIntent alarm;
  /** One per group of relays: profiles with other servers listen separately */
  private List<Ears> ears = List.of();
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
  void listen(List<Group> groups, long minutes, boolean near, Radio.Result<Object> r) {
    awake();
    if (shell.isVisible() || !BackgroundService.isRunning()) { r.fail("busy", "app is open"); return; }
    asked = r; this.near = near; longest = minutes * 60_000;
    List<Ears> all = new ArrayList<>();
    int[] live = new int[groups.size()], open = {groups.size()};
    for (int i = 0; i < live.length; i++) {
      Group g = groups.get(i); int at = i;
      Trail.note("Sleep", "listening on " + g.relays.size() + " servers");
      all.add(new Ears(g.relays, g.filters, g.slow, new Ears.Owner() {
        @Override public void ready(int n) { main.post(() -> { live[at] = n; if (ears == all && --open[0] == 0) answer(live); }); }
        @Override public void news() { Nap.this.news(); }
        @Override public void slow() { Nap.this.slow(); }
      }, () -> System.currentTimeMillis() / 1000));
    }
    ears = all;
    for (Ears e : all) { e.start(); main.postDelayed(e::enough, PATIENCE); }
  }
  private void answer(int[] live) {
    Radio.Result<Object> r = asked; asked = null; if (r == null) return;
    JSONArray list = new JSONArray(); for (int n : live) list.put(n);
    r.ok(Bridge.json("live", list));
  }
  private boolean stirred() { for (Ears e : ears) if (e.stirred()) return true; return false; }
  private void thrifty(int n) { for (Ears e : ears) e.thrifty(n); }

  void sleep(String path) throws Bridge.Fail {
    if (ears.isEmpty() || stirred() || shell.isVisible() || !BackgroundService.isRunning() || !shell.isOpen()) { Trail.note("Sleep", "not after all: something is going on right now"); awake(); throw new Bridge.Fail("busy", "busy right now"); }
    asleep = true; missed = false; since = SystemClock.elapsedRealtime(); slowAt = 0;
    Trail.note("Sleep", "page asleep");
    shell.bridge.sleep();
    shell.close(path);
    shell.radio.asleep(near);
    turns = 0; thrifty(keep());
    schedule();
  }
  /** Awake: stop listening in. */
  void awake() {
    asleep = false; shell.radio.awake();
    for (Ears e : ears) e.close();
    ears = List.of();
    Radio.Result<Object> r = asked; asked = null; if (r != null) r.fail("busy", "no longer listening");
    alarms.cancel(alarm);
  }
  private void wake(String why) {
    if (!asleep) return;
    Trail.note("Sleep", "page wakes up: " + why + ", after " + (SystemClock.elapsedRealtime() - since) / 1000 + " s");
    shell.open(null);
  }

  private void hold() { wake.acquire(BOOT); } // until the page is up and has fetched what is there
  private void news() { hold(); main.post(() -> wake("message")); }
  private void slow() { main.post(() -> { if (asleep && slowAt == 0) slowAt = SystemClock.elapsedRealtime() + SLOWLY; }); }
  /** Radio thread: someone new is here. That only counts if something is waiting for someone; whoever wants to bring me something calls. */
  void around() { if (near) someone(); }
  /** Radio thread: someone is calling. */
  void someone() { hold(); main.post(() -> { if (!asleep) return; if (strangers.take(SystemClock.elapsedRealtime())) wake("Radio"); else missed = true; }); }
  void net() { main.post(() -> { for (Ears e : ears) e.again(); if (asleep) thrifty(keep()); }); }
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
    if (!ears.isEmpty()) {
      boolean ask = false, look = turns++ % ROUND == 0; // the first time straight away, then the busiest relay is spotted quickly
      for (Ears e : ears) if (e.ping(ALIVE)) ask = true;
      wake.acquire(ask || look ? Ears.ECHO + 1_000 : 1_000);
      if (look) for (Ears e : ears) e.round();
    }
    schedule();
  }
}
