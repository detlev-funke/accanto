package org.accanto.app;

import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** window.accantoNative.call(id, method, args) in, window.accantoEvent(json) out. Counterpart: src/platform/native.js */
final class Bridge implements Radio.Events, Place.Events, Speech.Events, Earpiece.Events {
  private static final int MAX_WAITING = 200;

  static final class Fail extends Exception {
    final String code;
    Fail(String code, String message) { super(message); this.code = code; }
  }
  /** Answer to a call; belongs to exactly one loaded page. */
  private final class Reply implements Radio.Result<Object> {
    private final String id; private final int from = page.get();
    Reply(String id) { this.id = id; }
    @Override public void ok(Object value) { send(json("t", "result", "id", id, "ok", true, "value", value == null ? JSONObject.NULL : value)); }
    @Override public void fail(String code, String message) { send(json("t", "result", "id", id, "ok", false, "error", message, "code", code)); }
    private void send(JSONObject o) { String s = o.toString(); main.post(() -> { if (from == page.get()) shell.script(s); }); }
  }

  private final Shell shell;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final ExecutorService files = Executors.newSingleThreadExecutor(), keys = Executors.newSingleThreadExecutor(), updates = Executors.newSingleThreadExecutor(); // Keys on their own: startup does not wait for a picture
  private final ArrayDeque<String> waiting = new ArrayDeque<>();
  private final AtomicInteger page = new AtomicInteger(); // counts loaded pages: answers to an earlier one are dropped
  private final Map<String, ByteArrayOutputStream> parts = new ConcurrentHashMap<>(); // files arriving right now
  private boolean ready;
  private volatile boolean hold; // The page is asleep or just waking up: lose nothing

  Bridge(Shell shell) { this.shell = shell; }

  static JSONObject json(Object... pairs) {
    JSONObject o = new JSONObject();
    try { for (int i = 0; i < pairs.length; i += 2) o.put((String) pairs[i], pairs[i + 1]); } catch (JSONException e) { throw new IllegalArgumentException(e); }
    return o;
  }

  // ---- Events ----

  /** @param keep hold it until the page's ready? */
  private void emit(JSONObject o, boolean keep) {
    String s = o.toString();
    main.post(() -> {
      if (ready) { shell.script(s); return; }
      if (!keep) return;
      if (waiting.size() >= MAX_WAITING) waiting.poll();
      waiting.add(s);
    });
  }
  /** Someone tapped “Turn off” in the ongoing notification. If the page is asleep, it learns about it at the next ready. */
  void stopped() { emit(json("t", "background", "on", false), true); }
  void open(String path) { emit(json("t", "open", "path", path), true); }
  /** Picture from the keyboard; without data it could not be read */
  void content(String mime, String data) { emit(data == null ? json("t", "content", "mime", mime) : json("t", "content", "mime", mime, "data", data), false); }
  /** @param step asked: Android is asking right now; aborted: declined; failed: did not work */
  void update(String step) { emit(json("t", "update", "step", step), false); }
  /** Something planned is due. If the page is only just starting, it checks for itself. */
  void due() { emit(json("t", "due"), false); }
  /** Someone tapped the button in an urgent message. */
  void answer(String key) { emit(json("t", "answer", "key", key), true); }
  void noCamera() { emit(json("t", "camera"), false); }
  /** busy: a window the app opened itself lies on top, for choosing a picture for example */
  void visible(boolean on) { emit(json("t", "visible", "on", on, "busy", !on && shell.asking()), true); }
  void small(boolean on) { emit(json("t", "small", "on", on), true); }
  /** Button in the small window: mic or end */
  void press(String key) { emit(json("t", "press", "key", key), false); }
  @Override public void net() { Trail.note("Network", "internet is there"); shell.nap.net(); emit(json("t", "net"), false); }
  @Override public void radio(String state) { emit(json("t", "radio", "state", state), true); }
  // Connections belong to the page that opened them: a new one has no use for them
  @Override public void seen(String id, int rssi, boolean fresh) { if (hold) { if (fresh) shell.nap.around(); return; } emit(json("t", "seen", "id", id, "rssi", rssi), false); }
  @Override public void link(int link, String id, boolean out) { emit(json("t", "link", "link", link, "id", id == null ? JSONObject.NULL : id, "out", out), hold); if (hold) shell.nap.someone(); }
  @Override public void data(int link, byte[] data) { emit(json("t", "data", "link", link, "data", Base64.encodeToString(data, Base64.NO_WRAP)), hold); }
  @Override public void closed(int link, boolean silent, boolean bye) { emit(json("t", "closed", "link", link, "silent", silent, "bye", bye), hold); }

  @Override public void place(double lat, double lon, double acc, long at) { emit(json("t", "place", "lat", lat, "lon", lon, "acc", acc, "at", at), false); }
  @Override public void heading(double deg) { emit(json("t", "heading", "deg", deg), false); }

  @Override public void near(boolean on) { emit(json("t", "near", "on", on), false); }
  @Override public void ear(String job, boolean played, double at) { emit(json("t", "ear", "job", job, "played", played, "at", at), false); }
  @Override public void speech(String job, String text) { emit(json("t", "speech", "job", job, "text", text), false); }
  @Override public void speechLoad(int percent) { emit(json("t", "speechLoad", "percent", percent), false); }

  /** The page goes to sleep. Bluetooth keeps running, the next page gets everything that arrived in the meantime. */
  void sleep() { hold = true; ready = false; page.incrementAndGet(); shell.speech.stop(null); shell.tongue.stop(null); }

  /** The page is being (re)loaded; any thread. */
  void newPage() { page.incrementAndGet(); parts.clear(); main.post(this::forget); }
  private void forget() { shell.loading(); shell.place.stop(); shell.speech.stop(null); shell.tongue.stop(null); if (ready) { ready = false; shell.radio.stop(null); } }

  private void ready(Reply r) {
    if (ready) { ready = false; shell.radio.stop(null); } // called twice: start over
    shell.radio.post(() -> {
      r.ok(json("version", shell.version(), "sdk", Build.VERSION.SDK_INT, "radio", shell.radio.state(), "visible", shell.isVisible(), "small", shell.isSmall(), "debug", shell.debug(), "stopped", Memo.stopped(shell.app), "updates", !shell.debug())); // Test versions carry a different signature
      main.post(() -> {
        if (r.from != page.get()) return;
        ready = true; hold = false;
        while (!waiting.isEmpty()) shell.script(waiting.poll());
        visible(shell.isVisible());
      });
    });
  }

  // ---- Calls ----

  @JavascriptInterface
  public void call(String id, String method, String args) { // runs on a WebView thread
    Reply r = new Reply(id);
    try { run(String.valueOf(method), args == null || args.isEmpty() ? new JSONObject() : new JSONObject(args), r); }
    catch (Fail e) { r.fail(e.code, e.getMessage()); }
    catch (JSONException | IllegalArgumentException e) { r.fail("args", "malformed call: " + method); }
  }

  private void run(String method, JSONObject a, Reply r) throws JSONException, Fail {
    Radio radio = shell.radio;
    switch (method) {
      case "ready": main.post(() -> ready(r)); break;
      case "log": if (shell.debug()) Trail.note(a.getString("area").replaceAll("[^A-Za-zÄÖÜäöüß]", ""), a.getString("text")); r.ok(null); break;
      case "radio.permit": ui(r, () -> shell.permitRadio(r)); break;
      case "radio.start": radio.start(radioId(a), as("radio", r)); break;
      case "radio.rotate": radio.rotate(radioId(a), as("radio", r)); break;
      case "radio.eager": { radio.eager(a.getBoolean("on")); r.ok(null); break; }
      case "nap.listen": {
        List<Nap.Group> groups = new ArrayList<>(); JSONArray all = a.getJSONArray("groups"); long minutes = a.getLong("minutes"); boolean near = a.optBoolean("near", true);
        for (int i = 0; i < all.length(); i++) {
          JSONObject g = all.getJSONObject(i); List<String> filters = strings(g.getJSONArray("filters")); String slow = g.isNull("slow") ? null : g.getString("slow");
          for (String f : filters) new JSONObject(f); // must be valid, is passed on to the relay
          if (slow != null) new JSONObject(slow);
          groups.add(new Nap.Group(strings(g.getJSONArray("relays")), filters, slow));
        }
        if (groups.isEmpty()) throw new Fail("args", "nothing to listen for");
        ui(r, () -> shell.nap.listen(groups, minutes, near, r)); break;
      }
      case "nap.sleep": { String path = a.optString("path"); ui(r, () -> shell.nap.sleep(path)); break; }
      case "nap.awake": ui(r, () -> { shell.nap.awake(); r.ok(null); }); break;
      case "radio.stop": radio.stop(() -> r.ok(null)); break;
      case "radio.connect": radio.connect(radioId(a), as("link", r)); break;
      case "radio.send": radio.send(a.getInt("link"), data(a), r); break;
      case "radio.close": radio.close(a.getInt("link"), () -> r.ok(null)); break;
      case "place.start": ui(r, () -> shell.startPlace(a.optBoolean("rough"), a.optInt("pace"), a.optBoolean("fine"), r)); break;
      case "place.stop": ui(r, () -> { shell.place.stop(); r.ok(null); }); break;
      case "speech.info": { List<String> langs = strings(a.getJSONArray("langs")); ui(r, () -> shell.speech.info(langs, r)); break; }
      case "speech.load": { String lang = a.getString("lang"); ui(r, () -> shell.speech.load(lang, r)); break; }
      case "speech.start": { String job = a.getString("job"), lang = a.getString("lang"); ui(r, () -> shell.startSpeech(job, lang, r)); break; }
      case "speech.feed": { String job = a.getString("job"); byte[] d = data(a); ui(r, () -> shell.speech.feed(job, d, r)); break; }
      case "speech.end": { String job = a.getString("job"); ui(r, () -> shell.speech.end(job, r)); break; }
      case "speech.stop": { String job = a.getString("job"); ui(r, () -> { shell.speech.stop(job); r.ok(null); }); break; }
      case "translate.info": shell.tongue.info(a.getString("to"), r); break;
      case "translate.detect": shell.tongue.detect(a.getString("text"), r); break;
      case "translate.run": shell.tongue.run(a.getString("job"), a.getString("from"), strings(a.getJSONArray("texts")), r); break;
      case "translate.stop": shell.tongue.stop(a.getString("job")); r.ok(null); break;
      case "translate.settings": shell.tongue.settings(r); break;
      case "ear.watch": { boolean on = a.getBoolean("on"); ui(r, () -> { shell.earpiece.watch(on); r.ok(null); }); break; }
      case "ear.start": { String job = a.getString("job"); double speed = a.optDouble("speed", 1); ui(r, () -> { shell.earpiece.start(job, speed); r.ok(null); }); break; }
      case "ear.feed": { String job = a.getString("job"); byte[] d = data(a); boolean last = a.optBoolean("last"); ui(r, () -> { shell.earpiece.feed(job, d, last); r.ok(null); }); break; }
      case "ear.stop": { String job = a.getString("job"); ui(r, () -> r.ok(json("at", shell.earpiece.stop(job)))); break; }
      case "gallery.part": { // Pictures come in pieces, otherwise the page would stand still that long
        String job = a.getString("job"); byte[] d = data(a);
        ByteArrayOutputStream all = parts.computeIfAbsent(job, x -> new ByteArrayOutputStream());
        if (all.size() + d.length > Gallery.MAX) { parts.remove(job); throw new Fail("size", "The file is too large."); }
        all.write(d, 0, d.length); r.ok(null); break;
      }
      case "gallery.save": {
        String name = a.optString("name"), mime = a.optString("mime");
        ByteArrayOutputStream d = parts.remove(a.getString("job"));
        if (d == null) throw new Fail("args", "nothing received of this file");
        file(r, () -> json("uri", Gallery.save(shell.app, name, mime, d.toByteArray()))); break;
      }
      case "copy.image": {
        String mime = a.optString("mime"); ByteArrayOutputStream d = parts.remove(a.getString("job"));
        if (d == null) throw new Fail("args", "nothing received of this file");
        file(r, () -> { Handed.copy(shell.app, mime, d.toByteArray()); return null; }); break;
      }
      case "chats": { JSONArray list = a.getJSONArray("list"); file(r, () -> { Chats.show(shell.app, list); return null; }); break; }
      case "shared": { String id = a.getString("id"); file(r, () -> Shared.list(shell.app, id)); break; }
      case "shared.done": Shared.drop(a.getString("id")); r.ok(null); break;
      case "photo": { boolean keep = a.getBoolean("keep"); file(r, () -> json("uri", Camera.settle(shell.app, keep))); break; }
      case "share": { String text = a.getString("text"); ui(r, () -> { shell.share(text); r.ok(null); }); break; }
      case "share.files": {
        String text = a.optString("text"); JSONArray list = a.getJSONArray("files"); List<Handed.Item> all = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
          JSONObject x = list.getJSONObject(i); ByteArrayOutputStream d = parts.remove(x.getString("job"));
          if (d == null) throw new Fail("args", "nothing received of this file");
          all.add(new Handed.Item(x.optString("name"), x.optString("mime"), d.toByteArray()));
        }
        files.execute(() -> attempt(r, () -> { Intent chooser = Handed.share(shell.app, all, text); ui(r, () -> { shell.share(chooser); r.ok(null); }); })); break;
      }
      case "open.file": {
        ByteArrayOutputStream d = parts.remove(a.getString("job")); if (d == null) throw new Fail("args", "nothing received of this file");
        Handed.Item x = new Handed.Item(a.optString("name"), a.optString("mime"), d.toByteArray());
        files.execute(() -> attempt(r, () -> { Intent view = Handed.view(shell.app, x); ui(r, () -> { shell.view(view); r.ok(null); }); })); break;
      }
      case "lock.able": r.ok(json("able", Unlock.able(shell.app))); break;
      case "lock.ask": { String title = a.getString("title"); ui(r, () -> Unlock.ask(shell.window(), title, r)); break; }
      case "lock.cover": { boolean on = a.getBoolean("on"); ui(r, () -> { shell.cover(on); r.ok(null); }); break; }
      case "lock.leave": ui(r, () -> { shell.leave(); r.ok(null); }); break;
      case "settings": ui(r, () -> { shell.appSettings(); r.ok(null); }); break;
      case "reach": ui(r, () -> r.ok(Reach.state(shell.app))); break;
      case "reach.free": ui(r, () -> shell.launch(Reach.free(shell.app), x -> r.ok(null))); break;
      case "reach.notes": ui(r, () -> { if (!shell.start(Reach.notes(shell.app))) shell.appSettings(); r.ok(null); }); break;
      case "notify.vibrate": {
        String kind = a.getString("kind"); JSONArray p = a.getJSONArray("rhythm"); if (p.length() > 40) throw new Fail("args", "rhythm too long");
        long[] rhythm = new long[p.length()]; for (int i = 0; i < rhythm.length; i++) rhythm[i] = Math.max(0, Math.min(p.getInt(i), 2000));
        ui(r, () -> { Notes.vibrate(shell.app, kind, rhythm); r.ok(null); }); break;
      }
      case "notify.permit": ui(r, () -> shell.permitNotes(r)); break;
      case "notify": {
        String tag = a.getString("tag"), title = a.optString("title"), text = a.optString("text"), path = a.optString("path"), kind = a.optString("kind"); boolean still = a.optBoolean("still"), silent = a.optBoolean("silent"), game = a.optBoolean("game");
        ui(r, () -> r.ok(json("shown", Notes.show(shell.app, tag, title, text, path, still, silent, game, kind, a.optString("answer"), a.optString("key"))))); break;
      }
      case "ring": {
        String tag = a.getString("tag"), title = a.optString("title"), text = a.optString("text"), path = a.optString("path");
        ui(r, () -> r.ok(json("shown", Notes.ring(shell.app, tag, title, text, path)))); break;
      }
      case "call": { boolean on = a.getBoolean("on"); ui(r, () -> { shell.talk.set(on); r.ok(null); }); break; }
      case "call.small": {
        boolean on = a.getBoolean("on"), muted = a.optBoolean("muted"); int w = a.optInt("w"), h = a.optInt("h"); String mic = a.optString("mic"), end = a.optString("end");
        ui(r, () -> { shell.small.wish(shell.window(), on, w, h, muted, mic, end); r.ok(null); }); break;
      }
      case "quiet": ui(r, () -> r.ok(json("quiet", shell.talk.quiet()))); break;
      case "notify.clear": { String tag = a.optString("tag"); ui(r, () -> { Notes.clear(shell.app, tag); r.ok(null); }); break; }
      case "background": { boolean on = a.getBoolean("on"); ui(r, () -> { Memo.stopped(shell.app, false); BackgroundService.set(shell.app, on); r.ok(null); }); break; }
      case "words": ui(r, () -> { if (Memo.words(shell.app, a)) { Notes.renamed(shell.app); BackgroundService.renamed(); } r.ok(null); }); break;
      case "look": {
        String mode = a.getString("mode");
        if (!List.of("auto", "light", "dark").contains(mode)) throw new Fail("args", "unknown look");
        ui(r, () -> { shell.look(mode); r.ok(null); }); break;
      }
      case "symbol": {
        String id = a.getString("id");
        if (!Symbol.ALL.contains(id)) throw new Fail("args", "unknown symbol");
        ui(r, () -> { Symbol.set(shell.app, id); r.ok(null); }); break;
      }
      case "log.share": {
        if (!shell.debug()) throw new Fail("unknown", "this build keeps no log");
        files.execute(() -> attempt(r, () -> { Trail.copy(LogFile.file(shell.app)); ui(r, () -> { shell.shareLog(); r.ok(null); }); })); break;
      }
      case "due.set": { Due.set(shell.app, a.getLong("at")); r.ok(json("exact", Due.exact(shell.app))); break; }
      case "due.permit": ui(r, () -> { Intent ask = Due.permission(shell.app); if (ask != null && !shell.start(ask)) shell.appSettings(); r.ok(null); }); break;
      case "update.check": updates.execute(() -> attempt(r, () -> online(() -> { r.ok(shell.update.check()); }))); break;
      case "update.install": {
        String version = a.getString("version");
        updates.execute(() -> attempt(r, () -> {
          File[] apk = new File[1];
          online(() -> apk[0] = shell.update.load(version, part -> emit(json("t", "update", "step", "load", "part", part), false)));
          shell.update.install(apk[0]); r.ok(null);
        }));
        break;
      }
      case "safe.seal": { String text = a.getString("text"); keys.execute(() -> attempt(r, () -> r.ok(json("sealed", Safe.seal(text))))); break; }
      case "safe.open": { String sealed = a.getString("sealed"); keys.execute(() -> attempt(r, () -> r.ok(json("text", Safe.open(sealed))))); break; }
      case "safe.forget": keys.execute(() -> attempt(r, () -> { Safe.forget(); r.ok(null); })); break;
      default: throw new Fail("unknown", "unknown call: " + method);
    }
  }

  /** Wraps the result as {key: …}. */
  private static <T> Radio.Result<T> as(String key, Reply r) {
    return new Radio.Result<>() {
      @Override public void ok(T value) { r.ok(json(key, value)); }
      @Override public void fail(String code, String message) { r.fail(code, message); }
    };
  }
  private static List<String> strings(JSONArray a) throws JSONException, Fail {
    if (a.length() == 0 || a.length() > 50) throw new Fail("args", "too many or no values");
    List<String> l = new ArrayList<>(); for (int i = 0; i < a.length(); i++) l.add(a.getString(i)); return l;
  }
  private static String radioId(JSONObject a) throws JSONException, Fail {
    String id = a.getString("id").toLowerCase(Locale.ROOT);
    if (!id.matches("[0-9a-f]{12}")) throw new Fail("args", "id must be 12 hex digits");
    return id;
  }
  private static byte[] data(JSONObject a) throws JSONException { return Base64.decode(a.getString("data"), Base64.DEFAULT); }

  private static void online(Work w) throws Exception {
    try { w.run(); } catch (Update.Fake e) { throw new Fail("fake", "file is not genuine"); }
    catch (IOException e) { Log.w("Accanto", "Update: " + e.getMessage()); throw new Fail("net", "GitHub can’t be reached right now. Try again later."); }
  }
  interface Work { void run() throws Exception; }
  interface Value { Object get() throws Exception; }
  private void ui(Reply r, Work w) { main.post(() -> attempt(r, w)); }
  private void file(Reply r, Value v) { files.execute(() -> attempt(r, () -> r.ok(v.get()))); }
  private static void attempt(Reply r, Work w) {
    try { w.run(); } catch (Fail e) { r.fail(e.code, e.getMessage()); } catch (Exception | OutOfMemoryError e) {
      Log.w("Accanto", "Call failed: " + e.getClass().getSimpleName());
      r.fail("failed", "That didn’t work");
    }
  }
}
