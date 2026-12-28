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
  private int keep; // so viele bleiben verbunden, 0: alle
  private final java.util.Set<Ear> keepers = new java.util.HashSet<>(), wanted = new java.util.HashSet<>(); // die Verbundenen; und wer eines davon ablösen soll, sobald er steht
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
  /** Nachfragen, ob Verbindungen noch leben, von denen seit so vielen Sekunden nichts kam. @return ob es etwas zu fragen gibt; so lange sollte das Handy wach bleiben */
  public boolean ping(int seconds) {
    boolean any = false;
    for (Ear e : ears) if (e.silent(seconds)) any = true;
    if (any) work(e -> { if (e.silent(seconds)) e.ping(); });
    return any;
  }
  public static final int ECHO = 8_000;
  /**
   * Nur die n ruhigsten Relays halten die Verbindung (0: alle). Umschläge liegen sonst auf allen, die anderen werden nur ab und zu abgefragt ({@link #round}).
   * Reißt eine Verbindung ab, springen alle ein, bis wieder genug stehen.
   */
  public void thrifty(int n) {
    synchronized (this) {
      if (keep == n || closed) return;
      keep = n; keepers.clear(); wanted.clear();
      if (n > 0) for (Ear e : best()) if (e.live && keepers.size() < n) keepers.add(e);
    }
    settle();
  }
  /** Bei den geparkten nachsehen und, falls nötig, ein ruhigeres Relay nehmen */
  public void round() {
    synchronized (this) {
      if (keep == 0 || closed || !enoughKept()) return;
      for (Ear e : best().subList(0, Math.min(keep, ears.size()))) if (!keepers.contains(e)) wanted.add(e); // erst wenn es steht, legt ein altes auf
    }
    settle();
    work(Ear::look);
  }
  private boolean enoughKept() { return keepers.size() >= Math.min(keep, ears.size()); }
  private final Map<Ear, Long> since = new java.util.HashMap<>();
  private void settle() { work(e -> { boolean was, live; synchronized (this) { was = e.isParked(); live = e.live; e.parked = keep > 0 && enoughKept() && !keepers.contains(e) && !wanted.contains(e); } if (was != e.parked) e.turned(live); }); }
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
      if (keep > 0 && !closed) {
        if (live && !enoughKept()) { wanted.remove(ear); keepers.add(ear); settle(); }
        else if (live && wanted.remove(ear)) { List<Ear> order = best(); order.retainAll(keepers); keepers.remove(order.get(order.size() - 1)); keepers.add(ear); settle(); } // das unruhigste geht
        else if (!live && (keepers.remove(ear) | wanted.remove(ear))) settle();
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
