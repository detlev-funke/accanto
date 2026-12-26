package org.accanto.app;

import android.content.Context;
import android.util.Log;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Ablaufprotokoll zum Fehlersuchen: was wann geschah und warum, von der Hülle und von der Seite (src/core/trace.js) in einer Reihe. Nie Inhalte, Namen oder Schlüssel.
 * Immer im logcat unter „Accanto…“; Debug-Fassungen schreiben es außerdem in files/protokoll.txt. Abholen: node dev/protokoll.mjs
 */
final class Trail {
  private static final long MAX = 2_000_000; // Byte, dann beginnt eine neue Datei; die vorige bleibt
  private static final ExecutorService writer = Executors.newSingleThreadExecutor();
  private static volatile File dir;

  static void open(Context c) { dir = c.getFilesDir(); }

  static void note(String area, String text) {
    Log.i("Accanto" + area, text);
    File d = dir;
    if (d == null) return;
    long at = System.currentTimeMillis();
    writer.execute(() -> write(d, new SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.ROOT).format(new Date(at)) + " " + area + ": " + text.replace('\n', ' ') + "\n"));
  }
  private static void write(File d, String line) {
    File f = new File(d, "protokoll.txt");
    if (f.length() > MAX && !f.renameTo(new File(d, "protokoll-alt.txt"))) return;
    try (FileOutputStream o = new FileOutputStream(f, true)) { o.write(line.getBytes(StandardCharsets.UTF_8)); } catch (java.io.IOException e) { Log.w("Accanto", "Protokoll: " + e.getClass().getSimpleName()); }
  }
}
