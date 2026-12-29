package org.accanto.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothServerSocket;
import android.bluetooth.BluetoothSocket;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.ParcelUuid;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.accanto.link.Beacon;
import org.accanto.link.Budget;
import org.accanto.link.Link;
import org.accanto.link.Seen;

/**
 * Bluetooth: advertise, scan, dial, accept. Everything runs on its own thread, system callbacks are redirected
 * there. {@link #converge} keeps restoring the wanted state, no matter what got in the way.
 */
@SuppressLint("MissingPermission") // checked in state(); guard() catches revoked permissions
final class Radio {
  static final UUID SERVICE = Beacon.SERVICE, CHANNEL = UUID.fromString("b503b529-0113-4355-9fa6-e4dfa9f5a186"),
      CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb"); // the latter is given by the standard
  static final String TAG = "AccantoFunk";
  private static final int MAX_LINKS = 6, MAX_IN = 4, ID_LENGTH = 6;
  private static final long DIAL_TIME = 14_500, SCAN_RENEW = 9 * 60_000, PARK = 20_000, CONVERGE_EVERY = 10_000, CALM_EVERY = 60_000, ROUSED = 60_000, BATCH = 10_000, RARELY = 30_000;

  interface Events {
    void radio(String state);
    /** There is internet again */
    void net();
    /** @param fresh Not seen for several minutes */
    void seen(String id, int rssi, boolean fresh);
    void link(int link, String id, boolean out);
    void data(int link, byte[] data);
    /** @param silent Only we noticed; over there the connection probably still counts as up */
    void closed(int link, boolean silent, boolean bye);
  }
  interface Result<T> { void ok(T value); void fail(String code, String message); }
  interface Task { void run() throws Exception; }

  final Context context;
  final Handler h;
  final SecureRandom random = new SecureRandom();
  private final Events events;
  private final BluetoothAdapter adapter;
  private final PowerManager.WakeLock wake;
  private final Seen<BluetoothDevice> seen = new Seen<>();
  private final Budget scans = new Budget(4, 30_000);

  private volatile String id; // set = Bluetooth wanted
  private String told;
  private boolean visible;
  private Host host;
  private Pipe.Listener pipes;
  private final List<Ad> ads = new ArrayList<>(); // last = wanted
  private Scan scan, parked; // parked: ended, but keeps running briefly for a quick restart, because Android only allows five starts in 30 s
  private long scanPause, quietUntil, eagerUntil;
  private boolean burning; // at the campfire
  private boolean napping; // the page is asleep
  private boolean deaf; // The page is asleep and waiting for nobody: only advertise, do not scan. Every scan wakes the phone every few seconds
  final List<Conn> conns = new ArrayList<>();
  private final ArrayDeque<Dial> dials = new ArrayDeque<>(); // the front one is dialling
  private int nextLink = 1;

  Radio(Context context, Events events) {
    this.context = context; this.events = events;
    HandlerThread t = new HandlerThread("funk"); t.start();
    h = new Handler(t.getLooper());
    BluetoothManager m = context.getSystemService(BluetoothManager.class);
    adapter = m == null || !context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) ? null : m.getAdapter();
    wake = context.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "accanto:funk");
    wake.setReferenceCounted(false);
    IntentFilter f = new IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED);
    f.addAction(WifiManager.WIFI_STATE_CHANGED_ACTION);
    if (Build.VERSION.SDK_INT < 31) f.addAction(LocationManager.MODE_CHANGED_ACTION);
    context.registerReceiver(new BroadcastReceiver() {
      @Override public void onReceive(Context c, Intent i) {
        if (WifiManager.WIFI_STATE_CHANGED_ACTION.equals(i.getAction())) { guard(() -> shaken("Wi-Fi " + i.getIntExtra(WifiManager.EXTRA_WIFI_STATE, -1))); return; }
        guard(() -> { if (!on()) { parked = null; down("Bluetooth is off."); } converge(); });
      }
    }, f, null, h);
    context.getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(new ConnectivityManager.NetworkCallback() {
      @Override public void onAvailable(Network n) { guard(() -> { events.net(); shaken("network there"); }); }
      @Override public void onLost(Network n) { Trail.note("Network", "gone"); guard(() -> shaken("network gone")); }
    }, h);
  }

  long now() { return SystemClock.uptimeMillis(); } // stands still in deep sleep: sleeping is not radio silence
  void post(Task t) { h.post(() -> guard(t)); }
  void later(long ms, Task t) { h.postDelayed(() -> guard(t), ms); }

  /** Revoked permissions and switched-off Bluetooth throw from almost every call. */
  void guard(Task t) {
    try { t.run(); } catch (Exception e) {
      Trail.note("Radio", "radio call refused: " + e.getClass().getSimpleName());
      if (!ready()) down("radio off or no longer allowed");
      report();
    }
  }

  // ---- State ----

  static String[] permissions() {
    return Build.VERSION.SDK_INT >= 31 ? new String[]{Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_ADVERTISE, Manifest.permission.BLUETOOTH_CONNECT}
        : new String[]{Manifest.permission.ACCESS_FINE_LOCATION};
  }
  private boolean permitted() {
    for (String p : permissions()) if (context.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
    return true;
  }
  /** Up to Android 11 the scan only returns anything with location switched on. */
  boolean located() { return Build.VERSION.SDK_INT >= 31 || context.getSystemService(LocationManager.class).isLocationEnabled(); }
  boolean bluetoothOn() { return adapter != null && adapter.isEnabled(); }
  private boolean on() { return bluetoothOn() && located(); }
  private boolean ready() { return adapter != null && permitted() && on(); }
  String state() { return adapter == null ? "unsupported" : !permitted() ? "denied" : !on() ? "off" : id == null ? "ready" : "running"; }
  void report() { String s = state(); if (!s.equals(told)) { told = s; events.radio(s); } }

  /** Short enough for the phone to sleep between two messages. */
  void stayAwake() { wake.acquire(visible ? 10_000 : 5_000); }

  /** When Wi-Fi is toggled, the sending direction of existing connections goes silent on some phones (S20, S24). So ask several times until the radio has settled. */
  private void shaken(String why) {
    if (conns.isEmpty()) return;
    Trail.note("Radio", why + ", checking " + conns.size() + " connections");
    for (long ms : new long[]{200, 2_000, 4_500}) later(ms, () -> {
      if (conns.isEmpty()) return;
      stayAwake();
      for (Conn c : new ArrayList<>(conns)) c.link.probe();
      soon();
    });
  }

  /** Individual packets in the log: adb shell setprop log.tag.AccantoFunk VERBOSE */
  static void trace(String who, String what) { if (Log.isLoggable(TAG, Log.VERBOSE)) Log.v(TAG, who + " " + what); }

  // ---- Calls from outside (any thread) ----

  void start(String newId, Result<String> r) { post(() -> { id = newId; seen.retell(); r.ok(state()); eagerUntil = now() + ROUSED; converge(); }); }
  void rotate(String newId, Result<String> r) {
    post(() -> { if (id == null) { r.fail("stopped", "radio not running"); return; } id = newId; r.ok(state()); converge(); });
  }
  /** The page is asleep: change the ID ourselves, otherwise the phone would be trackable. */
  void turn() { post(() -> { if (id == null) return; byte[] b = new byte[ID_LENGTH]; random.nextBytes(b); id = Hex.encode(b); converge(); }); }
  /** The page is asleep. search: something is waiting for someone, so keep scanning, but at a leisurely pace. */
  void asleep(boolean search) { rest(true, !search); }
  void awake() { rest(false, false); }
  private void rest(boolean nap, boolean mute) { post(() -> { if (napping == nap && deaf == mute) return; napping = nap; deaf = mute; if (id != null) converge(); }); }
  void eager(boolean on) { post(() -> { burning = on; if (id != null) converge(); }); }
  /** Send often and scan constantly? Otherwise economical: send less often, scan in bursts, collect hits in batches. */
  private boolean eager() { return visible || burning || !dials.isEmpty() || now() < eagerUntil; }
  /** Something is happening: be fast again for a while. */
  private void rouse() { boolean calm = !eager(); eagerUntil = now() + ROUSED; if (calm && id != null) converge(); }
  void stop(Runnable done) { post(() -> { id = null; burning = false; park(); down("radio stopped"); report(); if (done != null) done.run(); }); }
  void visible(boolean on) { post(() -> { visible = on; seen.calm = !on; eagerUntil = now() + ROUSED; if (id != null) later(3_000, this::converge); }); }
  void refresh() { post(this::converge); }

  void connect(String target, Result<Integer> r) {
    post(() -> {
      if (id == null || !ready()) { r.fail("stopped", "radio not running"); return; }
      for (Conn c : conns) if (target.equals(c.id) && c.announced) { r.ok(c.number); return; }
      for (Dial d : dials) if (target.equals(d.id)) { d.results.add(r); return; }
      if (seen.device(target, now()) == null) { r.fail("unseen", "device not nearby"); return; }
      if (conns.size() + dials.size() >= MAX_LINKS) { r.fail("full", "too many connections"); return; }
      wake.acquire(DIAL_TIME); rouse();
      Dial d = new Dial(target); d.results.add(r); dials.add(d);
      if (dials.size() == 1) d.attempt(); else dials.peek().letPass();
    });
  }
  void send(int link, byte[] data, Result<Object> r) {
    post(() -> {
      Conn c = find(link);
      if (c == null) { r.fail("closed", "connection closed"); return; }
      stayAwake(); soon();
      c.link.send(data, e -> { if (e == null) r.ok(null); else r.fail(c.link.isClosed() ? "closed" : "refused", e); });
    });
  }
  void close(int link, Runnable done) { post(() -> { Conn c = find(link); if (c != null) c.link.close("connection ended", true); done.run(); }); }

  private Conn find(int number) { for (Conn c : conns) if (c.announced && c.number == number) return c; return null; }

  // ---- Establish the wanted state ----

  private final Runnable converging = () -> guard(this::converge);

  private void converge() {
    h.removeCallbacks(converging);
    report();
    if (id == null) return;
    h.postDelayed(converging, eager() ? CONVERGE_EVERY : CALM_EVERY);
    if (!ready()) { down("radio off"); return; }
    if (now() < quietUntil) { h.removeCallbacks(converging); h.postDelayed(converging, quietUntil - now()); return; }
    if (host == null || host.failed()) { if (host != null) host.close(); host = new Host(this, context); }
    if (pipes == null || pipes.dead) pipes = Pipe.listen(this, adapter);
    if (host.ready) advertise();
    scan();
  }
  void hostReady() { converge(); }
  /** New radio address under the same ID. Android puts a dial to an already used address onto the old connection, even if that is dead. */
  private void moveAd() { if (id != null && ready() && host != null && host.ready && !ads.isEmpty() && ads.get(ads.size() - 1).live) new Ad(id).start(); }

  private void down(String reason) {
    h.removeCallbacks(converging);
    for (Ad a : new ArrayList<>(ads)) a.stop();
    if (scan != null) { scan.stop(); scan = null; }
    for (Dial d : new ArrayList<>(dials)) d.fail("stopped", reason);
    boolean polite = ready();
    for (Conn c : new ArrayList<>(conns)) c.link.close(reason, polite);
    seen.clear();
    Host old = host; Pipe.Listener oldPipes = pipes;
    host = null; pipes = null;
    if (oldPipes != null) oldPipes.close();
    if (old == null) return;
    if (polite) { quietUntil = now() + FAREWELL + 150; later(FAREWELL + 100, old::close); } else old.close();
  }

  // ---- Advertising ----

  private void advertise() {
    Ad last = ads.isEmpty() ? null : ads.get(ads.size() - 1);
    if (last != null && last.id.equals(id) && last.eager == eager() && (last.live || now() - last.since < CONVERGE_EVERY)) return;
    if (last != null && !last.live) last.stop(); // stuck or already superseded
    new Ad(id).start();
  }

  /** Each advertisement has its own callback and thus its own random device address. The old one only ends once the new one is running. */
  private final class Ad extends AdvertiseCallback {
    final String id; final long since = now(); final boolean eager = eager();
    boolean live;
    Ad(String id) { this.id = id; }

    void start() {
      BluetoothLeAdvertiser a = adapter.getBluetoothLeAdvertiser();
      if (a == null) return;
      ads.add(this);
      // 3 (flags) + 2 + 16 (UUID) + 6 (ID) = 27 of 31 bytes; ID as service data, no name.
      // The scan response gives the same ID as a UUID (18 bytes), because that is what the iPhone scans for
      a.startAdvertising(new AdvertiseSettings.Builder().setAdvertiseMode(eager ? AdvertiseSettings.ADVERTISE_MODE_BALANCED : AdvertiseSettings.ADVERTISE_MODE_LOW_POWER)
              .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH).setConnectable(true).setTimeout(0).build(),
          new AdvertiseData.Builder().setIncludeDeviceName(false).setIncludeTxPowerLevel(false).addServiceData(new ParcelUuid(SERVICE), Hex.decode(id)).build(),
          new AdvertiseData.Builder().setIncludeDeviceName(false).setIncludeTxPowerLevel(false).addServiceUuid(new ParcelUuid(Beacon.uuid(id))).build(), this);
    }
    void stop() {
      ads.remove(this);
      BluetoothLeAdvertiser a = adapter.getBluetoothLeAdvertiser();
      if (a != null) try { a.stopAdvertising(this); } catch (RuntimeException e) { Trail.note("Radio", "could not stop advertising"); }
    }
    @Override public void onStartSuccess(AdvertiseSettings s) {
      post(() -> {
        if (!ads.contains(this)) { stop(); return; }
        live = true;
        Trail.note("Radio", "advertising as " + id.substring(0, 4) + (eager ? ", fast" : ", sparing") + ", after " + (now() - since) + " ms");
        for (Ad a : new ArrayList<>(ads.subList(0, ads.indexOf(this)))) a.stop();
      });
    }
    @Override public void onStartFailure(int code) {
      post(() -> {
        Trail.note("Radio", "advertising refused: " + code + ", running " + ads.size());
        boolean wanted = ads.contains(this), others = ads.size() > 1;
        stop();
        if (!wanted || !others) return; // converge tries again in 10 s
        for (Ad a : new ArrayList<>(ads)) a.stop(); // no room for two: drop the old one, then the new one
        later(200, Radio.this::converge);
      });
    }
  }

  // ---- Scanning ----

  private void park() {
    if (scan == null) return;
    unpark();
    Scan s = parked = scan; scan = null;
    later(PARK, () -> { if (parked == s) unpark(); });
  }
  private void unpark() { if (parked != null) { parked.stop(); parked = null; } }

  private void scan() {
    if (deaf) { if (scan != null) Trail.note("Radio", "scan resting"); park(); return; }
    int mode = visible ? ScanSettings.SCAN_MODE_BALANCED : ScanSettings.SCAN_MODE_LOW_POWER;
    long now = now();
    long batch = eager() || !adapter.isOffloadedScanBatchingSupported() || !adapter.isOffloadedFilteringSupported() ? 0 : napping ? RARELY : BATCH;
    if (scan == null && parked != null && parked.mode == mode && parked.batch == batch) { scan = parked; parked = null; }
    unpark();
    if (scan != null && scan.mode == mode && scan.batch == batch && now - scan.since < SCAN_RENEW) return; // Android downgrades long-running scans: renew before that
    long wait = Math.max(scans.delay(now), scanPause - now);
    if (wait > 0) { h.removeCallbacks(converging); h.postDelayed(converging, Math.min(wait, CONVERGE_EVERY)); return; }
    BluetoothLeScanner s = adapter.getBluetoothLeScanner();
    if (s == null) return;
    if (scan != null) scan.stop();
    scans.take(now);
    Scan next = new Scan(mode, batch);
    Trail.note("Radio", "scan starts, level " + mode + (batch > 0 ? ", batched every " + batch / 1000 + " s" : ""));
    scan = next;
    try {
      // With a filter the scan continues even with the screen off
      s.startScan(List.of(new ScanFilter.Builder().setServiceData(new ParcelUuid(SERVICE), new byte[0]).build(),
              new ScanFilter.Builder().setServiceUuid(new ParcelUuid(SERVICE), new ParcelUuid(Beacon.MASK)).build()), // iPhones
          new ScanSettings.Builder().setScanMode(mode).setReportDelay(batch).build(), next);
    } catch (RuntimeException e) { scan = null; throw e; }
  }

  private final class Scan extends ScanCallback {
    final int mode; final long batch, since = now();
    Scan(int mode, long batch) { this.mode = mode; this.batch = batch; }
    void stop() {
      BluetoothLeScanner s = adapter.getBluetoothLeScanner();
      if (s != null) try { s.stopScan(this); } catch (RuntimeException e) { Trail.note("Radio", "could not stop the scan"); }
    }
    @Override public void onBatchScanResults(List<ScanResult> list) { for (ScanResult r : list) onScanResult(0, r); }
    @Override public void onScanResult(int type, ScanResult r) {
      String who = read(r.getScanRecord());
      if (who == null) return;
      post(() -> {
        if (scan != this || who.equals(id)) return;
        long at = Math.min(now(), now() - Math.max(0, SystemClock.elapsedRealtimeNanos() - r.getTimestampNanos()) / 1_000_000); // reported in a batch: a while ago already
        boolean fresh = seen.isNew(who, now()), tell = seen.hit(who, r.getDevice(), at);
        Dial d = dials.peek();
        if (d != null && d.id.equals(who)) d.moved(r.getDevice()); else if (d != null) d.letPass();
        if (fresh) Trail.note("Radio", "newly seen: " + who.substring(0, 4) + ", " + r.getRssi() + " dBm");
        if (tell) events.seen(who, r.getRssi(), fresh);
      });
    }
    /** ID from the service data (Android) or from the service UUID (iPhone). */
    private static String read(ScanRecord record) {
      if (record == null) return null;
      byte[] data = record.getServiceData(new ParcelUuid(SERVICE));
      if (data != null) return data.length == ID_LENGTH ? Hex.encode(data) : null;
      if (record.getServiceUuids() != null) for (ParcelUuid u : record.getServiceUuids()) { String id = Beacon.id(u.getUuid()); if (id != null) return id; }
      return null;
    }
    @Override public void onScanFailed(int code) {
      post(() -> {
        Trail.note("Radio", "scan refused: " + code);
        if (scan != this || code == SCAN_FAILED_ALREADY_STARTED) return;
        scan = null;
        scanPause = now() + (code == 6 ? 30_000 : 10_000); // 6 = started too often
      });
    }
  }

  // ---- Dialling ----

  /** A dial attempt with retries. Only one at a time: Android cannot cope with connections being set up simultaneously. */
  final class Dial {
    final String id; private long until; // the time limit only starts when it is this dial's turn
    final List<Result<Integer>> results = new ArrayList<>();
    private Central central;
    private Conn conn;
    private int tries; private long triedAt, waiting; // waiting: number of the wait for a fresh signal, 0 = none
    private boolean over;
    Dial(String id) { this.id = id; }

    void attempt() {
      if (over || dials.peek() != this || central != null || waiting != 0) return;
      if (until == 0) { until = now() + DIAL_TIME; later(DIAL_TIME, () -> fail("timeout", "device not answering")); }
      if (fresh()) { call(); return; }
      // The remembered address may be dead. After a failure or if it is old, wait for the next signal first.
      long turn = waiting = ++waits;
      later(tries > 0 ? 4_500 : 2_500, () -> {
        if (waiting != turn) return;
        waiting = 0;
        if (tries == 0) { call(); return; }
        seen.forget(id); // no longer advertising: make room, at the next signal it continues at once
        fail("unseen", "device no longer nearby");
      });
      letPass();
    }
    /** Seen since the last attempt */
    private boolean fresh() { long at = seen.at(id); return tries > 0 ? at > triedAt : now() - at <= 3_000; }
    /** Whoever is only waiting lets someone who is sending go first: after off and on the old ID is dead and the new one already there. */
    void letPass() {
      // A dial in progress gives way too if its target has gone silent while others are still sending
      long since = now() - triedAt;
      boolean mute = waiting == 0 && central != null && central.connecting() && since >= 1_300 && seen.at(id) <= triedAt;
      if (waiting == 0 && !mute) return;
      for (Dial d : dials) if (d != this && d.fresh() && (!mute || seen.at(d.id) > triedAt)) {
        if (mute) { Central old = central; central = null; old.close(true); }
        Trail.note("Radio", "dial " + id.substring(0, 4) + " lets " + d.id.substring(0, 4) + " go first");
        waiting = 0;
        dials.remove(this); dials.remove(d); dials.addFirst(d); dials.addLast(this);
        d.attempt();
        return;
      }
    }
    private void call() {
      if (over) return;
      BluetoothDevice d = seen.device(id, now());
      if (d == null) { fail("unseen", "device no longer nearby"); return; }
      tries++; triedAt = Radio.this.now();
      Trail.note("Radio", "dial " + tries + " to " + id.substring(0, 4) + ", signal ago: " + (triedAt - seen.at(id)) + " ms");
      central = new Central(Radio.this, d, this);
      central.open(tries < 3 ? 2_500 : 4_000);
    }
    /** Seen just now. If it is advertising under a new address by now, nobody accepts the old one any more. */
    void moved(BluetoothDevice now) {
      if (waiting != 0) { waiting = 0; call(); return; }
      if (over || central == null || !central.connecting() || Radio.this.now() - triedAt < 800 || central.address().equals(now.getAddress())) return;
      Trail.note("Radio", "dial " + tries + ": new address");
      Central old = central; central = null; old.close(true);
      later(50, this::attempt);
    }
    /** GATT is up: greet. */
    void connected() {
      if (over) return;
      conn = new Conn(true, id, central);
      conn.dial = this; conn.central = central; central.link = conn.link;
      conns.add(conn);
      conn.link.start();
    }
    void up() { over = true; dials.remove(this); for (Result<Integer> r : results) r.ok(conn.number); next(); }
    /** The other side hung up in the middle of setting up: make room, otherwise the dial blocks all others until the time limit. */
    void refused() { central = null; conn = null; fail("unseen", "other side hung up"); }
    /** Error 133 and the like are everyday on Android: try again with a new client and a little randomness (in case both are dialling each other). */
    void lost(int status) {
      if (over) return;
      Trail.note("Radio", "dial " + tries + " failed: " + status);
      central = null; conn = null;
      if (tries < 4 && until - now() > 2_500) later(300 + random.nextInt(900), this::attempt); else fail("failed", "device unreachable (" + status + ")");
    }
    void fail(String code, String message) {
      if (over) return;
      Trail.note("Radio", "dial " + id.substring(0, 4) + " given up: " + message);
      over = true;
      boolean first = dials.peek() == this;
      dials.remove(this);
      if (conn != null) conn.link.close(message, true); else if (central != null) central.close(true);
      for (Result<Integer> r : results) r.fail(code, message);
      if (first) next();
    }
    private void next() { Dial d = dials.peek(); if (d != null) later(100, d::attempt); }
  }

  // ---- Connections ----

  static final long FAREWELL = 400; // how long the path stays open after hanging up, so that the goodbye arrives

  int psm() { return pipes == null ? 0 : pipes.psm; }

  /** New greeting on an unused incoming path. */
  Conn accept(Host.Peer peer) {
    int in = 0; for (Conn c : conns) if (!c.link.out) in++;
    if (id == null || in >= MAX_IN || conns.size() >= MAX_LINKS) return null;
    Conn c = new Conn(false, null, peer);
    c.peer = peer; peer.link = c.link; conns.add(c);
    return c;
  }
  boolean dialled(String address) {
    for (Conn c : conns) if (c.central != null && c.central.address().equals(address)) return true;
    for (Dial d : dials) if (d.central != null && d.central.address().equals(address)) return true;
    return false;
  }
  /** Fast path was accepted: its identification says which connection it belongs to. */
  void joined(Pipe pipe, byte[] first) {
    for (Conn c : conns) if (!c.link.out && !c.link.isFast() && c.link.joinedBy(first)) { c.adopt(pipe); return; }
    pipe.close();
  }

  private final Runnable ticking = () -> guard(this::tick);
  private void tick() {
    h.removeCallbacks(ticking);
    for (Conn c : new ArrayList<>(conns)) c.link.tick();
    boolean waiting = false;
    for (Conn c : conns) waiting |= c.link.waiting();
    if (!conns.isEmpty()) tickIn(waiting ? 500 : visible ? 1000 : 2000);
  }
  /** Someone is waiting for an answer: do not leave checking to the next one-second beat. */
  private void soon() { if (tickAt - now() > 500 || tickAt < now()) tickIn(500); } // do not postpone it, otherwise one would never come during constant sending
  private void tickIn(long ms) { h.removeCallbacks(ticking); tickAt = now() + ms; h.postDelayed(ticking, ms); }
  private long tickAt, waits;

  final class Conn implements Link.Owner {
    final int number = nextLink++;
    final String id;
    final Link link;
    boolean announced;
    Dial dial;
    Central central;
    Host.Peer peer;
    private Pipe pipe;
    private int pipeTries;

    Conn(boolean out, String id, org.accanto.link.Transport base) {
      this.id = id;
      byte[] nonce = new byte[8]; random.nextBytes(nonce);
      link = new Link(out, nonce, psm(), base, this, Radio.this::now);
      soon();
    }

    void adopt(Pipe p) { pipe = p; p.link = link; link.attachFast(p); }

    @Override public void up() {
      announced = true;
      stayAwake();
      Trail.note("Radio", "connection " + number + " is up, " + (link.out ? "dialled: " + id.substring(0, 4) : "accepted"));
      events.link(number, id, link.out);
      if (dial != null) dial.up(); else moveAd();
    }
    @Override public void frame(byte[] data) { stayAwake(); events.data(number, data); }
    @Override public void load(boolean heavy) {
      if (central == null) return;
      central.hurry(heavy);
      if (!heavy || pipe != null || pipeTries >= 2 || link.peerPsm() == 0) return;
      pipeTries++;
      pipe = Pipe.dial(Radio.this, central.device, link.peerPsm(), link.join(), p -> { if (link.isClosed()) p.close(); else adopt(p); });
    }
    void pipeGone(Pipe p) { if (pipe == p) pipe = null; }
    @Override public void closed(String reason) {
      Trail.note("Radio", "connection " + number + " closed: " + reason + " (" + link + ")");
      conns.remove(this);
      if (peer != null) peer.conn = null;
      later(link.silent() ? 50 : FAREWELL, () -> { if (pipe != null) pipe.close(); if (central != null) central.close(!announced); if (peer != null) peer.release(); });
      rouse();
      if (announced) events.closed(number, link.silent(), link.dismissed());
      if (link.dismissed()) later(250, seen::retell); // near.js only dials again if another signal comes after this
      if (dial != null) if (link.dismissed()) dial.refused(); else dial.lost(-1);
    }
  }

  /** Reports the end of a path to its connection. */
  void gone(Pipe p) { for (Conn c : conns) c.pipeGone(p); }

  static void shut(BluetoothSocket s) { try { s.close(); } catch (Exception ignored) { } }
  static void shut(BluetoothServerSocket s) { try { s.close(); } catch (Exception ignored) { } }
}
