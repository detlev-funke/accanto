package org.accanto.sprachprobe.core;

import java.io.IOException;
import java.io.InputStream;

/** Cuts a recording (16 bit, lowest byte first, 16 kHz, mono) into pieces, each in a pause in speech. Like Pieces.swift in Accanto. */
public final class Pieces {
  public static final int RATE = 16_000;
  private static final int WINDOW = RATE / 5;
  private final InputStream in;
  private final int most, search;
  private final short[] rest;
  private int filled;
  private boolean over;

  /** @param seconds no piece is longer than that */
  public Pieces(InputStream in, int seconds) { this.in = in; most = seconds * RATE; search = most / 2; rest = new short[most + 1]; }

  /** null: nothing more */
  public short[] next() throws IOException {
    while (!over && filled < rest.length) {
      byte[] raw = in.readNBytes(Math.min(64_000, (rest.length - filled) * 2));
      if (raw.length < 2) { over = true; break; }
      for (int i = 0; i + 1 < raw.length; i += 2) rest[filled++] = (short) (raw[i] & 0xff | raw[i + 1] << 8);
    }
    if (filled == 0) return null;
    int cut = filled <= most ? filled : quietest();
    short[] out = java.util.Arrays.copyOf(rest, cut);
    System.arraycopy(rest, cut, rest, 0, filled -= cut);
    return out;
  }
  /** The middle of the quietest fifth of a second in the second half. */
  private int quietest() {
    long sum = 0, best = Long.MAX_VALUE; int at = most;
    for (int i = most - search; i < most; i++) {
      sum += Math.abs(rest[i]);
      if (i >= most - search + WINDOW) sum -= Math.abs(rest[i - WINDOW]);
      if (i >= most - search + WINDOW - 1 && sum < best) { best = sum; at = i - WINDOW / 2; }
    }
    return at;
  }
}
