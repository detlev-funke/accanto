package org.accanto.link;

import java.util.Iterator;
import java.util.LinkedHashMap;

/** Recently seen IDs with their device. Limited, so that made-up IDs flood neither memory nor UI. */
public final class Seen<D> {
  static final int MAX = 256, REPORTS = 50;
  static final long EVERY = 2_000, CALM = 8_000, KEEP = 180_000;

  private static final class Entry<D> { D device; long at, told; }
  private final LinkedHashMap<String, Entry<D>> entries = new LinkedHashMap<>(16, .75f, true);
  private final Budget reports = new Budget(REPORTS, 1_000);

  public boolean calm; // Nobody is looking: report known ones less often, new ones at once

  /** Remembers the device; true if the sighting should be reported. */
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

  /** Never seen or not for a long time */
  public boolean isNew(String id, long now) { return device(id, now) == null; }
  /** Report all again at the next sighting: someone new is listening. */
  public void retell() { for (Entry<D> e : entries.values()) e.told = Math.min(e.told, e.at - CALM); }

  public D device(String id, long now) {
    Entry<D> e = entries.get(id);
    return e == null || now - e.at > KEEP ? null : e.device;
  }

  /** Last seen, 0 = never */
  public long at(String id) { Entry<D> e = entries.get(id); return e == null ? 0 : e.at; }

  /** Nobody answers under this ID any more. If it does turn up again, it counts as new and is reported at once. */
  public void forget(String id) { entries.remove(id); }

  public void clear() { entries.clear(); }
}
