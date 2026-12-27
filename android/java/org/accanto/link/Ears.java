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
  private boolean told, closed, stirred, thrifty;
  private Ear keeper; // sparsam: der eine, der verbunden bleibt
  /** Je Relay: wie oft es uns angestoßen hat und wie lange wir schon zuhören (Sekunden). Jeder Anstoß weckt Handy und Mobilfunk. Gilt über einzelne Schlafzeiten hinaus. */
  private static final Map<String, long[]> HABITS = new java.util.HashMap<>();
  private static final long ENOUGH = 10 * 60; // so lange beobachten, bevor es zählt

  public Ears(List<String> relays, List<String> filters, String slow, Owner owner, LongSupplier clock) {
    this.owner = owner; this.clock = clock;
    for (String url : relays) ears.add(new Ear(this, url, filters, slow));
  }
  public void start() { for (Ear e : ears) { Thread t = new Thread(e, "accanto-relay"); t.setDaemon(true); t.start(); } }
  /** close, again und ping kehren sofort zurück und dürfen vom Hauptthread kommen. Je Relay ein eigener Thread: Ein hängendes hält die anderen nicht auf. */
  public void close() { synchronized (this) { closed = true; } for (Ear e : ears) e.end(); work(Ear::close); }
  public void again() { work(Ear::again); }
  /** Nachfragen, ob die Verbindungen noch leben. Das Handy sollte so lange wach bleiben. */
  public void ping() { work(e -> { if (!e.isParked()) e.ping(); }); }
  public static final int ECHO = 8_000;
  /**
   * Über Mobilfunk: Nur ein Relay hält die Verbindung, das ruhigste. Umschläge liegen sonst auf allen, die anderen werden nur ab und zu abgefragt ({@link #round}).
   * Reißt die Verbindung ab, springen alle ein, bis wieder eine steht.
   */
  public void thrifty(boolean on) {
    synchronized (this) { if (thrifty == on || closed) return; thrifty = on; keeper = null; if (on) for (Ear e : best()) if (e.live) { keeper = e; break; } }
    settle();
  }
  /** Bei den geparkten nachsehen und, falls nötig, ein ruhigeres Relay nehmen */
  public void round() {
    synchronized (this) {
      if (!thrifty || closed || keeper == null) return;
      Ear next = best().get(0);
      if (next != keeper) wanted = next; // erst wenn es steht, legt das alte auf
    }
    settle();
    work(Ear::look);
  }
  private Ear wanted;
  private final Map<Ear, Long> since = new java.util.HashMap<>();
  private void settle() { work(e -> { boolean was, live; synchronized (this) { was = e.isParked(); live = e.live; e.parked = thrifty && keeper != null && e != keeper && e != wanted; } if (was != e.parked) e.turned(live); }); }
  private void count(Ear e) { Long at = since.remove(e); if (at != null) habit(e)[1] += Math.max(0, now() - at); if (e.live && !e.isParked()) since.put(e, now()); }
  private static long[] habit(Ear e) { synchronized (HABITS) { return HABITS.computeIfAbsent(e.name(), k -> new long[2]); } }
  synchronized void nudged(Ear e) { habit(e)[0]++; }
  /** Erst alle kennenlernen, dann das mit den seltensten Anstößen */
  private List<Ear> best() {
    for (Ear e : ears) count(e);
    List<Ear> all = new ArrayList<>(ears);
    all.sort(java.util.Comparator.comparingDouble(e -> { long[] h = habit(e); return h[1] < ENOUGH ? -1 : (double) h[0] / h[1]; }));
    return all;
  }
  private void work(java.util.function.Consumer<Ear> task) { for (Ear e : ears) { Thread t = new Thread(() -> task.accept(e), "accanto-relay-ruf"); t.setDaemon(true); t.start(); } }
  /** Seit ready kam etwas Neues. */
  public synchronized boolean stirred() { return stirred; }
  /** Nicht länger auf stumme Relays warten. */
  public void enough() { int n; synchronized (this) { if (told || closed) return; told = true; n = live(); } owner.ready(n); }

  private int live() { int n = 0; for (Ear e : ears) if (e.live) n++; return n; }
  long now() { return clock.getAsLong(); }

  void state(Ear ear, boolean live) {
    synchronized (this) {
      ear.live = live; count(ear);
      ear.settled = true;
      if (thrifty && !closed) {
        if (live && (keeper == null || ear == wanted)) { keeper = ear; wanted = null; settle(); }
        else if (!live && ear == keeper) { keeper = null; wanted = null; settle(); }
        else if (!live && ear == wanted) { wanted = null; settle(); }
      }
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
