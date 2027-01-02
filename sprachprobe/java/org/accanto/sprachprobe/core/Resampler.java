package org.accanto.sprachprobe.core;

import java.util.Arrays;

/** Any sampling rate → 16 kHz, piece by piece, with a low-pass filter (windowed sinc) so that high notes do not come back as noise. */
public final class Resampler {
  private static final int ZEROS = 16;
  private final int up, down, half; // out = in · up / down; half: samples the filter reaches to each side
  private final float[][] filter; // one per position between two samples
  private float[] held; private int filled; // begins with silence, so that the first sample has a neighbourhood too
  private long phase; // position of the next output in held, in 1/up samples

  public Resampler(int rate) {
    int g = gcd(rate, Pieces.RATE);
    up = Pieces.RATE / g; down = rate / g;
    double cut = Math.min(1, (double) Pieces.RATE / rate) * .94;
    half = (int) Math.ceil(ZEROS / cut); filter = new float[up][2 * half];
    for (int p = 0; p < up; p++) {
      double sum = 0; double[] f = new double[2 * half];
      for (int k = 0; k < f.length; k++) { double x = k - half + 1 - (double) p / up, w = Math.abs(x) >= half ? 0 : .5 + .5 * Math.cos(Math.PI * x / half); sum += f[k] = w * (x == 0 ? 1 : Math.sin(Math.PI * cut * x) / (Math.PI * cut * x)); }
      for (int k = 0; k < f.length; k++) filter[p][k] = (float) (f[k] / sum);
    }
    held = new float[2 * half]; filled = half - 1; phase = (long) (half - 1) * up;
  }
  private static int gcd(int a, int b) { return b == 0 ? a : gcd(b, a % b); }

  public short[] add(short[] in, int n) {
    if (held.length < filled + n) held = Arrays.copyOf(held, filled + n);
    for (int i = 0; i < n; i++) held[filled++] = in[i];
    short[] out = new short[(int) ((long) filled * up / down) + 1]; int m = 0;
    for (; phase / up + half < filled; phase += down) {
      int at = (int) (phase / up) - half + 1; float[] f = filter[(int) (phase % up)]; float sum = 0;
      for (int k = 0; k < f.length; k++) sum += f[k] * held[at + k];
      out[m++] = (short) Math.max(-32768, Math.min(32767, Math.round(sum)));
    }
    int gone = (int) Math.min(filled, Math.max(0, phase / up - half + 1));
    System.arraycopy(held, gone, held, 0, filled -= gone); phase -= (long) gone * up;
    return Arrays.copyOf(out, m);
  }
  /** What is still inside. */
  public short[] end() { return add(new short[half], half); }
}
