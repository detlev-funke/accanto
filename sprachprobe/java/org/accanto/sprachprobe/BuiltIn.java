package org.accanto.sprachprobe;

import android.annotation.TargetApi;
import android.content.Context;
import android.content.Intent;
import android.media.AudioFormat;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Locale;
import org.accanto.link.Heard;
import org.accanto.sprachprobe.core.Pieces;

/** The same recording through the recogniser that Android brings along, the way Accanto uses it (android/…/Speech.java): only the one on the device, from Android 13. Main thread. */
@TargetApi(33) final class BuiltIn {
  interface Then { void done(String text, long ms, String why); }
  private static final int SECONDS = 15; private static final long SILENT = 30_000;

  private final Context context; private final Then then; private final InputStream in; private final Pieces pieces;
  private final Handler main = new Handler(Looper.getMainLooper()); private final Heard heard = new Heard();
  private final long start = SystemClock.elapsedRealtime();
  private SpeechRecognizer recognizer; private ParcelFileDescriptor pipe; private FileInputStream left;
  private int busy, empty, before; private boolean over;

  static boolean able(Context c) { return Build.VERSION.SDK_INT >= 33 && SpeechRecognizer.isOnDeviceRecognitionAvailable(c); }

  BuiltIn(Context context, File pcm, Then then) throws IOException { this.context = context; this.then = then; in = new BufferedInputStream(new FileInputStream(pcm)); pieces = new Pieces(in, SECONDS); piece(); }

  private void piece() {
    shut(); empty = busy = 0;
    try {
      short[] p = pieces.next();
      if (p == null) { end(null); return; }
      byte[] b = new byte[p.length * 2]; for (int i = 0; i < p.length; i++) { b[2 * i] = (byte) p[i]; b[2 * i + 1] = (byte) (p[i] >> 8); }
      ParcelFileDescriptor[] both = ParcelFileDescriptor.createPipe(); pipe = both[0]; left = new FileInputStream(pipe.getFileDescriptor());
      new Thread(() -> { try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(both[1])) { out.write(b); } catch (IOException e) { /* nobody reads any more */ } }).start();
      main.postDelayed(this::listen, 50); // the pipe fills up
    } catch (IOException e) { end("Die Aufnahme ließ sich nicht lesen"); }
  }
  private int waiting() { try { return left.available(); } catch (IOException e) { return 0; } }
  private void listen() {
    if (over) return;
    quiet(); before = waiting(); alive();
    recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context); recognizer.setRecognitionListener(new Ear(recognizer));
    recognizer.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag()).putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        .putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY).putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, pipe)
        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1).putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT).putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, Pieces.RATE)
        .putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE));
  }
  /** Some stop after a pause: the next one reads on from there. */
  private void next() {
    quiet(); int now = waiting();
    if (now == 0) { piece(); return; }
    if (now == before && ++empty >= 3) { end("Die eingebaute Erkennung nimmt den Ton nicht an"); return; }
    listen();
  }
  private void alive() { main.removeCallbacksAndMessages(null); main.postDelayed(() -> end("Die eingebaute Erkennung antwortet nicht"), SILENT); }
  private void quiet() { if (recognizer != null) { recognizer.destroy(); recognizer = null; } }
  private void shut() { try { if (pipe != null) pipe.close(); } catch (IOException e) { /* gone */ } pipe = null; }
  private void end(String why) {
    if (over) return;
    over = true; main.removeCallbacksAndMessages(null); quiet(); shut(); try { in.close(); } catch (IOException e) { /* gone */ }
    then.done(heard.text(), SystemClock.elapsedRealtime() - start, why);
  }
  void stop() { over = true; main.removeCallbacksAndMessages(null); quiet(); shut(); }

  private static String best(Bundle b) { ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION); return l == null || l.isEmpty() || l.get(0) == null ? "" : l.get(0); }
  /** Only lets through what comes from the current recognition: callbacks of an ended one may still be on their way. */
  private final class Ear implements RecognitionListener {
    private final SpeechRecognizer from;
    Ear(SpeechRecognizer from) { this.from = from; }
    private boolean late() { return over || from != recognizer; }
    @Override public void onPartialResults(Bundle b) { if (late()) return; alive(); if (!best(b).isBlank()) heard.hear(best(b), false); }
    @Override public void onSegmentResults(Bundle b) { if (late()) return; alive(); heard.hear(best(b), true); heard.settle(); }
    @Override public void onEndOfSegmentedSession() { if (late()) return; heard.settle(); next(); }
    @Override public void onResults(Bundle b) { if (late()) return; heard.hear(best(b), true); heard.settle(); next(); }
    @Override public void onError(int error) {
      if (late()) return;
      switch (error) {
        case SpeechRecognizer.ERROR_NO_MATCH: case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: heard.settle(); next(); break;
        case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED: case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE: end("Für die Sprache des Handys fehlt das Sprachpaket der eingebauten Erkennung"); break;
        case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: case SpeechRecognizer.ERROR_TOO_MANY_REQUESTS: if (++busy > 12) end("Die eingebaute Erkennung ist beschäftigt"); else { quiet(); main.postDelayed(BuiltIn.this::listen, 300); } break;
        default: end("Die eingebaute Erkennung meldet Fehler " + error);
      }
    }
    @Override public void onReadyForSpeech(Bundle b) { if (!late()) busy = 0; }
    @Override public void onBeginningOfSpeech() { }
    @Override public void onRmsChanged(float db) { }
    @Override public void onBufferReceived(byte[] b) { }
    @Override public void onEndOfSpeech() { }
    @Override public void onEvent(int type, Bundle b) { }
  }
}
