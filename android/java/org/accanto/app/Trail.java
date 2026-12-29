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
 * Event log for debugging: what happened when and why, from the shell and from the page (src/core/trace.js) in one sequence. Never content, names or keys.
 * Always in logcat under “Accanto…”; debug versions also write it to files/protokoll.txt. To fetch it: node dev/protokoll.mjs
 */
final class Trail {
  private static final long MAX = 2_000_000; // bytes, then a new file begins; the previous one stays
  private static final ExecutorService writer = Executors.newSingleThreadExecutor();
  private static volatile File dir;

  static void open(Context c) {
    dir = c.getFilesDir();
    if (LogFile.file(c).delete()) note("App", "removed the copy from the last sharing");
    Thread.UncaughtExceptionHandler usual = Thread.getDefaultUncaughtExceptionHandler();
    Thread.setDefaultUncaughtExceptionHandler((t, e) -> { try { crash(t, e); } catch (Throwable ignored) { /* the crash itself is what counts */ } if (usual != null) usual.uncaughtException(t, e); });
  }
  /** At once and on this thread, the process is about to end. Only type and code locations: an exception's message could contain content. */
  private static void crash(Thread t, Throwable e) {
    StringBuilder s = new StringBuilder("CRASH in ").append(t.getName());
    for (int depth = 0; e != null && depth < 4; e = e.getCause(), depth++) {
      s.append(depth == 0 ? ": " : " | cause: ").append(e.getClass().getName());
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
  /** Both files one after the other, the older first: that way the recipient gets a fixed state while writing continues here. */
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
    try (FileOutputStream o = new FileOutputStream(f, true)) { o.write(line.getBytes(StandardCharsets.UTF_8)); } catch (java.io.IOException e) { Log.w("Accanto", "Log: " + e.getClass().getSimpleName()); }
  }
}
