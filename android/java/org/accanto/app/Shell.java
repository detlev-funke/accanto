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

/** The lasting part of the app, once per process: WebView, bridge, Bluetooth. Windows come and go. Everything on the main thread. */
final class Shell {
  @SuppressLint("StaticFieldLeak") private static Shell only; // only holds the app context
  static Shell get(Context c) { return only != null ? only : (only = new Shell(c.getApplicationContext())); }

  final Context app;
  final Radio radio;
  final Place place;
  final Speech speech;
  final Tongue tongue;
  final Bridge bridge;
  final Nap nap;
  final Talk talk;
  final Earpiece earpiece;
  final Update update;
  final Small small;
  private final MutableContextWrapper context;
  private WebView web;
  private MainActivity window;
  private boolean loaded, visible, tiny;
  private String hash;
  private int top, bottom; // insets in CSS pixels

  private Shell(Context app) {
    this.app = app;
    if (debug()) Trail.open(app);
    Trail.note("App", "process starts, version " + version() + ", Android " + Build.VERSION.SDK_INT + ", " + Build.MODEL + lastEnd());
    new Thread(() -> Handed.tidy(app)).start();
    context = new MutableContextWrapper(app);
    Camera.tidy(app); Picked.tidy(app);
    nap = new Nap(this);
    talk = new Talk(this);
    update = new Update(app);
    small = new Small(this);
    bridge = new Bridge(this);
    earpiece = new Earpiece(this, bridge);
    radio = new Radio(app, bridge);
    place = new Place(app, bridge);
    speech = new Speech(app, bridge);
    tongue = new Tongue(app);
    WebView.setWebContentsDebuggingEnabled(debug());
    new Pulse(this);
    watchDevice();
    // The app needs no service worker here (everything is in the APK); it would otherwise get network requests of its own
    ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) { return Assets.missing(); }
    });
  }

  boolean debug() { return (app.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0; }
  boolean isVisible() { return visible; }
  /** Why the process last ended */
  private String lastEnd() {
    if (Build.VERSION.SDK_INT < 30) return "";
    // The WebView's renderer is a separate process with its own entry; what is meant is the app itself
    for (ApplicationExitInfo x : app.getSystemService(ActivityManager.class).getHistoricalProcessExitReasons(null, 0, 10)) if (app.getPackageName().equals(x.getProcessName()))
      return ", last ended: reason " + x.getReason() + (x.getReason() == ApplicationExitInfo.REASON_CRASH ? " CRASH" : "") + ", ago: " + (System.currentTimeMillis() - x.getTimestamp()) / 1000 + " s (" + x.getDescription() + ")";
    return "";
  }
  /** Screen and deep sleep for the log */
  private void watchDevice() {
    if (!debug()) return;
    IntentFilter f = new IntentFilter(Intent.ACTION_SCREEN_ON);
    f.addAction(Intent.ACTION_SCREEN_OFF); f.addAction(PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED); f.addAction(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED);
    app.registerReceiver(new BroadcastReceiver() {
      @Override public void onReceive(Context c, Intent i) {
        PowerManager p = app.getSystemService(PowerManager.class);
        Trail.note("Phone", "screen " + (p.isInteractive() ? "on" : "off") + ", deep sleep " + (p.isDeviceIdleMode() ? "yes" : "no") + ", power saving " + (p.isPowerSaveMode() ? "yes" : "no"));
      }
    }, f);
  }
  String version() {
    try { return app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName; } catch (PackageManager.NameNotFoundException e) { return ""; }
  }

  // ---- WebView ----

  /** Loads the page if there is none yet, and jumps to the fragment if one is given. */
  void open(String fragment) {
    if (fragment != null) back = null;
    if (web != null) { if (fragment != null) go(fragment); return; }
    nap.awake();
    Trail.note("Page", "loading, " + (visible ? "visible" : "in the background"));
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
    w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false); // do not clear away even when invisible
    w.setWebViewClient(new Pages(this)); w.setWebChromeClient(new Requests(this));
    w.addJavascriptInterface(bridge, "accantoNative");
    return w;
  }

  /** Chromium freezes an invisible page after a minute, then nothing would arrive in the background any more. So it always counts as visible to Chromium; {@link Bridge#visible} tells it whether anyone is looking. */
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

  private String back; // where one was when the page went to sleep
  /** Ends the page and frees its memory. */
  void close(String path) {
    if (web == null) return;
    earpiece.off(); talk.set(false);
    WebView old = web;
    web = null; loaded = false; hash = null;
    if (back == null || !path.isEmpty()) back = path; // woken in the background and gone back to sleep: the old place still applies
    if (old.getParent() != null) ((ViewGroup) old.getParent()).removeView(old);
    WebViewRenderProcess worker = old.getWebViewRenderProcess();
    old.destroy();
    if (worker != null) worker.terminate(); // otherwise its process keeps running empty
  }
  /** Going somewhere else, for example via a notification. */
  void forget() { back = null; }
  boolean isOpen() { return web != null; }

  void insets(int top, int bottom) { this.top = top; this.bottom = bottom; applyInsets(); }
  /** Older WebViews only report camera cutouts in env(safe-area-inset-*), so set the insets ourselves (css/base.css). */
  void applyInsets() { run("(s=>{if(s){s.setProperty('--safe-t','" + top + "px');s.setProperty('--safe-b','" + bottom + "px')}})(document.documentElement&&document.documentElement.style)"); }

  void keepScreen(boolean on) { if (web != null) web.setKeepScreenOn(on); }

  /** When the page ends, so does its call. */
  void loading() { loaded = false; earpiece.off(); talk.set(false); small.wish(window, false, 0, 0, false, "", ""); }
  void loaded() {
    loaded = true; applyInsets();
    if (hash != null) { String h = hash; hash = null; go(h); }
  }
  /** The render process has crashed or was ended: new WebView, new page. */
  void restart() { if (web != null) { Trail.note("Page", "stands still, reloading"); crashed(web); } }
  void crashed(WebView old) {
    if (old != web) return;
    Trail.note("Page", "ended, loading a new one");
    earpiece.off(); talk.set(false);
    web = null; loaded = false;
    if (old.getParent() != null) ((ViewGroup) old.getParent()).removeView(old);
    old.destroy();
    open(null);
    if (window != null) window.show(web);
  }

  /** Back: close an open sheet (data-under: lies below the app lock, see lock.js), otherwise go back in the history, otherwise send the app to the background. */
  void back() {
    if (web == null || !loaded) { leave(); return; }
    web.evaluateJavascript("(()=>{const d=[...document.querySelectorAll('dialog[open]:not([data-under])')].pop();if(!d||history.state?.viewer&&d.matches('.viewer')){"
        + "if(!history.state?.inside)return false;history.back();return true}" // from the page: WebView skips entries nobody has touched yet
        + "if(d.dispatchEvent(new Event('cancel',{cancelable:true})))d.close();return true})()",
        r -> { if ("true".equals(r)) return; if (web != null && web.canGoBack()) web.goBack(); else leave(); });
  }
  void leave() { if (window != null && !small.enter(window)) window.moveTaskToBack(true); }

  /** The system opens external addresses; everything except web, mail and phone is discarded. */
  void external(Uri u) {
    String scheme = String.valueOf(u.getScheme()).toLowerCase(Locale.ROOT), link = link(u);
    if (link != null) go(link);
    else if (ours(u) && start(browser(u))) return;
    else if (List.of("http", "https", "mailto").contains(scheme)) start(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
    else if ("tel".equals(scheme)) start(new Intent(Intent.ACTION_DIAL, u));
  }
  static boolean ours(Uri u) { return "https".equals(u.getScheme()) && "detlev-funke.github.io".equals(u.getHost()) && String.valueOf(u.getPath()).startsWith("/accanto/"); }
  /** Part after the # of a link to the public web app, otherwise null. */
  static String link(Uri u) { return ours(u) ? u.getEncodedFragment() : null; }
  /** The web app itself. Accanto accepts these links too; the selector only admits what can open any address. */
  private static Intent browser(Uri u) {
    Intent i = new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE);
    i.setSelector(new Intent(Intent.ACTION_VIEW, Uri.fromParts("https", "", null)).addCategory(Intent.CATEGORY_BROWSABLE)); return i;
  }
  boolean start(Intent i) {
    if (window == null) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    try { (window != null ? window : app).startActivity(i); return true; } catch (ActivityNotFoundException | SecurityException e) { return false; }
  }
  void share(String text) throws Bridge.Fail {
    share(Handed.share(app, List.of(), text));
  }
  void share(Intent chooser) throws Bridge.Fail {
    if (!start(chooser)) throw new Bridge.Fail("failed", "Couldn’t share that");
  }
  void view(Intent file) throws Bridge.Fail {
    if (!start(file)) throw new Bridge.Fail("none", "No app on your phone can open this file. You can still save it.");
  }
  void shareLog() throws Bridge.Fail { if (!start(LogFile.share(app))) throw new Bridge.Fail("failed", "Couldn’t share that"); }
  void look(String mode) { Memo.look(app, mode, window); }
  void cover(boolean on) { Memo.cover(app, on); if (window != null) window.cover(on); }
  /** “Turn off” in the ongoing notification: if the page is asleep, the shell stops listening too. It starts again the next time the app is opened. */
  void stopped() {
    Trail.note("App", "background operation stopped in the ongoing notification");
    Memo.stopped(app, true);
    if (web == null) { nap.awake(); radio.stop(null); } else bridge.stopped();
  }
  void due() { Trail.note("App", "alarm: something planned is due"); if (web == null) open(null); else bridge.due(); }
  void press(String key) { Trail.note("App", "answered in a notification"); bridge.answer(key); if (web == null) open(null); }
  void appSettings() { start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", app.getPackageName(), null))); }

  // ---- Window ----

  void attach(MainActivity a) {
    window = a;
    context.setBaseContext(a);
    a.show(web);
    // The WebView reads light/dark from the window, but only when a setting changes
    WebSettings s = web.getSettings();
    int size = s.getDefaultFixedFontSize();
    s.setDefaultFixedFontSize(size + 1); s.setDefaultFixedFontSize(size);
    small.tell(a);
  }
  void detach(MainActivity a) {
    if (window != a) return;
    window = null;
    if (web != null && web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
    context.setBaseContext(app);
    if (a.isFinishing()) while (asked != null) answer(null);
  }
  MainActivity window() { return window; }
  boolean asking() { return asked != null; }
  boolean isSmall() { return tiny; }
  /** full: the app is open; little: only the small window of a call. The page always hears about what is there first, otherwise it would switch the camera off in between. */
  void look(boolean full, boolean little) {
    if (!little) visible(full);
    if (tiny != little) { tiny = little; Trail.note("App", little ? "small window" : "no small window"); bridge.small(little); }
    if (little) visible(false);
  }
  void visible(boolean on) {
    if (visible == on) return;
    visible = on;
    Trail.note("App", on ? "visible" : "in the background");
    if (on) {
      String b = back;
      if (web == null) open(null);
      if (window != null && web.getParent() == null) window.show(web); // even if it woke up in the background: there was no window for it to belong to then, and it would stay black
      back = null;
      if (b != null && !b.isEmpty()) go(b); // first the overview, then the chat: that way Back leads there
    }
    radio.visible(on);
    place.visible(on);
    earpiece.visible(on);
    bridge.visible(on);
  }

  // ---- Prompts to the user, one after the other ----

  interface Then<T> { void run(T value); }
  private static final class Question {
    final String[] rights; final Intent intent; final Then<Intent> then;
    Question(String[] rights, Intent intent, Then<Intent> then) { this.rights = rights; this.intent = intent; this.then = then; }
  }
  private final ArrayDeque<Question> questions = new ArrayDeque<>();
  private Question asked;

  private boolean granted(String[] rights) { for (String r : rights) if (app.checkSelfPermission(r) != PackageManager.PERMISSION_GRANTED) return false; return true; }
  /** Obtains permissions; answers at once if all are there. */
  void ask(String[] rights, Then<Boolean> then) { if (granted(rights)) then.run(true); else queue(new Question(rights, null, x -> then.run(granted(rights)))); }
  /** Opens an external window; the result is null if cancelled. */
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
    q.then.run(data); // may append new prompts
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
  /** Permanently denied: Android no longer asks, only the settings help now. */
  private boolean blocked(String[] rights) {
    if (window != null) for (String x : rights) if (app.checkSelfPermission(x) != PackageManager.PERMISSION_GRANTED && !window.shouldShowRequestPermissionRationale(x)) return true;
    return false;
  }
}
