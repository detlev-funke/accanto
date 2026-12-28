package org.accanto.app;

import android.Manifest;
import android.annotation.TargetApi;
import android.content.Context;
import android.content.Intent;
import android.media.AudioFormat;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.speech.ModelDownloadListener;
import android.speech.RecognitionListener;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructPollfd;
import android.util.Log;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.accanto.link.Heard;
import org.json.JSONArray;

/**
 * Sprachnachrichten in Text, mit der Erkennung von Android, die auf dem Gerät läuft (createOnDeviceSpeechRecognizer), nie mit der anderen.
 * Fertigen Ton statt des Mikrofons nimmt sie erst ab Android 13. Alles auf dem Haupt-Thread, nur das Schreiben in die Leitung nicht.
 */
final class Speech {
  static final String[] RIGHTS = {Manifest.permission.RECORD_AUDIO}; // verlangt Android auch dann, wenn das Mikrofon aus bleibt
  private static final int RATE = 16_000, BUSY_TRIES = 12, EMPTY_TRIES = 3;
  private static final long SILENT = 30_000, ANSWER = 5_000, LOAD = 20_000, STUCK = 120_000;

  interface Events { void speech(String job, String text); void speechLoad(int percent); }

  private final Context context;
  private final Events events;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final ExecutorService pipe = Executors.newSingleThreadExecutor();
  private String wanted; // Auftrag, der gerade laufen soll
  private Run run;

  Speech(Context context, Events events) { this.context = context; this.events = events; }

  private boolean able() { return Build.VERSION.SDK_INT >= 33 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context); }
  private static Intent intent(String lang) {
    return new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang).putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
  }

  // ---- Was geht? ----

  /** → {load, langs: [{id, state}]}; langs leer, wenn die Erkennung es nicht verrät. null: Dieses Gerät kann es nicht. */
  void info(List<String> wishes, Radio.Result<Object> r) {
    if (able()) support(wishes, r); else r.ok(null);
  }
  @TargetApi(33)
  private void support(List<String> wishes, Radio.Result<Object> r) {
    SpeechRecognizer s = SpeechRecognizer.createOnDeviceSpeechRecognizer(context);
    boolean[] over = {false};
    Shell.Then<JSONArray> done = langs -> {
      if (over[0]) return;
      over[0] = true; s.destroy(); r.ok(langs == null ? null : Bridge.json("load", true, "langs", langs));
    };
    main.postDelayed(() -> done.run(new JSONArray()), ANSWER);
    s.checkRecognitionSupport(intent(wishes.get(0)), main::post, new RecognitionSupportCallback() {
      @Override public void onSupportResult(RecognitionSupport x) {
        Map<String, String> states = new LinkedHashMap<>(); // das Beste zuerst
        for (String l : x.getInstalledOnDeviceLanguages()) states.putIfAbsent(tag(l), "ready");
        for (String l : x.getPendingOnDeviceLanguages()) states.putIfAbsent(tag(l), "loading");
        for (String l : x.getSupportedOnDeviceLanguages()) states.putIfAbsent(tag(l), "missing");
        JSONArray found = match(wishes, states);
        done.run(states.isEmpty() || found.length() > 0 ? found : null);
      }
      @Override public void onError(int error) { done.run(new JSONArray()); }
    });
  }
  private static String tag(String l) { return Locale.forLanguageTag(l.replace('_', '-')).toLanguageTag(); }
  private static String base(String l) { return Locale.forLanguageTag(l).getLanguage(); }
  /** Genau das Gewünschte, sonst dieselbe Sprache aus einer anderen Gegend. */
  private static JSONArray match(List<String> wishes, Map<String, String> states) {
    Map<String, String> found = new LinkedHashMap<>();
    for (String w : wishes) if (states.containsKey(tag(w))) found.put(tag(w), states.get(tag(w)));
    for (String w : wishes) {
      if (found.keySet().stream().anyMatch(x -> base(x).equals(base(w)))) continue;
      for (Map.Entry<String, String> e : states.entrySet()) if (base(e.getKey()).equals(base(w))) { found.put(e.getKey(), e.getValue()); break; }
    }
    JSONArray out = new JSONArray();
    found.forEach((id, state) -> out.put(Bridge.json("id", id, "state", state)));
    return out;
  }

  /** Lässt Android ein Sprachpaket laden. → „ready“ oder „later“ */
  void load(String lang, Radio.Result<Object> r) {
    if (able()) packet(lang, r); else r.fail("failed", "Das geht auf diesem Gerät nicht.");
  }
  @TargetApi(33)
  private void packet(String lang, Radio.Result<Object> r) {
    SpeechRecognizer s = SpeechRecognizer.createOnDeviceSpeechRecognizer(context);
    boolean[] over = {false};
    Shell.Then<String> done = state -> {
      if (over[0]) return;
      over[0] = true; s.destroy();
      if (state == null) r.fail("failed", "Das Sprachpaket ließ sich nicht laden."); else r.ok(Bridge.json("state", state));
    };
    if (Build.VERSION.SDK_INT < 34) { s.triggerModelDownload(intent(lang)); main.postDelayed(() -> done.run("later"), ANSWER); return; } // ohne Rückmeldung
    main.postDelayed(() -> done.run("later"), over, LOAD);
    s.triggerModelDownload(intent(lang), main::post, new ModelDownloadListener() {
      @Override public void onProgress(int percent) { main.removeCallbacksAndMessages(over); main.postDelayed(() -> done.run("later"), over, STUCK); events.speechLoad(percent); }
      @Override public void onSuccess() { done.run("ready"); }
      @Override public void onScheduled() { done.run("later"); }
      @Override public void onError(int error) { Log.w("Accanto", "Sprachpaket: Fehler " + error); done.run(null); }
    });
  }

  // ---- Erkennen ----

  /** Erst vormerken, dann nach dem Recht fragen: Währenddessen kann der Auftrag schon wieder abgesagt sein. */
  void want(String job) { stop(null); wanted = job; }
  void start(String job, String lang, Radio.Result<Object> r) {
    if (!job.equals(wanted)) { r.fail("stopped", "Abgebrochen."); return; }
    if (!able()) { r.fail("failed", "Das geht auf diesem Gerät nicht."); return; }
    try { run = new Run(job, lang); } catch (IOException | ErrnoException e) { r.fail("failed", "Das hat nicht geklappt."); return; }
    run.listen(); r.ok(null);
  }
  /** Bestätigt erst, wenn alles in der Leitung ist. */
  void feed(String job, byte[] pcm, Radio.Result<Object> r) { if (known(job, r)) run.feed(pcm, r); }
  void end(String job, Radio.Result<Object> r) { if (known(job, r)) run.end(r); }
  private boolean known(String job, Radio.Result<Object> r) {
    if (run != null && run.job.equals(job)) return true;
    r.fail("stopped", "Abgebrochen."); return false;
  }
  /** @param job null: was auch immer gerade läuft */
  void stop(String job) {
    if (job == null || job.equals(wanted)) wanted = null;
    if (run != null && (job == null || run.job.equals(job))) { run.fail("stopped"); run = null; }
  }

  /**
   * Ein Stück einer Aufnahme, siehe src/platform/pieces.js. Das Leseende der Leitung bleibt auch hier offen: Hört eine Erkennung mittendrin auf (nach einer Pause, oder weil sie keine Abschnitte kennt), liest die nächste dort weiter.
   */
  @TargetApi(33)
  private final class Run {
    final String job; private final String lang;
    private final ParcelFileDescriptor out, in;
    private final FileInputStream left; // nur für available()
    private final Heard heard = new Heard();
    private SpeechRecognizer recognizer;
    private boolean listening, closed;
    private int busy, empty;
    private volatile long written; // Bytes
    private long startedAt, seenAt, sign = System.nanoTime(); // gelesen beim Beginn dieser Erkennung, zuletzt gelesen, letztes Lebenszeichen
    private volatile String over; // Ende, mit Grund
    private Radio.Result<Object> then;

    Run(String job, String lang) throws IOException, ErrnoException {
      this.job = job; this.lang = lang;
      ParcelFileDescriptor[] p = ParcelFileDescriptor.createPipe();
      in = p[0]; out = p[1]; left = new FileInputStream(in.getFileDescriptor());
      Os.fcntlInt(out.getFileDescriptor(), OsConstants.F_SETFL, OsConstants.O_WRONLY | OsConstants.O_NONBLOCK);
      main.postDelayed(this::watch, ANSWER);
    }

    void listen() {
      if (over != null) return;
      quiet();
      listening = true; startedAt = read(); sign = System.nanoTime();
      recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context);
      Ear ear = new Ear(); ear.from = recognizer; recognizer.setRecognitionListener(ear);
      recognizer.startListening(intent(lang).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
          .putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY)
          .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, in).putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
          .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT).putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, RATE)
          .putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE));
    }
    private void quiet() { listening = false; if (recognizer != null) { recognizer.destroy(); recognizer = null; } }
    private int waiting() { try { return left.available(); } catch (IOException e) { return 0; } }
    private long read() { return Math.max(0, written - waiting()); }

    void feed(byte[] pcm, Radio.Result<Object> r) {
      pipe.execute(() -> {
        boolean ok = write(pcm);
        main.post(() -> { if (!ok) { if (over == null) fail("failed"); r.fail(over, "Das hat nicht geklappt."); return; } if (!listening && over == null) next(); r.ok(null); });
      });
    }
    private boolean write(byte[] pcm) {
      try {
        StructPollfd p = new StructPollfd(); p.fd = out.getFileDescriptor(); p.events = (short) OsConstants.POLLOUT;
        for (int at = 0; at < pcm.length; ) {
          if (over != null) return false;
          if (Os.poll(new StructPollfd[]{p}, 250) == 0) continue;
          try { int n = Os.write(p.fd, pcm, at, pcm.length - at); at += n; written += n; } catch (ErrnoException e) { if (e.errno != OsConstants.EAGAIN) throw e; }
        }
        return over == null;
      } catch (ErrnoException | IOException e) { return false; }
    }
    void end(Radio.Result<Object> r) {
      if (over != null) { r.fail(over, "Das hat nicht geklappt."); return; } // inzwischen gescheitert
      then = r;
      pipe.execute(() -> { shut(out); main.post(() -> { closed = true; sign = System.nanoTime(); if (!listening && over == null) next(); }); });
    }

    /** Eine Erkennung ist zu Ende: fertig, warten oder mit dem Rest weiter. */
    private void next() {
      quiet();
      if (waiting() == 0) { if (closed) finish(); return; } // sonst geht es weiter, wenn mehr kommt
      if (read() == startedAt && ++empty >= EMPTY_TRIES) { fail("failed"); return; }
      if (read() != startedAt) empty = 0;
      listen();
    }
    private void finish() {
      if (over != null) return;
      over = "done"; clean();
      then.ok(Bridge.json("text", heard.text()));
    }
    void fail(String code) {
      if (over != null) return;
      over = code; clean();
      if (then != null) { then.fail(code, "Das hat nicht geklappt."); then = null; }
    }
    private void clean() { quiet(); pipe.execute(() -> { shut(out); shut(in); }); } // nach dem letzten Schreiben
    private void shut(ParcelFileDescriptor f) { try { f.close(); } catch (IOException e) { Log.w("Accanto", "Leitung schließt nicht"); } }

    /** Scheitert die Verbindung zum Dienst, sagt Android manchmal gar nichts. */
    private void watch() {
      if (over != null) return;
      long read = read();
      if (read != seenAt || !listening || (waiting() == 0 && !closed)) { seenAt = read; sign = System.nanoTime(); }
      boolean late = System.nanoTime() - sign > SILENT * 1_000_000;
      if (late && closed && waiting() == 0 && !heard.text().isEmpty()) finish(); // hat alles gelesen und nur das Ende nicht gemeldet
      else if (late) { Log.w("Accanto", "Spracherkennung antwortet nicht"); fail("failed"); } else main.postDelayed(this::watch, ANSWER);
    }

    private void tell() { sign = System.nanoTime(); events.speech(job, heard.text()); }
    private String best(Bundle b) { ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION); return l == null || l.isEmpty() || l.get(0) == null ? "" : l.get(0); }

    private void segment(Bundle b) { heard.hear(best(b), true); heard.settle(); tell(); }
    private void error(int error) {
      switch (error) {
        case SpeechRecognizer.ERROR_NO_MATCH: case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: heard.settle(); next(); break;
        case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED: case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE: fail("lang"); break;
        case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: case SpeechRecognizer.ERROR_TOO_MANY_REQUESTS:
          if (++busy > BUSY_TRIES) { fail("failed"); break; }
          quiet(); listening = true; main.postDelayed(this::listen, 300); break; // die vorige räumt noch auf
        default: Log.w("Accanto", "Spracherkennung: Fehler " + error); fail("failed");
      }
    }

    /** Lässt nur durch, was von der laufenden Erkennung kommt: Rückrufe einer beendeten können noch unterwegs sein. */
    private final class Ear implements RecognitionListener {
      private SpeechRecognizer from;
      private boolean mine() { return over == null && from == recognizer; }
      @Override public void onReadyForSpeech(Bundle b) { if (mine()) busy = 0; }
      @Override public void onPartialResults(Bundle b) { if (mine() && !best(b).isBlank()) { heard.hear(best(b), false); tell(); } }
      @Override public void onSegmentResults(Bundle b) { if (mine()) segment(b); }
      @Override public void onEndOfSegmentedSession() { if (mine()) { heard.settle(); next(); } }
      @Override public void onResults(Bundle b) { if (mine()) { segment(b); next(); } }
      @Override public void onError(int error) { if (mine()) error(error); }
      @Override public void onBeginningOfSpeech() { }
      @Override public void onRmsChanged(float db) { }
      @Override public void onBufferReceived(byte[] b) { }
      @Override public void onEndOfSpeech() { }
      @Override public void onEvent(int type, Bundle b) { }
    }
  }
}
