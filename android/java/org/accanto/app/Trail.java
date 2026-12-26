package org.accanto.app;

import android.content.Context;
import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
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

  static void open(Context c) {
    dir = c.getFilesDir();
    if (LogFile.file(c).delete()) note("App", "Abschrift vom letzten Teilen entfernt");
    Thread.UncaughtExceptionHandler usual = Thread.getDefaultUncaughtExceptionHandler();
    Thread.setDefaultUncaughtExceptionHandler((t, e) -> { try { crash(t, e); } catch (Throwable ignored) { /* der Absturz selbst zählt */ } if (usual != null) usual.uncaughtException(t, e); });
  }
  /** Sofort und auf diesem Thread, der Prozess endet gleich. Nur Art und Fundstellen: In der Meldung einer Ausnahme könnten Inhalte stehen. */
  private static void crash(Thread t, Throwable e) {
    StringBuilder s = new StringBuilder("ABSTURZ in ").append(t.getName());
    for (int depth = 0; e != null && depth < 4; e = e.getCause(), depth++) {
      s.append(depth == 0 ? ": " : " | Ursache: ").append(e.getClass().getName());
      StackTraceElement[] at = e.getStackTrace();
      for (int i = 0, own = 0; i < at.length && own < 6; i++) if (i < 3 || at[i].getClassName().startsWith("org.accanto")) { s.append(" < ").append(at[i].getClassName().replaceAll(".*\\.", "")).append('.').append(at[i].getMethodName()).append(':').append(at[i].getLineNumber()); if (i >= 3) own++; }
    }
    write(dir, stamp(System.currentTimeMillis()) + " App: " + s + "\n");
  }
  private static String stamp(long at) { return new SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.ROOT).format(new Date(at)); }

  static void note(String area, String text) {
    Log.i("Accanto" + area, text);
    File d = dir;
    if (d == null) return;
    long at = System.currentTimeMillis();
    writer.execute(() -> write(d, stamp(at) + " " + area + ": " + text.replace('\n', ' ') + "\n"));
  }
  /** Beide Dateien hintereinander, die ältere zuerst: So bekommt der Empfänger einen festen Stand, während hier weitergeschrieben wird. */
  static synchronized void copy(File to) throws java.io.IOException {
    try (FileOutputStream out = new FileOutputStream(to)) {
      byte[] b = new byte[65536];
      for (String name : new String[]{"protokoll-alt.txt", "protokoll.txt"}) {
        File f = new File(dir, name);
        if (f.exists()) try (FileInputStream in = new FileInputStream(f)) { for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n); }
      }
    }
  }
  private static synchronized void write(File d, String line) {
    File f = new File(d, "protokoll.txt");
    if (f.length() > MAX && !f.renameTo(new File(d, "protokoll-alt.txt"))) return;
    try (FileOutputStream o = new FileOutputStream(f, true)) { o.write(line.getBytes(StandardCharsets.UTF_8)); } catch (java.io.IOException e) { Log.w("Accanto", "Protokoll: " + e.getClass().getSimpleName()); }
  }
}
