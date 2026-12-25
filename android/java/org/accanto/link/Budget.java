package org.accanto.link;

/** Höchstens max Vorgänge je Zeitspanne (Android bremst z. B. Suchen nach dem fünften Start in 30 s aus). */
public final class Budget {
  private final long[] at;
  private final long span;
  private int used;

  public Budget(int max, long span) { at = new long[max]; this.span = span; }

  /** Millisekunden, bis wieder einer erlaubt ist; 0 = jetzt. */
  public long delay(long now) { return used < at.length ? 0 : Math.max(0, at[used % at.length] + span - now); }

  public boolean take(long now) {
    if (delay(now) > 0) return false;
    at[used % at.length] = now;
    used = used + 1 < 2 * at.length ? used + 1 : at.length; // Überlauf vermeiden, Ringstelle behalten
    return true;
  }
}
