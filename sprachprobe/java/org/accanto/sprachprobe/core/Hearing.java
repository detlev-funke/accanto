package org.accanto.sprachprobe.core;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.function.IntConsumer;

/** One run over a whole recording. Everything apart from Android, so that it can be checked on a computer too. */
public final class Hearing {
  private static final int SECONDS = 28;
  public String text = "";
  public long openMs, hearMs, soundMs;

  /** @param progress percent */
  public static Hearing run(String model, File pcm, int threads, IntConsumer progress) throws IOException {
    Hearing h = new Hearing(); long start = System.nanoTime(), at = Native.open(model);
    if (at == 0) throw new IOException("model");
    h.openMs = (System.nanoTime() - start) / 1_000_000; progress.accept(0);
    try (InputStream in = new BufferedInputStream(new FileInputStream(pcm))) {
      StringBuilder all = new StringBuilder(); Pieces pieces = new Pieces(in, SECONDS); long done = 0; start = System.nanoTime();
      for (short[] p; (p = pieces.next()) != null; progress.accept((int) (done * 200 / pcm.length()))) {
        float[] sound = new float[Math.max(p.length, Pieces.RATE)]; // at least one second
        for (int i = 0; i < p.length; i++) sound[i] = p[i] / 32768f;
        byte[] text = Native.hear(at, sound, threads);
        if (text == null) throw new IOException("recognition");
        String s = new String(text, StandardCharsets.UTF_8).trim();
        if (!s.isEmpty()) all.append(all.length() > 0 ? " " : "").append(s);
        done += p.length;
      }
      h.hearMs = (System.nanoTime() - start) / 1_000_000; h.soundMs = done * 1000 / Pieces.RATE; h.text = all.toString();
      return h;
    } finally { Native.close(at); }
  }
  /** VmHWM from /proc/self/status: the most memory this process ever had, in MB */
  public static int peak(String status) {
    for (String line : status.split("\n")) if (line.startsWith("VmHWM:")) return (int) Math.round(Long.parseLong(line.replaceAll("\\D", "")) / 1024.);
    return 0;
  }
}
