package org.accanto.link;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.LongSupplier;

/**
 * Hört an allen Relays mit, während die Seite schläft, und sagt nur: Da ist etwas Neues. Holen und lesen muss es die Seite.
 * Umschläge sind rückdatiert, am Datum erkennt man Neues nicht. Deshalb merkt sich {@link #known}, was beim Einschlafen schon da war.
 */
public final class Ears {
  /** Aufrufe von beliebigen Threads */
  public interface Owner {
    /** Alle haben geantwortet oder es versucht; live hören zu. */
    void ready(int live);
    void news();
    /** Ein anderes meiner Geräte hat etwas geändert; hat Zeit. */
    void slow();
  }
  static final int KNOWN = 20_000;

  private final Owner owner;
  private final LongSupplier clock; // Sekunden
  private final List<Ear> ears = new ArrayList<>();
  private final Map<Long, Boolean> known = new LinkedHashMap<>() {
    private static final long serialVersionUID = 1;
    @Override protected boolean removeEldestEntry(Map.Entry<Long, Boolean> e) { return size() > KNOWN; }
  };
  private boolean told, closed, stirred;

  public Ears(List<String> relays, List<String> filters, String slow, Owner owner, LongSupplier clock) {
    this.owner = owner; this.clock = clock;
    for (String url : relays) ears.add(new Ear(this, url, filters, slow));
  }
  public void start() { for (Ear e : ears) { Thread t = new Thread(e, "accanto-relay"); t.setDaemon(true); t.start(); } }
  /** close, again und ping kehren sofort zurück und dürfen vom Hauptthread kommen. Je Relay ein eigener Thread: Ein hängendes hält die anderen nicht auf. */
  public void close() { synchronized (this) { closed = true; } for (Ear e : ears) e.end(); work(Ear::close); }
  public void again() { work(Ear::again); }
  public void ping() { work(Ear::ping); }
  private void work(java.util.function.Consumer<Ear> task) { for (Ear e : ears) { Thread t = new Thread(() -> task.accept(e), "accanto-relay-ruf"); t.setDaemon(true); t.start(); } }
  /** Seit ready kam etwas Neues. */
  public synchronized boolean stirred() { return stirred; }
  /** Nicht länger auf stumme Relays warten. */
  public void enough() { int n; synchronized (this) { if (told || closed) return; told = true; n = live(); } owner.ready(n); }

  private int live() { int n = 0; for (Ear e : ears) if (e.live) n++; return n; }
  long now() { return clock.getAsLong(); }

  void state(Ear ear, boolean live) {
    synchronized (this) {
      ear.live = live; ear.settled = true;
      if (told) return;
      for (Ear e : ears) if (!e.settled) return;
    }
    enough();
  }
  void event(long id) {
    synchronized (this) { if (known.put(id, true) != null || !told || closed) return; stirred = true; } // vorher ist die Seite noch wach und bekommt es selbst
    owner.news();
  }
  void cut() { synchronized (this) { if (!told || closed) return; stirred = true; } owner.news(); }
  void slow() { synchronized (this) { if (closed) return; } owner.slow(); }
}
