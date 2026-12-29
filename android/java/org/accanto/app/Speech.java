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
 * Voice messages to text, with the Android recogniser that runs on the device (createOnDeviceSpeechRecognizer), never with the other one.
 * It only accepts finished audio instead of the microphone from Android 13. Everything on the main thread, except writing to the pipe.
 */
final class Speech {
  static final String[] RIGHTS = {Manifest.permission.RECORD_AUDIO}; // Android requires this even if the microphone stays off
  private static final int RATE = 16_000, BUSY_TRIES = 12, EMPTY_TRIES = 3;
  private static final long SILENT = 30_000, ANSWER = 5_000, LOAD = 20_000, STUCK = 120_000;

  interface Events { void speech(String job, String text); void speechLoad(int percent); }

  private final Context context;
  private final Events events;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final ExecutorService pipe = Executors.newSingleThreadExecutor();
  private String wanted; // job that should be running now
  private Run run;

  Speech(Context context, Events events) { this.context = context; this.events = events; }

  private boolean able() { return Build.VERSION.SDK_INT >= 33 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context); }
  private static Intent intent(String lang) {
    return new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang).putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
  }

  // ---- What is possible? ----

  /** → {load, langs: [{id, state}]}; langs empty if the recogniser does not reveal it. null: this device cannot do it. */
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
        Map<String, String> states = new LinkedHashMap<>(); // the best first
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
  /** Exactly what was asked for, otherwise the same language from another region. */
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

  /** Has Android download a language pack. → “ready” or “later” */
  void load(String lang, Radio.Result<Object> r) {
    if (able()) packet(lang, r); else r.fail("failed", "not available on this device");
  }
  @TargetApi(33)
  private void packet(String lang, Radio.Result<Object> r) {
    SpeechRecognizer s = SpeechRecognizer.createOnDeviceSpeechRecognizer(context);
    boolean[] over = {false};
    Shell.Then<String> done = state -> {
      if (over[0]) return;
      over[0] = true; s.destroy();
      if (state == null) r.fail("failed", "Couldn’t download the language pack."); else r.ok(Bridge.json("state", state));
    };
    if (Build.VERSION.SDK_INT < 34) { s.triggerModelDownload(intent(lang)); main.postDelayed(() -> done.run("later"), ANSWER); return; } // without feedback
    main.postDelayed(() -> done.run("later"), over, LOAD);
    s.triggerModelDownload(intent(lang), main::post, new ModelDownloadListener() {
      @Override public void onProgress(int percent) { main.removeCallbacksAndMessages(over); main.postDelayed(() -> done.run("later"), over, STUCK); events.speechLoad(percent); }
      @Override public void onSuccess() { done.run("ready"); }
      @Override public void onScheduled() { done.run("later"); }
      @Override public void onError(int error) { Log.w("Accanto", "Language pack: error " + error); done.run(null); }
    });
  }

  // ---- Recognising ----

  /** Register it first, then ask for the permission: meanwhile the job may already have been cancelled. */
  void want(String job) { stop(null); wanted = job; }
  void start(String job, String lang, Radio.Result<Object> r) {
    if (!job.equals(wanted)) { r.fail("stopped", "cancelled"); return; }
    if (!able()) { r.fail("failed", "not available on this device"); return; }
    try { run = new Run(job, lang); } catch (IOException | ErrnoException e) { r.fail("failed", "That didn’t work"); return; }
    run.listen(); r.ok(null);
  }
  /** Only confirms once everything is in the pipe. */
  void feed(String job, byte[] pcm, Radio.Result<Object> r) { if (known(job, r)) run.feed(pcm, r); }
  void end(String job, Radio.Result<Object> r) { if (known(job, r)) run.end(r); }
  private boolean known(String job, Radio.Result<Object> r) {
    if (run != null && run.job.equals(job)) return true;
    r.fail("stopped", "cancelled"); return false;
  }
  /** @param job null: whatever is running right now */
  void stop(String job) {
    if (job == null || job.equals(wanted)) wanted = null;
    if (run != null && (job == null || run.job.equals(job))) { run.fail("stopped"); run = null; }
  }

  /**
   * A piece of a recording, see src/platform/pieces.js. The read end of the pipe stays open here too: if a recogniser stops midway (after a pause, or because it does not know segments), the next one reads on from there.
   */
  @TargetApi(33)
  private final class Run {
    final String job; private final String lang;
    private final ParcelFileDescriptor out, in;
    private final FileInputStream left; // only for available()
    private final Heard heard = new Heard();
    private SpeechRecognizer recognizer;
    private boolean listening, closed;
    private int busy, empty;
    private volatile long written; // bytes
    private long startedAt, seenAt, sign = System.nanoTime(); // read at the start of this recognition, last read, last sign of life
    private volatile String over; // end, with reason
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
        main.post(() -> { if (!ok) { if (over == null) fail("failed"); r.fail(over, "That didn’t work"); return; } if (!listening && over == null) next(); r.ok(null); });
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
      if (over != null) { r.fail(over, "That didn’t work"); return; } // failed in the meantime
      then = r;
      pipe.execute(() -> { shut(out); main.post(() -> { closed = true; sign = System.nanoTime(); if (!listening && over == null) next(); }); });
    }

    /** A recognition has ended: finished, wait or continue with the rest. */
    private void next() {
      quiet();
      if (waiting() == 0) { if (closed) finish(); return; } // otherwise it continues when more comes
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
      if (then != null) { then.fail(code, "That didn’t work"); then = null; }
    }
    private void clean() { quiet(); pipe.execute(() -> { shut(out); shut(in); }); } // after the last write
    private void shut(ParcelFileDescriptor f) { try { f.close(); } catch (IOException e) { Log.w("Accanto", "Pipe does not close"); } }

    /** If the connection to the service fails, Android sometimes says nothing at all. */
    private void watch() {
      if (over != null) return;
      long read = read();
      if (read != seenAt || !listening || (waiting() == 0 && !closed)) { seenAt = read; sign = System.nanoTime(); }
      boolean late = System.nanoTime() - sign > SILENT * 1_000_000;
      if (late && closed && waiting() == 0 && !heard.text().isEmpty()) finish(); // has read everything and just not reported the end
      else if (late) { Log.w("Accanto", "Speech recognition does not answer"); fail("failed"); } else main.postDelayed(this::watch, ANSWER);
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
          quiet(); listening = true; main.postDelayed(this::listen, 300); break; // the previous one is still cleaning up
        default: Log.w("Accanto", "Speech recognition: error " + error); fail("failed");
      }
    }

    /** Only lets through what comes from the current recognition: callbacks of an ended one may still be on their way. */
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
