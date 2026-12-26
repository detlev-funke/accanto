package org.accanto.link;

import java.util.Iterator;
import java.util.LinkedHashMap;

/** Zuletzt gesehene Kennungen mit ihrem Gerät. Begrenzt, damit erfundene Kennungen weder Speicher noch Oberfläche fluten. */
public final class Seen<D> {
  static final int MAX = 256, REPORTS = 50;
  static final long EVERY = 2_000, CALM = 8_000, KEEP = 180_000;

  private static final class Entry<D> { D device; long at, told; }
  private final LinkedHashMap<String, Entry<D>> entries = new LinkedHashMap<>(16, .75f, true);
  private final Budget reports = new Budget(REPORTS, 1_000);

  public boolean calm; // Niemand sieht hin: Bekannte seltener melden, Neue sofort

  /** Merkt sich das Gerät; true, wenn die Sichtung gemeldet werden soll. */
  public boolean hit(String id, D device, long now) {
    Entry<D> e = entries.get(id);
    if (e == null) {
      e = new Entry<>(); e.told = now - CALM;
      if (entries.size() >= MAX) { Iterator<?> i = entries.values().iterator(); i.next(); i.remove(); }
      entries.put(id, e);
    }
    e.device = device; e.at = now;
    if (now - e.told < (calm ? CALM : EVERY) || !reports.take(now)) return false;
    e.told = now;
    return true;
  }

  /** Noch nie oder lange nicht gesehen */
  public boolean isNew(String id, long now) { return device(id, now) == null; }
  /** Bei der nächsten Sichtung alle wieder melden: Es hört jemand Neues zu. */
  public void retell() { for (Entry<D> e : entries.values()) e.told = Math.min(e.told, e.at - CALM); }

  public D device(String id, long now) {
    Entry<D> e = entries.get(id);
    return e == null || now - e.at > KEEP ? null : e.device;
  }

  /** Zuletzt gesehen, 0 = nie */
  public long at(String id) { Entry<D> e = entries.get(id); return e == null ? 0 : e.at; }

  /** Unter dieser Kennung antwortet niemand mehr. Taucht sie doch wieder auf, gilt sie als neu und wird sofort gemeldet. */
  public void forget(String id) { entries.remove(id); }

  public void clear() { entries.clear(); }
}
