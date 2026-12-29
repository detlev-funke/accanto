package org.accanto.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.bluetooth.BluetoothAdapter;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.MutableContextWrapper;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewRenderProcess;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Locale;
import org.json.JSONObject;

/** Das Dauerhafte der App, einmal je Prozess: WebView, Brücke, Funk. Fenster kommen und gehen. Alles auf dem Haupt-Thread. */
final class Shell {
  @SuppressLint("StaticFieldLeak") private static Shell only; // hält nur den App-Kontext
  static Shell get(Context c) { return only != null ? only : (only = new Shell(c.getApplicationContext())); }

  final Context app;
  final Radio radio;
  final Place place;
  final Speech speech;
  final Bridge bridge;
  final Nap nap;
  final Talk talk;
  final Update update;
  private final MutableContextWrapper context;
  private WebView web;
  private MainActivity window;
  private boolean loaded, visible;
  private String hash;
  private int top, bottom; // Ränder in CSS-Pixeln

  private Shell(Context app) {
    this.app = app;
    if (debug()) Trail.open(app);
    Trail.note("App", "Prozess startet, Version " + version() + ", Android " + Build.VERSION.SDK_INT + ", " + Build.MODEL + lastEnd());
    context = new MutableContextWrapper(app);
    Camera.tidy(app); Picked.tidy(app);
    nap = new Nap(this);
    talk = new Talk(this);
    update = new Update(app);
    bridge = new Bridge(this);
    radio = new Radio(app, bridge);
    place = new Place(app, bridge);
    speech = new Speech(app, bridge);
    WebView.setWebContentsDebuggingEnabled(debug());
    new Pulse(this);
    watchDevice();
    // Einen Service Worker braucht die App hier nicht (alles liegt im APK); er bekäme sonst eigene Netzanfragen
    ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) { return Assets.missing(); }
    });
  }

  boolean debug() { return (app.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0; }
  boolean isVisible() { return visible; }
  /** Warum der Prozess zuletzt endete */
  private String lastEnd() {
    if (Build.VERSION.SDK_INT < 30) return "";
    // Der Darsteller der WebView ist ein eigener Prozess mit eigenem Eintrag; gemeint ist die App selbst
    for (ApplicationExitInfo x : app.getSystemService(ActivityManager.class).getHistoricalProcessExitReasons(null, 0, 10)) if (app.getPackageName().equals(x.getProcessName()))
      return ", zuletzt beendet: Grund " + x.getReason() + (x.getReason() == ApplicationExitInfo.REASON_CRASH ? " ABSTURZ" : "") + " vor " + (System.currentTimeMillis() - x.getTimestamp()) / 1000 + " s (" + x.getDescription() + ")";
    return "";
  }
  /** Bildschirm und Tiefschlaf fürs Protokoll */
  private void watchDevice() {
    if (!debug()) return;
    IntentFilter f = new IntentFilter(Intent.ACTION_SCREEN_ON);
    f.addAction(Intent.ACTION_SCREEN_OFF); f.addAction(PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED); f.addAction(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED);
    app.registerReceiver(new BroadcastReceiver() {
      @Override public void onReceive(Context c, Intent i) {
        PowerManager p = app.getSystemService(PowerManager.class);
        Trail.note("Handy", "Bildschirm " + (p.isInteractive() ? "an" : "aus") + ", Tiefschlaf " + (p.isDeviceIdleMode() ? "ja" : "nein") + ", Stromsparen " + (p.isPowerSaveMode() ? "ja" : "nein"));
      }
    }, f);
  }
  String version() {
    try { return app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName; } catch (PackageManager.NameNotFoundException e) { return ""; }
  }

  // ---- WebView ----

  /** Lädt die Seite, falls noch keine da ist, und springt zum Fragment, falls eins angegeben ist. */
  void open(String fragment) {
    if (fragment != null) back = null;
    if (web != null) { if (fragment != null) go(fragment); return; }
    nap.awake();
    Trail.note("Seite", "wird geladen, " + (visible ? "sichtbar" : "im Hintergrund"));
    web = build();
    web.loadUrl(Assets.START + (fragment == null ? "" : "#" + fragment));
  }

  @SuppressLint("SetJavaScriptEnabled")
  private WebView build() {
    WebView w = new Page(context, bridge);
    WebSettings s = w.getSettings();
    s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setGeolocationEnabled(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setMediaPlaybackRequiresUserGesture(false);
    w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false); // auch unsichtbar nicht wegräumen
    w.setWebViewClient(new Pages(this)); w.setWebChromeClient(new Requests(this));
    w.addJavascriptInterface(bridge, "accantoNative");
    return w;
  }

  /** Eine unsichtbare Seite friert Chromium nach einer Minute ein, dann käme im Hintergrund nichts mehr an. Sie gilt ihm deshalb immer als sichtbar; ob jemand hinsieht, sagt ihr {@link Bridge#visible}. */
  private static final class Page extends WebView {
    private final Bridge bridge;
    Page(Context c, Bridge bridge) { super(c); this.bridge = bridge; }
    @Override public InputConnection onCreateInputConnection(EditorInfo info) { return Keyboard.wrap(super.onCreateInputConnection(info), info, getContext().getApplicationContext(), bridge); }
    @Override protected void onWindowVisibilityChanged(int v) { super.onWindowVisibilityChanged(VISIBLE); }
  }

  void script(String event) { run("window.accantoEvent&&window.accantoEvent(" + JSONObject.quote(event) + ")"); }
  private void run(String js) { if (web != null) web.evaluateJavascript(js, null); }
  void ask(String js, ValueCallback<String> then) { if (web != null) web.evaluateJavascript(js, then); }
  boolean isLoaded() { return web != null && loaded; }

  private void go(String fragment) { if (loaded) run("location.hash=" + JSONObject.quote("#" + fragment)); else hash = fragment; }

  private String back; // wo man war, als die Seite schlafen ging
  /** Beendet die Seite und gibt ihren Speicher frei. */
  void close(String path) {
    if (web == null) return;
    talk.set(false);
    WebView old = web;
    web = null; loaded = false; hash = null;
    if (back == null || !path.isEmpty()) back = path; // im Hintergrund geweckt und wieder eingeschlafen: der alte Ort gilt noch
    if (old.getParent() != null) ((ViewGroup) old.getParent()).removeView(old);
    WebViewRenderProcess worker = old.getWebViewRenderProcess();
    old.destroy();
    if (worker != null) worker.terminate(); // sonst läuft sein Prozess leer weiter
  }
  /** Es geht woandershin, etwa über eine Benachrichtigung. */
  void forget() { back = null; }
  boolean isOpen() { return web != null; }

  void insets(int top, int bottom) { this.top = top; this.bottom = bottom; applyInsets(); }
  /** Ältere WebViews melden in env(safe-area-inset-*) nur Kameralöcher, deshalb die Ränder selbst setzen (css/base.css). */
  void applyInsets() { run("(s=>{if(s){s.setProperty('--safe-t','" + top + "px');s.setProperty('--safe-b','" + bottom + "px')}})(document.documentElement&&document.documentElement.style)"); }

  void keepScreen(boolean on) { if (web != null) web.setKeepScreenOn(on); }

  /** Mit der Seite endet auch ihr Anruf. */
  void loading() { loaded = false; talk.set(false); }
  void loaded() {
    loaded = true; applyInsets();
    if (hash != null) { String h = hash; hash = null; go(h); }
  }
  /** Der Anzeigeprozess ist abgestürzt oder wurde beendet: neue WebView, neue Seite. */
  void restart() { if (web != null) { Trail.note("Seite", "steht still, wird neu geladen"); crashed(web); } }
  void crashed(WebView old) {
    if (old != web) return;
    Trail.note("Seite", "beendet, neue wird geladen");
    talk.set(false);
    web = null; loaded = false;
    if (old.getParent() != null) ((ViewGroup) old.getParent()).removeView(old);
    old.destroy();
    open(null);
    if (window != null) window.show(web);
  }

  /** Zurück: offenes Blatt schließen, sonst im Verlauf zurück, sonst App in den Hintergrund. */
  void back() {
    if (web == null || !loaded) { leave(); return; }
    web.evaluateJavascript("(()=>{const d=[...document.querySelectorAll('dialog[open]')].pop();if(!d||history.state?.viewer&&d.matches('.viewer'))return false;"
        + "if(d.dispatchEvent(new Event('cancel',{cancelable:true})))d.close();return true})()",
        r -> { if ("true".equals(r)) return; if (web != null && web.canGoBack()) web.goBack(); else leave(); });
  }
  private void leave() { if (window != null) window.moveTaskToBack(true); }

  /** Fremde Adressen öffnet das System; alles außer Web, Mail und Telefon wird verworfen. */
  void external(Uri u) {
    String scheme = String.valueOf(u.getScheme()).toLowerCase(Locale.ROOT), link = link(u);
    if (link != null) go(link);
    else if (ours(u) && start(browser(u))) return;
    else if (List.of("http", "https", "mailto").contains(scheme)) start(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
    else if ("tel".equals(scheme)) start(new Intent(Intent.ACTION_DIAL, u));
  }
  static boolean ours(Uri u) { return "https".equals(u.getScheme()) && "detlev-funke.github.io".equals(u.getHost()) && String.valueOf(u.getPath()).startsWith("/accanto/"); }
  /** Teil hinter # eines Links auf die öffentliche Web-App, sonst null. */
  static String link(Uri u) { return ours(u) ? u.getEncodedFragment() : null; }
  /** Die Web-App selbst. Diese Links nimmt auch Accanto an; der Wähler lässt nur zu, was jede Adresse öffnen kann. */
  private static Intent browser(Uri u) {
    Intent i = new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE);
    i.setSelector(new Intent(Intent.ACTION_VIEW, Uri.fromParts("https", "", null)).addCategory(Intent.CATEGORY_BROWSABLE)); return i;
  }
  boolean start(Intent i) {
    if (window == null) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    try { (window != null ? window : app).startActivity(i); return true; } catch (ActivityNotFoundException | SecurityException e) { return false; }
  }
  void share(String text) throws Bridge.Fail {
    if (!start(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))) throw new Bridge.Fail("failed", "Couldn’t share that");
  }
  void shareLog() throws Bridge.Fail { if (!start(LogFile.share(app))) throw new Bridge.Fail("failed", "Couldn’t share that"); }
  void look(String mode) { Memo.look(app, mode, window); }
  /** „Stopp“ in der Daueranzeige: Schläft die Seite, hört auch die Hülle auf zuzuhören. Beim nächsten Öffnen startet sie neu. */
  void stopped() {
    Trail.note("App", "Hintergrundbetrieb in der Daueranzeige gestoppt");
    Memo.stopped(app, true);
    if (web == null) { nap.awake(); radio.stop(null); } else bridge.stopped();
  }
  void due() { Trail.note("App", "Wecker: etwas Geplantes ist dran"); if (web == null) open(null); else bridge.due(); }
  void appSettings() { start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", app.getPackageName(), null))); }

  // ---- Fenster ----

  void attach(MainActivity a) {
    window = a;
    context.setBaseContext(a);
    a.show(web);
    // Hell/Dunkel liest die WebView aus dem Fenster, aber nur, wenn sich eine Einstellung ändert
    WebSettings s = web.getSettings();
    int size = s.getDefaultFixedFontSize();
    s.setDefaultFixedFontSize(size + 1); s.setDefaultFixedFontSize(size);
  }
  void detach(MainActivity a) {
    if (window != a) return;
    window = null;
    if (web != null && web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
    context.setBaseContext(app);
    if (a.isFinishing()) while (asked != null) answer(null);
  }
  void visible(boolean on) {
    if (visible == on) return;
    visible = on;
    Trail.note("App", on ? "sichtbar" : "im Hintergrund");
    if (on) {
      String b = back;
      if (web == null) open(null);
      if (window != null && web.getParent() == null) window.show(web); // auch wenn sie im Hintergrund aufgewacht ist: Dann war gerade kein Fenster da, in das sie gehört, und es bliebe schwarz
      back = null;
      if (b != null && !b.isEmpty()) go(b); // erst die Übersicht, dann der Chat: So führt Zurück dorthin
    }
    radio.visible(on);
    place.visible(on);
    bridge.visible(on);
  }

  // ---- Rückfragen an den Nutzer, eine nach der anderen ----

  interface Then<T> { void run(T value); }
  private static final class Question {
    final String[] rights; final Intent intent; final Then<Intent> then;
    Question(String[] rights, Intent intent, Then<Intent> then) { this.rights = rights; this.intent = intent; this.then = then; }
  }
  private final ArrayDeque<Question> questions = new ArrayDeque<>();
  private Question asked;

  private boolean granted(String[] rights) { for (String r : rights) if (app.checkSelfPermission(r) != PackageManager.PERMISSION_GRANTED) return false; return true; }
  /** Holt Rechte ein; antwortet sofort, wenn alle da sind. */
  void ask(String[] rights, Then<Boolean> then) { if (granted(rights)) then.run(true); else queue(new Question(rights, null, x -> then.run(granted(rights)))); }
  /** Öffnet ein fremdes Fenster; das Ergebnis ist null bei Abbruch. */
  void launch(Intent i, Then<Intent> then) { queue(new Question(null, i, then)); }

  private void queue(Question q) {
    if (window == null) { q.then.run(null); return; }
    questions.add(q);
    if (asked == null) next();
  }
  private void next() {
    asked = questions.poll();
    if (asked == null) return;
    if (window == null) { answer(null); return; }
    if (asked.rights != null) { window.requestPermissions(asked.rights, 1); return; }
    try { window.startActivityForResult(asked.intent, 2); } catch (ActivityNotFoundException | SecurityException e) { answer(null); }
  }
  void answer(Intent data) {
    Question q = asked;
    if (q == null) return;
    q.then.run(data); // darf neue Fragen anhängen
    if (asked == q) next();
  }

  void permitRadio(Radio.Result<Object> r) {
    if (radio.state().equals("unsupported")) { radioAnswer(r); return; }
    ask(Radio.permissions(), ok -> {
      radio.refresh();
      if (!ok) radioAnswer(r);
      else if (radio.bluetoothOn()) locate(r);
      else launch(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), x -> locate(r));
    });
  }
  private void locate(Radio.Result<Object> r) {
    if (radio.bluetoothOn() && !radio.located()) launch(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS), x -> radioAnswer(r)); else radioAnswer(r);
  }
  private void radioAnswer(Radio.Result<Object> r) { radio.refresh(); r.ok(Bridge.json("radio", radio.state(), "blocked", blocked(Radio.permissions()))); }

  void startPlace(boolean rough, int pace, boolean fine, Radio.Result<Object> r) {
    place.start(rough, pace, fine);
    if (place.permitted()) place(r); else queue(new Question(rough ? Place.ROUGH : Place.RIGHTS, null, x -> place(r)));
  }
  private void place(Radio.Result<Object> r) {
    boolean ok = place.permitted();
    place.again();
    if (ok && !place.on()) { r.fail("off", "Your location is turned off. Turn it on in your device settings."); return; }
    r.ok(Bridge.json("ok", ok, "blocked", !ok && blocked(Place.ROUGH)));
  }

  void startSpeech(String job, String lang, Radio.Result<Object> r) {
    speech.want(job);
    ask(Speech.RIGHTS, ok -> { if (ok) speech.start(job, lang, r); else r.fail("mic", "Accanto isn’t allowed to use your microphone. Allow it in your phone’s settings."); });
  }

  void permitNotes(Radio.Result<Object> r) {
    String[] rights = Build.VERSION.SDK_INT >= 33 ? new String[]{Manifest.permission.POST_NOTIFICATIONS} : new String[0];
    ask(rights, ok -> r.ok(Bridge.json("granted", ok, "blocked", blocked(rights))));
  }
  /** Endgültig abgelehnt: Android fragt nicht mehr, nur noch die Einstellungen helfen. */
  private boolean blocked(String[] rights) {
    if (window != null) for (String x : rights) if (app.checkSelfPermission(x) != PackageManager.PERMISSION_GRANTED && !window.shouldShowRequestPermissionRationale(x)) return true;
    return false;
  }
}
