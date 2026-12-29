package org.accanto.link;

/** At most max operations per time span (Android throttles scans after the fifth start in 30 s, for example). */
public final class Budget {
  private final long[] at;
  private final long span;
  private int used;

  public Budget(int max, long span) { at = new long[max]; this.span = span; }

  /** Milliseconds until another one is allowed; 0 = now. */
  public long delay(long now) { return used < at.length ? 0 : Math.max(0, at[used % at.length] + span - now); }

  public boolean take(long now) {
    if (delay(now) > 0) return false;
    at[used % at.length] = now;
    used = used + 1 < 2 * at.length ? used + 1 : at.length; // avoid overflow, keep the ring position
    return true;
  }
}
