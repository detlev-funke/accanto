package org.accanto.app;

import android.annotation.TargetApi;
import android.app.ActivityOptions;
import android.app.PendingIntent;
import android.content.Context;
import android.icu.util.ULocale;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.util.Log;
import android.util.SparseArray;
import android.view.textclassifier.TextClassificationManager;
import android.view.textclassifier.TextLanguage;
import android.view.translation.TranslationCapability;
import android.view.translation.TranslationContext;
import android.view.translation.TranslationManager;
import android.view.translation.TranslationRequest;
import android.view.translation.TranslationRequestValue;
import android.view.translation.TranslationResponse;
import android.view.translation.TranslationResponseValue;
import android.view.translation.TranslationSpec;
import android.view.translation.Translator;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Messages into one's own language, with the translation service of Android from version 12, and only through its calls for translation on the device (…OnDevice…).
 * The maker of the phone provides the service; where there is none, nothing is offered. Everything on one thread of its own, because Android may take seconds to answer.
 */
final class Tongue {
  private final Context context;
  private final ExecutorService work = Executors.newSingleThreadExecutor();
  private final Map<String, TranslationCapability> pairs = new HashMap<>(); // original language → what leads to the language last asked about
  private volatile Job job; // only one runs at a time

  Tongue(Context context) { this.context = context; }

  /** Android fails in different ways when the service is missing or dies; the page only needs to know that it did not work. */
  private void quietly(Runnable run, Runnable failed) {
    work.execute(() -> { try { run.run(); } catch (RuntimeException e) { Log.w("Accanto", "Translation: " + e.getClass().getSimpleName()); failed.run(); } });
  }
  @TargetApi(31)
  private TranslationManager manager() { return context.getSystemService(TranslationManager.class); }
  private static String tag(ULocale l) { return l.toLanguageTag(); }
  private static String base(String tag) { return ULocale.forLanguageTag(tag).getLanguage(); }

  /** → {load, langs: [{id, state}]} or null: nothing here leads to this language */
  void info(String to, Radio.Result<Object> r) {
    if (Build.VERSION.SDK_INT < 31) r.ok(null); else quietly(() -> r.ok(look(to)), () -> r.ok(null));
  }
  @TargetApi(31)
  private JSONObject look(String to) {
    TranslationManager m = manager(); pairs.clear();
    if (m == null) return null;
    JSONArray langs = new JSONArray(); boolean missing = false;
    for (TranslationCapability c : m.getOnDeviceTranslationCapabilities(TranslationSpec.DATA_FORMAT_TEXT, TranslationSpec.DATA_FORMAT_TEXT)) {
      if (c.getState() == TranslationCapability.STATE_NOT_AVAILABLE || !base(to).equals(c.getTargetSpec().getLocale().getLanguage())) continue;
      String from = tag(c.getSourceSpec().getLocale()); boolean ready = c.getState() == TranslationCapability.STATE_ON_DEVICE;
      if (!ready && pairs.containsKey(from)) continue;
      pairs.put(from, c); missing |= !ready;
      langs.put(Bridge.json("id", from, "state", ready ? "ready" : "missing"));
    }
    return langs.length() == 0 ? null : Bridge.json("load", missing && m.getOnDeviceTranslationSettingsActivityIntent() != null ? "settings" : "", "langs", langs);
  }

  /** Language packs are up to the service: its settings open. */
  void settings(Radio.Result<Object> r) {
    if (Build.VERSION.SDK_INT < 31) r.fail("failed", "not available on this device"); else quietly(() -> { show(); r.ok(null); }, () -> r.fail("failed", "That didn’t work"));
  }
  @TargetApi(31)
  private void show() {
    PendingIntent p = manager().getOnDeviceTranslationSettingsActivityIntent();
    Bundle may = Build.VERSION.SDK_INT < 34 ? null : ActivityOptions.makeBasic().setPendingIntentBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED).toBundle(); // otherwise Android opens nothing
    try { p.send(context, 0, null, null, null, null, may); } catch (PendingIntent.CanceledException e) { throw new IllegalStateException(e); }
  }

  /**
   * → {lang, sure: 0…1} or null. The rules for Android phones (CDD 9.8.6) do not let the system pass on what it is given to classify, except when someone agrees each time.
   */
  void detect(String text, Radio.Result<Object> r) {
    quietly(() -> {
      TextLanguage x = context.getSystemService(TextClassificationManager.class).getTextClassifier().detectLanguage(new TextLanguage.Request.Builder(text).build());
      if (x.getLocaleHypothesisCount() == 0) { r.ok(null); return; }
      ULocale best = x.getLocale(0); r.ok(Bridge.json("lang", tag(best), "sure", x.getConfidenceScore(best)));
    }, () -> r.ok(null));
  }

  /** → {texts}, in the same order */
  void run(String id, String from, List<String> texts, Radio.Result<Object> r) {
    if (Build.VERSION.SDK_INT < 31) { r.fail("failed", "not available on this device"); return; }
    stop(null);
    Job j = new Job(id, texts, r); job = j;
    quietly(() -> j.start(pairs.get(from)), () -> j.fail("failed"));
  }
  /** @param id null: whatever is running right now */
  void stop(String id) { Job j = job; if (j != null && (id == null || j.id.equals(id))) { job = null; j.stop.cancel(); work.execute(() -> j.fail("stopped")); } }

  @TargetApi(31)
  private final class Job {
    final String id; final CancellationSignal stop = new CancellationSignal();
    private final List<String> texts; private final Radio.Result<Object> then;
    private Translator translator; private boolean over;

    Job(String id, List<String> texts, Radio.Result<Object> then) { this.id = id; this.texts = texts; this.then = then; }

    void start(TranslationCapability c) {
      if (over) return;
      if (c == null || c.getState() != TranslationCapability.STATE_ON_DEVICE) { fail("lang"); return; }
      manager().createOnDeviceTranslator(new TranslationContext.Builder(c.getSourceSpec(), c.getTargetSpec()).build(), work, t -> { try { ask(t); } catch (RuntimeException e) { fail("failed"); } });
    }
    private void ask(Translator t) {
      translator = t;
      if (over) { clean(); return; }
      if (t == null) { fail("failed"); return; }
      List<TranslationRequestValue> list = new ArrayList<>();
      for (String s : texts) list.add(TranslationRequestValue.forText(s));
      t.translate(new TranslationRequest.Builder().setTranslationRequestValues(list).build(), stop, work, this::take);
    }
    private void take(TranslationResponse x) {
      if (over || !x.isFinalResponse()) return;
      SparseArray<TranslationResponseValue> found = x.getTranslationResponseValues(); JSONArray out = new JSONArray();
      for (int i = 0; x.getTranslationStatus() == TranslationResponse.TRANSLATION_STATUS_SUCCESS && i < texts.size(); i++) {
        TranslationResponseValue v = found.get(i);
        if (v == null || v.getStatusCode() != TranslationResponseValue.STATUS_SUCCESS || v.getText() == null) break;
        out.put(v.getText().toString());
      }
      if (out.length() < texts.size()) { fail("failed"); return; }
      over = true; clean(); then.ok(Bridge.json("texts", out));
    }
    void fail(String code) { if (over) return; over = true; clean(); then.fail(code, "That didn’t work"); }
    /** Android 12 hands out the same translator again and again, even one that is closed */
    private void clean() { if (translator != null && Build.VERSION.SDK_INT >= 33) try { translator.destroy(); } catch (RuntimeException e) { Log.w("Accanto", "Translator does not close"); } translator = null; }
  }
}
