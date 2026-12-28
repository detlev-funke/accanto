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
 * Bluetooth-Funk: werben, suchen, anwählen, annehmen. Alles läuft auf einem eigenen Thread, Rückrufe des Systems werden dorthin
 * umgeleitet. {@link #converge} stellt immer wieder den gewünschten Zustand her, egal was dazwischenkam.
 */
@SuppressLint("MissingPermission") // geprüft in state(); entzogene Rechte fängt guard() ab
final class Radio {
  static final UUID SERVICE = Beacon.SERVICE, CHANNEL = UUID.fromString("b503b529-0113-4355-9fa6-e4dfa9f5a186"),
      CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb"); // letztere vom Standard vorgegeben
  static final String TAG = "AccantoFunk";
  private static final int MAX_LINKS = 6, MAX_IN = 4, ID_LENGTH = 6;
  private static final long DIAL_TIME = 14_500, SCAN_RENEW = 9 * 60_000, PARK = 20_000, CONVERGE_EVERY = 10_000, CALM_EVERY = 60_000, ROUSED = 60_000, BATCH = 10_000, RARELY = 30_000;

  interface Events {
    void radio(String state);
    /** Es gibt wieder Internet */
    void net();
    /** @param fresh Seit einigen Minuten nicht gesehen */
    void seen(String id, int rssi, boolean fresh);
    void link(int link, String id, boolean out);
    void data(int link, byte[] data);
    /** @param silent Nur wir haben es gemerkt; drüben gilt die Verbindung vermutlich noch */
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

  private volatile String id; // gesetzt = Funk gewünscht
  private String told;
  private boolean visible;
  private Host host;
  private Pipe.Listener pipes;
  private final List<Ad> ads = new ArrayList<>(); // letzte = gewünschte
  private Scan scan, parked; // geparkt: beendet, läuft aber für einen schnellen Neustart noch kurz weiter, denn Android erlaubt nur fünf Starts in 30 s
  private long scanPause, quietUntil, eagerUntil;
  private boolean burning; // am Lagerfeuer
  private boolean napping; // die Seite schläft
  private boolean deaf; // Die Seite schläft und wartet auf niemanden: nur werben, nicht suchen. Jede Suche weckt das Handy alle paar Sekunden
  final List<Conn> conns = new ArrayList<>();
  private final ArrayDeque<Dial> dials = new ArrayDeque<>(); // vorderste wählt gerade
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
        if (WifiManager.WIFI_STATE_CHANGED_ACTION.equals(i.getAction())) { guard(() -> shaken("WLAN " + i.getIntExtra(WifiManager.EXTRA_WIFI_STATE, -1))); return; }
        guard(() -> { if (!on()) { parked = null; down("Bluetooth ist aus."); } converge(); });
      }
    }, f, null, h);
    context.getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(new ConnectivityManager.NetworkCallback() {
      @Override public void onAvailable(Network n) { guard(() -> { events.net(); shaken("Netz da"); }); }
      @Override public void onLost(Network n) { Trail.note("Netz", "weg"); guard(() -> shaken("Netz weg")); }
    }, h);
  }

  long now() { return SystemClock.uptimeMillis(); } // steht im Tiefschlaf still: Schlafen ist keine Funkstille
  void post(Task t) { h.post(() -> guard(t)); }
  void later(long ms, Task t) { h.postDelayed(() -> guard(t), ms); }

  /** Entzogene Rechte und abgeschaltetes Bluetooth werfen aus fast jedem Aufruf. */
  void guard(Task t) {
    try { t.run(); } catch (Exception e) {
      Trail.note("Funk", "Funkaufruf abgelehnt: " + e.getClass().getSimpleName());
      if (!ready()) down("Der Funk ist nicht mehr erlaubt oder aus.");
      report();
    }
  }

  // ---- Zustand ----

  static String[] permissions() {
    return Build.VERSION.SDK_INT >= 31 ? new String[]{Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_ADVERTISE, Manifest.permission.BLUETOOTH_CONNECT}
        : new String[]{Manifest.permission.ACCESS_FINE_LOCATION};
  }
  private boolean permitted() {
    for (String p : permissions()) if (context.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
    return true;
  }
  /** Bis Android 11 liefert die Suche nur bei eingeschaltetem Standort etwas. */
  boolean located() { return Build.VERSION.SDK_INT >= 31 || context.getSystemService(LocationManager.class).isLocationEnabled(); }
  boolean bluetoothOn() { return adapter != null && adapter.isEnabled(); }
  private boolean on() { return bluetoothOn() && located(); }
  private boolean ready() { return adapter != null && permitted() && on(); }
  String state() { return adapter == null ? "unsupported" : !permitted() ? "denied" : !on() ? "off" : id == null ? "ready" : "running"; }
  void report() { String s = state(); if (!s.equals(told)) { told = s; events.radio(s); } }

  /** Kurz genug, dass das Handy zwischen zwei Nachrichten schlafen kann. */
  void stayAwake() { wake.acquire(visible ? 10_000 : 5_000); }

  /** Schaltet das WLAN um, verstummt auf manchen Handys (S20, S24) die Senderichtung bestehender Verbindungen. Deshalb mehrmals nachfragen, bis sich der Funk beruhigt hat. */
  private void shaken(String why) {
    if (conns.isEmpty()) return;
    Trail.note("Funk", why + ", prüfe " + conns.size() + " Verbindungen");
    for (long ms : new long[]{200, 2_000, 4_500}) later(ms, () -> {
      if (conns.isEmpty()) return;
      stayAwake();
      for (Conn c : new ArrayList<>(conns)) c.link.probe();
      soon();
    });
  }

  /** Einzelne Pakete im Protokoll: adb shell setprop log.tag.AccantoFunk VERBOSE */
  static void trace(String who, String what) { if (Log.isLoggable(TAG, Log.VERBOSE)) Log.v(TAG, who + " " + what); }

  // ---- Aufrufe von außen (beliebiger Thread) ----

  void start(String newId, Result<String> r) { post(() -> { id = newId; seen.retell(); r.ok(state()); eagerUntil = now() + ROUSED; converge(); }); }
  void rotate(String newId, Result<String> r) {
    post(() -> { if (id == null) { r.fail("stopped", "Der Funk läuft nicht."); return; } id = newId; r.ok(state()); converge(); });
  }
  /** Die Seite schläft: Kennung selbst wechseln, sonst wäre das Handy verfolgbar. */
  void turn() { post(() -> { if (id == null) return; byte[] b = new byte[ID_LENGTH]; random.nextBytes(b); id = Hex.encode(b); converge(); }); }
  /** Die Seite schläft. search: Für jemanden wartet etwas, also weiter suchen, aber gemächlich. */
  void asleep(boolean search) { rest(true, !search); }
  void awake() { rest(false, false); }
  private void rest(boolean nap, boolean mute) { post(() -> { if (napping == nap && deaf == mute) return; napping = nap; deaf = mute; if (id != null) converge(); }); }
  void eager(boolean on) { post(() -> { burning = on; if (id != null) converge(); }); }
  /** Oft senden und ständig suchen? Sonst sparsam: seltener senden, in Schüben suchen, Treffer gesammelt abholen. */
  private boolean eager() { return visible || burning || !dials.isEmpty() || now() < eagerUntil; }
  /** Es tut sich etwas: eine Weile wieder schnell sein. */
  private void rouse() { boolean calm = !eager(); eagerUntil = now() + ROUSED; if (calm && id != null) converge(); }
  void stop(Runnable done) { post(() -> { id = null; burning = false; park(); down("Der Funk wurde beendet."); report(); if (done != null) done.run(); }); }
  void visible(boolean on) { post(() -> { visible = on; seen.calm = !on; eagerUntil = now() + ROUSED; if (id != null) later(3_000, this::converge); }); }
  void refresh() { post(this::converge); }

  void connect(String target, Result<Integer> r) {
    post(() -> {
      if (id == null || !ready()) { r.fail("stopped", "Der Funk läuft nicht."); return; }
      for (Conn c : conns) if (target.equals(c.id) && c.announced) { r.ok(c.number); return; }
      for (Dial d : dials) if (target.equals(d.id)) { d.results.add(r); return; }
      if (seen.device(target, now()) == null) { r.fail("unseen", "Das Gerät ist gerade nicht in der Nähe."); return; }
      if (conns.size() + dials.size() >= MAX_LINKS) { r.fail("full", "Es sind schon zu viele Verbindungen offen."); return; }
      wake.acquire(DIAL_TIME); rouse();
      Dial d = new Dial(target); d.results.add(r); dials.add(d);
      if (dials.size() == 1) d.attempt(); else dials.peek().letPass();
    });
  }
  void send(int link, byte[] data, Result<Object> r) {
    post(() -> {
      Conn c = find(link);
      if (c == null) { r.fail("closed", "Die Verbindung ist zu."); return; }
      stayAwake(); soon();
      c.link.send(data, e -> { if (e == null) r.ok(null); else r.fail(c.link.isClosed() ? "closed" : "refused", e); });
    });
  }
  void close(int link, Runnable done) { post(() -> { Conn c = find(link); if (c != null) c.link.close("Die Verbindung wurde beendet.", true); done.run(); }); }

  private Conn find(int number) { for (Conn c : conns) if (c.announced && c.number == number) return c; return null; }

  // ---- Soll-Zustand herstellen ----

  private final Runnable converging = () -> guard(this::converge);

  private void converge() {
    h.removeCallbacks(converging);
    report();
    if (id == null) return;
    h.postDelayed(converging, eager() ? CONVERGE_EVERY : CALM_EVERY);
    if (!ready()) { down("Der Funk ist aus."); return; }
    if (now() < quietUntil) { h.removeCallbacks(converging); h.postDelayed(converging, quietUntil - now()); return; }
    if (host == null || host.failed()) { if (host != null) host.close(); host = new Host(this, context); }
    if (pipes == null || pipes.dead) pipes = Pipe.listen(this, adapter);
    if (host.ready) advertise();
    scan();
  }
  void hostReady() { converge(); }
  /** Neue Funkadresse unter derselben Kennung. Android legt eine Anwahl an eine schon benutzte Adresse auf die alte Verbindung, auch wenn die tot ist. */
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

  // ---- Werben ----

  private void advertise() {
    Ad last = ads.isEmpty() ? null : ads.get(ads.size() - 1);
    if (last != null && last.id.equals(id) && last.eager == eager() && (last.live || now() - last.since < CONVERGE_EVERY)) return;
    if (last != null && !last.live) last.stop(); // hängengeblieben oder schon überholt
    new Ad(id).start();
  }

  /** Jede Werbung hat ihren eigenen Rückruf und damit eine eigene zufällige Geräteadresse. Die alte endet erst, wenn die neue läuft. */
  private final class Ad extends AdvertiseCallback {
    final String id; final long since = now(); final boolean eager = eager();
    boolean live;
    Ad(String id) { this.id = id; }

    void start() {
      BluetoothLeAdvertiser a = adapter.getBluetoothLeAdvertiser();
      if (a == null) return;
      ads.add(this);
      // 3 (Flags) + 2 + 16 (UUID) + 6 (Kennung) = 27 von 31 Byte; Kennung als Service-Daten, kein Name.
      // Die Scan-Antwort nennt dieselbe Kennung als UUID (18 Byte), denn darauf sucht das iPhone
      a.startAdvertising(new AdvertiseSettings.Builder().setAdvertiseMode(eager ? AdvertiseSettings.ADVERTISE_MODE_BALANCED : AdvertiseSettings.ADVERTISE_MODE_LOW_POWER)
              .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH).setConnectable(true).setTimeout(0).build(),
          new AdvertiseData.Builder().setIncludeDeviceName(false).setIncludeTxPowerLevel(false).addServiceData(new ParcelUuid(SERVICE), Hex.decode(id)).build(),
          new AdvertiseData.Builder().setIncludeDeviceName(false).setIncludeTxPowerLevel(false).addServiceUuid(new ParcelUuid(Beacon.uuid(id))).build(), this);
    }
    void stop() {
      ads.remove(this);
      BluetoothLeAdvertiser a = adapter.getBluetoothLeAdvertiser();
      if (a != null) try { a.stopAdvertising(this); } catch (RuntimeException e) { Trail.note("Funk", "Werbung ließ sich nicht beenden"); }
    }
    @Override public void onStartSuccess(AdvertiseSettings s) {
      post(() -> {
        if (!ads.contains(this)) { stop(); return; }
        live = true;
        Trail.note("Funk", "wirbt als " + id.substring(0, 4) + (eager ? ", schnell" : ", sparsam") + ", nach " + (now() - since) + " ms");
        for (Ad a : new ArrayList<>(ads.subList(0, ads.indexOf(this)))) a.stop();
      });
    }
    @Override public void onStartFailure(int code) {
      post(() -> {
        Trail.note("Funk", "Werbung abgelehnt: " + code + ", laufend " + ads.size());
        boolean wanted = ads.contains(this), others = ads.size() > 1;
        stop();
        if (!wanted || !others) return; // converge versucht es in 10 s wieder
        for (Ad a : new ArrayList<>(ads)) a.stop(); // kein Platz für zwei: alte weg, dann neu
        later(200, Radio.this::converge);
      });
    }
  }

  // ---- Suchen ----

  private void park() {
    if (scan == null) return;
    unpark();
    Scan s = parked = scan; scan = null;
    later(PARK, () -> { if (parked == s) unpark(); });
  }
  private void unpark() { if (parked != null) { parked.stop(); parked = null; } }

  private void scan() {
    if (deaf) { if (scan != null) Trail.note("Funk", "Suche ruht"); park(); return; }
    int mode = visible ? ScanSettings.SCAN_MODE_BALANCED : ScanSettings.SCAN_MODE_LOW_POWER;
    long now = now();
    long batch = eager() || !adapter.isOffloadedScanBatchingSupported() || !adapter.isOffloadedFilteringSupported() ? 0 : napping ? RARELY : BATCH;
    if (scan == null && parked != null && parked.mode == mode && parked.batch == batch) { scan = parked; parked = null; }
    unpark();
    if (scan != null && scan.mode == mode && scan.batch == batch && now - scan.since < SCAN_RENEW) return; // Android stuft Dauersuchen herab: vorher erneuern
    long wait = Math.max(scans.delay(now), scanPause - now);
    if (wait > 0) { h.removeCallbacks(converging); h.postDelayed(converging, Math.min(wait, CONVERGE_EVERY)); return; }
    BluetoothLeScanner s = adapter.getBluetoothLeScanner();
    if (s == null) return;
    if (scan != null) scan.stop();
    scans.take(now);
    Scan next = new Scan(mode, batch);
    Trail.note("Funk", "Suche startet, Stufe " + mode + (batch > 0 ? ", gesammelt alle " + batch / 1000 + " s" : ""));
    scan = next;
    try {
      // Mit Filter läuft die Suche auch bei ausgeschaltetem Bildschirm weiter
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
      if (s != null) try { s.stopScan(this); } catch (RuntimeException e) { Trail.note("Funk", "Suche ließ sich nicht beenden"); }
    }
    @Override public void onBatchScanResults(List<ScanResult> list) { for (ScanResult r : list) onScanResult(0, r); }
    @Override public void onScanResult(int type, ScanResult r) {
      String who = read(r.getScanRecord());
      if (who == null) return;
      post(() -> {
        if (scan != this || who.equals(id)) return;
        long at = Math.min(now(), now() - Math.max(0, SystemClock.elapsedRealtimeNanos() - r.getTimestampNanos()) / 1_000_000); // gesammelt gemeldet: schon etwas her
        boolean fresh = seen.isNew(who, now()), tell = seen.hit(who, r.getDevice(), at);
        Dial d = dials.peek();
        if (d != null && d.id.equals(who)) d.moved(r.getDevice()); else if (d != null) d.letPass();
        if (fresh) Trail.note("Funk", "neu gesehen: " + who.substring(0, 4) + ", " + r.getRssi() + " dBm");
        if (tell) events.seen(who, r.getRssi(), fresh);
      });
    }
    /** Kennung aus den Service-Daten (Android) oder aus der Dienst-UUID (iPhone). */
    private static String read(ScanRecord record) {
      if (record == null) return null;
      byte[] data = record.getServiceData(new ParcelUuid(SERVICE));
      if (data != null) return data.length == ID_LENGTH ? Hex.encode(data) : null;
      if (record.getServiceUuids() != null) for (ParcelUuid u : record.getServiceUuids()) { String id = Beacon.id(u.getUuid()); if (id != null) return id; }
      return null;
    }
    @Override public void onScanFailed(int code) {
      post(() -> {
        Trail.note("Funk", "Suche abgelehnt: " + code);
        if (scan != this || code == SCAN_FAILED_ALREADY_STARTED) return;
        scan = null;
        scanPause = now() + (code == 6 ? 30_000 : 10_000); // 6 = zu oft gestartet
      });
    }
  }

  // ---- Anwählen ----

  /** Ein Anwahlversuch mit Wiederholungen. Nur einer zur Zeit: Android verträgt keine gleichzeitigen Verbindungsaufbauten. */
  final class Dial {
    final String id; private long until; // die Frist läuft erst, wenn die Anwahl an der Reihe ist
    final List<Result<Integer>> results = new ArrayList<>();
    private Central central;
    private Conn conn;
    private int tries; private long triedAt, waiting; // waiting: Nummer des Wartens auf ein frisches Signal, 0 = keins
    private boolean over;
    Dial(String id) { this.id = id; }

    void attempt() {
      if (over || dials.peek() != this || central != null || waiting != 0) return;
      if (until == 0) { until = now() + DIAL_TIME; later(DIAL_TIME, () -> fail("timeout", "Das Gerät antwortet nicht.")); }
      if (fresh()) { call(); return; }
      // Die gemerkte Adresse kann tot sein. Nach einem Fehlschlag oder wenn sie alt ist, erst das nächste Signal abwarten.
      long turn = waiting = ++waits;
      later(tries > 0 ? 4_500 : 2_500, () -> {
        if (waiting != turn) return;
        waiting = 0;
        if (tries == 0) { call(); return; }
        seen.forget(id); // wirbt nicht mehr: Platz machen, beim nächsten Signal geht es sofort weiter
        fail("unseen", "Das Gerät ist nicht mehr in der Nähe.");
      });
      letPass();
    }
    /** Seit dem letzten Versuch gesehen */
    private boolean fresh() { long at = seen.at(id); return tries > 0 ? at > triedAt : now() - at <= 3_000; }
    /** Wer nur wartet, lässt jemanden vor, der gerade sendet: Nach Aus und An ist die alte Kennung tot und die neue schon da. */
    void letPass() {
      // Auch eine laufende Anwahl weicht, wenn ihr Ziel verstummt ist, während andere noch senden
      long since = now() - triedAt;
      boolean mute = waiting == 0 && central != null && central.connecting() && since >= 1_300 && seen.at(id) <= triedAt;
      if (waiting == 0 && !mute) return;
      for (Dial d : dials) if (d != this && d.fresh() && (!mute || seen.at(d.id) > triedAt)) {
        if (mute) { Central old = central; central = null; old.close(true); }
        Trail.note("Funk", "Anwahl " + id.substring(0, 4) + " lässt " + d.id.substring(0, 4) + " vor");
        waiting = 0;
        dials.remove(this); dials.remove(d); dials.addFirst(d); dials.addLast(this);
        d.attempt();
        return;
      }
    }
    private void call() {
      if (over) return;
      BluetoothDevice d = seen.device(id, now());
      if (d == null) { fail("unseen", "Das Gerät ist nicht mehr in der Nähe."); return; }
      tries++; triedAt = Radio.this.now();
      Trail.note("Funk", "Anwahl " + tries + " an " + id.substring(0, 4) + ", Signal vor " + (triedAt - seen.at(id)) + " ms");
      central = new Central(Radio.this, d, this);
      central.open(tries < 3 ? 2_500 : 4_000);
    }
    /** Gerade gesehen. Wirbt es inzwischen unter neuer Adresse, nimmt die alte niemand mehr an. */
    void moved(BluetoothDevice now) {
      if (waiting != 0) { waiting = 0; call(); return; }
      if (over || central == null || !central.connecting() || Radio.this.now() - triedAt < 800 || central.address().equals(now.getAddress())) return;
      Trail.note("Funk", "Anwahl " + tries + ": neue Adresse");
      Central old = central; central = null; old.close(true);
      later(50, this::attempt);
    }
    /** GATT steht: begrüßen. */
    void connected() {
      if (over) return;
      conn = new Conn(true, id, central);
      conn.dial = this; conn.central = central; central.link = conn.link;
      conns.add(conn);
      conn.link.start();
    }
    void up() { over = true; dials.remove(this); for (Result<Integer> r : results) r.ok(conn.number); next(); }
    /** Drüben wurde mitten im Aufbau aufgelegt: Platz machen, sonst blockiert die Anwahl bis zur Frist alle anderen. */
    void refused() { central = null; conn = null; fail("unseen", "Die Gegenseite hat aufgelegt."); }
    /** Fehler 133 & Co. sind bei Android alltäglich: mit neuem Client und etwas Zufall (falls beide einander anwählen) noch einmal. */
    void lost(int status) {
      if (over) return;
      Trail.note("Funk", "Anwahl " + tries + " gescheitert: " + status);
      central = null; conn = null;
      if (tries < 4 && until - now() > 2_500) later(300 + random.nextInt(900), this::attempt); else fail("failed", "Das Gerät ist nicht erreichbar (" + status + ").");
    }
    void fail(String code, String message) {
      if (over) return;
      Trail.note("Funk", "Anwahl " + id.substring(0, 4) + " aufgegeben: " + message);
      over = true;
      boolean first = dials.peek() == this;
      dials.remove(this);
      if (conn != null) conn.link.close(message, true); else if (central != null) central.close(true);
      for (Result<Integer> r : results) r.fail(code, message);
      if (first) next();
    }
    private void next() { Dial d = dials.peek(); if (d != null) later(100, d::attempt); }
  }

  // ---- Verbindungen ----

  static final long FAREWELL = 400; // so lange bleibt der Weg nach dem Auflegen offen, damit der Abschied ankommt

  int psm() { return pipes == null ? 0 : pipes.psm; }

  /** Neue Begrüßung auf einem unbenutzten eingehenden Weg. */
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
  /** Schneller Weg wurde angenommen: Der Ausweis sagt, zu welcher Verbindung er gehört. */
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
  /** Jemand wartet auf Antwort: nicht erst beim nächsten Sekundentakt nachsehen. */
  private void soon() { if (tickAt - now() > 500 || tickAt < now()) tickIn(500); } // nicht hinausschieben, sonst käme bei dauerndem Senden nie einer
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
      Trail.note("Funk", "Verbindung " + number + " steht, " + (link.out ? "angewählt: " + id.substring(0, 4) : "angenommen"));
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
      Trail.note("Funk", "Verbindung " + number + " zu: " + reason + " (" + link + ")");
      conns.remove(this);
      if (peer != null) peer.conn = null;
      later(link.silent() ? 50 : FAREWELL, () -> { if (pipe != null) pipe.close(); if (central != null) central.close(!announced); if (peer != null) peer.release(); });
      rouse();
      if (announced) events.closed(number, link.silent(), link.dismissed());
      if (link.dismissed()) later(250, seen::retell); // near.js wählt erst wieder, wenn danach noch ein Signal kommt
      if (dial != null) if (link.dismissed()) dial.refused(); else dial.lost(-1);
    }
  }

  /** Meldet das Ende eines Weges an seine Verbindung. */
  void gone(Pipe p) { for (Conn c : conns) c.pipeGone(p); }

  static void shut(BluetoothSocket s) { try { s.close(); } catch (Exception ignored) { } }
  static void shut(BluetoothServerSocket s) { try { s.close(); } catch (Exception ignored) { } }
}
