package org.accanto.sprachprobe;

import android.Manifest;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.File;
import java.io.IOException;
import java.util.Locale;
import org.accanto.sprachprobe.core.Fetch;
import org.accanto.sprachprobe.core.Pieces;
import org.accanto.sprachprobe.core.Result;

/** The only screen: load the model, choose a recording, compare. Nothing but the download of the model uses the network. */
public final class Main extends Activity {
  private static final long SIZE = 355_615_679;
  private static final String SUM = "aa7fe2f5fb47d863ca23e8b1d490632d63a2599f515268b6d6bd656158dad45e",
      FROM = "https://huggingface.co/ggml-org/parakeet-GGUF/resolve/35156454d1a39de06863303dd209fd2bed6ee079/ggml-parakeet-tdt-0.6b-v3-q4_0.bin";
  private static final int PICK = 1, MIC = 2, COMPARE = 3, THREADS = 4;

  private enum Busy { NO, LOADING, READING, RECORDING, HEARING, BEFORE }
  private final Handler main = new Handler(Looper.getMainLooper());
  private Fetch fetch; private File model, pcm;
  private volatile boolean stop;
  private Busy busy = Busy.NO; private Result result; private BuiltIn builtIn; private Link link;
  private TextView modelText, soundText, workText; private Button load, delete, pick, record, compare;
  private ProgressBar bar; private LinearLayout outcome;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    model = new File(getNoBackupFilesDir(), "parakeet-v3-q4_0.bin"); pcm = new File(getCacheDir(), "aufnahme.pcm"); pcm.delete();
    fetch = new Fetch(FROM, SIZE, SUM, model);
    LinearLayout all = column(); int edge = dp(20);
    all.addView(text("Misst, wie gut und wie schnell dieses Handy Sprachnachrichten mit dem Modell Parakeet v3 in Text umwandelt. Aufnahmen und Texte bleiben auf diesem Handy.", 15));
    all.addView(title("1. Modell")); all.addView(modelText = text("", 15));
    all.addView(bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal)); bar.setMax(1000);
    load = button("", v -> { if (busy == Busy.LOADING) stop = true; else load(); }); delete = button("Modell löschen", v -> { fetch.delete(); show(); }); all.addView(row(load, delete));
    all.addView(title("2. Aufnahme")); all.addView(soundText = text("Noch keine. Am besten eine echte Sprachnachricht von einer halben Minute oder länger.", 15));
    pick = button("Datei auswählen", v -> startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*"), PICK));
    record = button("", v -> { if (busy == Busy.RECORDING) stop = true; else if (allowed(MIC)) record(); }); all.addView(row(pick, record));
    all.addView(title("3. Vergleich")); all.addView(workText = text("", 15)); compare = button("", v -> { if (busy == Busy.HEARING || busy == Busy.BEFORE) cancel(); else if (!BuiltIn.able(this) || allowed(COMPARE)) compare(); }); all.addView(compare);
    all.addView(outcome = column());
    ScrollView s = new ScrollView(this); s.addView(all); s.setClipToPadding(false);
    s.setOnApplyWindowInsetsListener((v, i) -> {
      if (Build.VERSION.SDK_INT >= 30) { android.graphics.Insets b = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()); v.setPadding(edge + b.left, edge + b.top, edge + b.right, edge + b.bottom); } else v.setPadding(edge, edge, edge, edge);
      return i;
    });
    if (getActionBar() != null) getActionBar().hide();
    setContentView(s); show(); shared(getIntent());
  }
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); shared(i); }
  @Override protected void onDestroy() { stop = true; cancel(); pcm.delete(); super.onDestroy(); }

  // ---- Screen ----

  private int dp(int x) { return Math.round(x * getResources().getDisplayMetrics().density); }
  private LinearLayout column() { LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); return l; }
  private LinearLayout row(View... all) { LinearLayout l = new LinearLayout(this); for (View v : all) l.addView(v, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1)); return l; }
  private TextView text(String s, int size) { TextView t = new TextView(this); t.setText(s); t.setTextAppearance(android.R.style.TextAppearance_DeviceDefault); t.setTextSize(size); t.setPadding(0, dp(4), 0, dp(4)); t.setTextIsSelectable(true); return t; }
  private TextView title(String s) { TextView t = text(s, 19); t.setPadding(0, dp(22), 0, dp(2)); if (Build.VERSION.SDK_INT >= 28) t.setAccessibilityHeading(true); return t; }
  private Button button(String s, View.OnClickListener then) { Button b = new Button(this); b.setText(s); b.setAllCaps(false); b.setOnClickListener(then); return b; }
  private static String mb(long bytes) { return String.format(Locale.GERMANY, "%d MB", Math.round(bytes / 1e6)); }

  private void show() {
    long there = fetch.loaded(); boolean ready = fetch.there(), loading = busy == Busy.LOADING, idle = busy == Busy.NO;
    if (!loading) modelText.setText(ready ? "Ist geladen (" + mb(SIZE) + ")." : there > 0 ? mb(there) + " von " + mb(SIZE) + " sind schon da." : mb(SIZE) + ", einmal von huggingface.co. Am besten im WLAN.");
    bar.setVisibility(loading ? View.VISIBLE : View.GONE);
    load.setText(loading ? "Anhalten" : there > 0 ? "Weiter laden" : "Modell laden (" + mb(SIZE) + ")"); load.setVisibility(ready ? View.GONE : View.VISIBLE); load.setEnabled(loading || idle);
    delete.setVisibility(there > 0 && !loading ? View.VISIBLE : View.GONE); delete.setEnabled(idle);
    pick.setEnabled(idle); record.setText(busy == Busy.RECORDING ? "Fertig" : "Aufnehmen"); record.setEnabled(idle || busy == Busy.RECORDING);
    boolean working = busy == Busy.HEARING || busy == Busy.BEFORE; compare.setText(working ? "Abbrechen" : "Vergleichen"); compare.setEnabled(working || idle && ready && pcm.length() > 0);
    if (idle && workText.length() == 0 || !working && !ready) workText.setText(!ready ? "Dafür fehlt noch das Modell." : "Erst rechnet das neue Modell, dann die eingebaute Erkennung. Lass die App so lange offen.");
    if (idle) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  }
  private void busy(Busy now) { busy = now; stop = false; show(); }
  private interface Job { void run() throws IOException; }
  /** Away from the main thread; `then` gets the error or null. */
  private void work(Job job, java.util.function.Consumer<IOException> then) {
    new Thread(() -> { IOException bad = null; try { job.run(); } catch (IOException e) { bad = e; } IOException why = bad; main.post(() -> { if (!isDestroyed()) then.accept(why); }); }).start();
  }

  // ---- 1. Model ----

  private void load() {
    if (getNoBackupFilesDir().getUsableSpace() < SIZE - fetch.loaded() + 200_000_000) { modelText.setText("Dafür ist zu wenig Platz auf dem Handy."); return; }
    busy(Busy.LOADING); modelText.setText("Wird geladen …"); long[] told = {0};
    work(() -> fetch.load(n -> { if (n - told[0] < 1_000_000 && n < SIZE) return; told[0] = n; main.post(() -> { bar.setProgress((int) (n * 1000 / SIZE)); modelText.setText(n < SIZE ? mb(n) + " von " + mb(SIZE) : "Wird geprüft …"); }); }, () -> stop), e -> {
      busy(Busy.NO); workText.setText(""); show();
      if (e != null) modelText.setText(e instanceof Fetch.Wrong ? "Die Prüfsumme stimmt nicht, das Geladene wurde gelöscht. Versuch es noch einmal." : "Das Laden brach ab (" + e.getMessage() + "). Es geht beim nächsten Mal an derselben Stelle weiter.");
    });
  }

  // ---- 2. Recording ----

  private boolean allowed(int why) {
    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) return true;
    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, why); return false;
  }
  @Override public void onRequestPermissionsResult(int why, String[] names, int[] given) {
    boolean yes = given.length > 0 && given[0] == PackageManager.PERMISSION_GRANTED;
    if (why == MIC && !yes) soundText.setText("Ohne Mikrofonrecht geht nur „Datei auswählen“.");
    if (busy != Busy.NO) return;
    if (why == MIC && yes) record(); else if (why == COMPARE) compare(); // without the permission, only the new one
  }
  @Override protected void onActivityResult(int what, int code, Intent i) { if (what == PICK && code == RESULT_OK && i != null && i.getData() != null) read(i.getData()); }
  @SuppressWarnings("deprecation") private void shared(Intent i) { if (i != null && Intent.ACTION_SEND.equals(i.getAction())) { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); i.setAction(null); if (u != null) read(u); } }

  private void fresh(Busy now, String what) { outcome.removeAllViews(); result = null; workText.setText(""); pcm.delete(); soundText.setText(what); busy(now); }
  private void read(Uri from) {
    if (busy != Busy.NO) return;
    fresh(Busy.READING, "Wird gelesen …"); work(() -> Sound.decode(this, from, pcm), this::got);
  }
  private void record() { fresh(Busy.RECORDING, "Sprich jetzt."); work(() -> Sound.record(pcm, s -> main.post(() -> { if (busy == Busy.RECORDING) soundText.setText("Sprich jetzt. " + clock(s)); }), () -> stop), this::got); }
  private static String clock(long s) { return String.format(Locale.GERMANY, "%d:%02d", s / 60, s % 60); }
  private void got(IOException e) {
    if (e != null) pcm.delete();
    soundText.setText(e != null ? "Diese Aufnahme kann das Handy nicht lesen." : "Aufnahme mit " + clock(pcm.length() / 2 / Pieces.RATE) + " min ist bereit."); busy(Busy.NO);
  }

  // ---- 3. Comparison ----

  private final class Link implements ServiceConnection {
    private final Messenger back = new Messenger(new Handler(Looper.getMainLooper(), this::told)); private boolean bound = true;
    private boolean told(Message m) {
      if (link != this) return true;
      Bundle b = m.getData();
      switch (m.what) {
        case Work.PROGRESS: workText.setText("Das neue Modell rechnet … " + m.arg1 + " %"); break;
        case Work.DONE:
          result.text = b.getString("text"); result.library = b.getString("library"); result.openMs = b.getLong("open"); result.hearMs = b.getLong("hear"); result.soundMs = b.getLong("sound"); result.peakMb = b.getInt("peak"); result.warm = b.getInt("warm");
          over(); before(); break;
        default: over(); result.ended = b.getString("why"); done("");
      }
      return true;
    }
    @Override public void onServiceConnected(ComponentName n, IBinder to) {
      Message m = Message.obtain(); Bundle b = new Bundle(); b.putString("model", model.getPath()); b.putString("pcm", pcm.getPath()); b.putInt("threads", result.threads); m.setData(b); m.replyTo = back;
      try { new Messenger(to).send(m); } catch (RemoteException e) { onServiceDisconnected(n); }
    }
    /** The process ended without a result. Why, Android only says a moment later. */
    @Override public void onServiceDisconnected(ComponentName n) { if (link != this) return; over(); main.postDelayed(() -> { if (busy == Busy.HEARING && result != null) { result.ended = why(); done(""); } }, 800); }
    private void over() { if (bound) { bound = false; unbindService(this); } if (link == this) link = null; }
  }
  private String why() {
    if (Build.VERSION.SDK_INT >= 30) for (ApplicationExitInfo x : getSystemService(ActivityManager.class).getHistoricalProcessExitReasons(null, 0, 5)) {
      if (!x.getProcessName().endsWith(":rechnen")) continue;
      switch (x.getReason()) {
        case ApplicationExitInfo.REASON_LOW_MEMORY: return "Android hat die Erkennung beendet, weil der Arbeitsspeicher nicht reichte";
        case ApplicationExitInfo.REASON_CRASH_NATIVE: case ApplicationExitInfo.REASON_CRASH: return "Die Erkennung ist abgestürzt";
        default: return "Die Erkennung wurde beendet (Grund " + x.getReason() + ", Signal " + x.getStatus() + ")";
      }
    }
    return "Die Erkennung wurde beendet";
  }

  private void compare() {
    if (busy != Busy.NO || !fetch.there() || pcm.length() == 0) return;
    ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo(); getSystemService(ActivityManager.class).getMemoryInfo(m);
    Result r = result = new Result(); r.phone = Build.MANUFACTURER + " " + Build.MODEL; r.chip = Build.VERSION.SDK_INT >= 31 ? Build.SOC_MANUFACTURER + " " + Build.SOC_MODEL : Build.HARDWARE; r.android = Build.VERSION.RELEASE;
    try { r.app = getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (PackageManager.NameNotFoundException e) { r.app = "?"; }
    r.ramMb = (int) (m.totalMem >> 20); r.freeMb = (int) (m.availMem >> 20); r.cores = Runtime.getRuntime().availableProcessors(); r.threads = Math.min(THREADS, r.cores); r.soundMs = pcm.length() * 1000 / 2 / Pieces.RATE;
    outcome.removeAllViews(); workText.setText("Das Modell wird geöffnet …"); busy(Busy.HEARING);
    link = new Link(); if (!bindService(new Intent(this, Work.class), link, Context.BIND_AUTO_CREATE)) { link.over(); r.ended = "Die Erkennung startet nicht"; done(""); }
  }
  /** Afterwards, not at the same time: they would slow each other down. */
  private void before() {
    if (!BuiltIn.able(this) || checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      done(Build.VERSION.SDK_INT < 33 ? "Die eingebaute Erkennung nimmt Aufnahmen erst ab Android 13 an." : BuiltIn.able(this) ? "Android verlangt für die eingebaute Erkennung das Mikrofonrecht." : "Dieses Handy bringt keine eigene Erkennung auf dem Gerät mit."); return;
    }
    busy(Busy.BEFORE); workText.setText("Die eingebaute Erkennung rechnet …");
    try { builtIn = new BuiltIn(this, pcm, (text, ms, why) -> { builtIn = null; result.before = text; result.beforeMs = why == null ? ms : 0; done(why == null ? "" : why + "."); }); } catch (IOException e) { done("Die Aufnahme ließ sich nicht noch einmal lesen."); }
  }
  private void cancel() {
    if (link != null) link.over();
    if (builtIn != null) { builtIn.stop(); builtIn = null; }
    if (busy == Busy.HEARING || busy == Busy.BEFORE) { result = null; workText.setText("Abgebrochen."); busy(Busy.NO); }
  }

  private void done(String note) {
    Result r = result; busy(Busy.NO); workText.setText(r.ended != null ? "Das hat nicht geklappt." : "Fertig."); outcome.removeAllViews();
    if (r.ended == null) {
      outcome.addView(title("Neues Modell")); outcome.addView(text(r.text.isEmpty() ? "(nichts erkannt)" : r.text, 16));
      outcome.addView(title("Eingebaute Erkennung")); if (!r.before.isEmpty() || note.isEmpty()) outcome.addView(text(r.before.isEmpty() ? "(nichts erkannt)" : r.before, 16)); if (!note.isEmpty()) outcome.addView(text(note, 15));
      if (!r.before.isEmpty()) {
        outcome.addView(title("Welcher Text ist besser?")); RadioGroup g = new RadioGroup(this);
        for (Result.Winner w : Result.Winner.values()) { RadioButton b = new RadioButton(this); b.setText(w.word.substring(0, 1).toUpperCase(Locale.GERMANY) + w.word.substring(1)); b.setTextSize(15); b.setOnClickListener(v -> r.winner = w); g.addView(b); }
        outcome.addView(g);
      }
    }
    outcome.addView(title("Messwerte: " + r.total().word)); outcome.addView(text(String.join("\n", r.numbers()) + "\n\n" + String.join("\n", r.device()), 15));
    CheckBox texts = new CheckBox(this); texts.setText("Auch die erkannten Texte weitergeben"); texts.setTextSize(15); if (r.ended == null) outcome.addView(texts);
    outcome.addView(button("Ergebnis teilen", v -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, r.share(texts.isChecked())), null))));
  }
}
