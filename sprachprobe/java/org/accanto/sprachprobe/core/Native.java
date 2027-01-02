package org.accanto.sprachprobe.core;

/** The recogniser in C++, see native/probe.cpp. One library per generation of processors, because the newer instructions are several times as fast. */
public final class Native {
  private Native() { }
  static native long open(String path);
  static native byte[] hear(long at, float[] sound, int threads);
  static native void close(long at);

  /** @param cpuinfo /proc/cpuinfo: only what every core can do counts. → ending of the library */
  public static String variant(String cpuinfo) {
    boolean dot = true, matrix = true, any = false;
    for (String line : cpuinfo.split("\n")) {
      if (!line.startsWith("Features")) continue;
      String f = line.substring(line.indexOf(':') + 1) + " ";
      any = true; dot &= f.contains(" asimddp ") && f.contains(" asimdhp "); matrix &= f.contains(" i8mm ");
    }
    return !any || !dot ? "" : matrix ? "_i8mm" : "_dot";
  }
}
