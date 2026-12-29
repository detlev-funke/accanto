package org.accanto.link;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.LongSupplier;

/**
 * Listens in at all relays while the page is asleep, and only says: there is something new. Fetching and reading is up to the page.
 * Envelopes are backdated, so the date does not reveal what is new. That is why {@link #known} remembers what was already there when falling asleep.
 */
public final class Ears {
  /** Calls from any thread */
  public interface Owner {
    /** All have answered or tried; live are listening. */
    void ready(int live);
    void news();
    /** Another of my devices has changed something; no hurry. */
    void slow();
  }
  static final int KNOWN = 20_000;

  private final Owner owner;
  private final LongSupplier clock; // seconds
  private final List<Ear> ears = new ArrayList<>();
  private final Map<Long, Boolean> known = new LinkedHashMap<>() {
    private static final long serialVersionUID = 1;
    @Override protected boolean removeEldestEntry(Map.Entry<Long, Boolean> e) { return size() > KNOWN; }
  };
  private boolean told, closed, stirred;
  private int keep; // this many stay connected, 0: all
  private final java.util.Set<Ear> keepers = new java.util.HashSet<>(), wanted = new java.util.HashSet<>(); // the connected ones; and the one meant to replace one of them as soon as it is up
  /** Per relay: how often it has nudged us and how long we have been listening (seconds). Every nudge wakes phone and mobile connection. Holds beyond individual sleep periods. */
  private static final Map<String, long[]> HABITS = new java.util.HashMap<>();
  private static final long ENOUGH = 10 * 60; // observe for this long before it counts

  public Ears(List<String> relays, List<String> filters, String slow, Owner owner, LongSupplier clock) {
    this.owner = owner; this.clock = clock;
    for (String url : relays) ears.add(new Ear(this, url, filters, slow));
  }
  public void start() { for (Ear e : ears) { Thread t = new Thread(e, "accanto-relay"); t.setDaemon(true); t.start(); } }
  /** close, again and ping return at once and may come from the main thread. One thread per relay: one that hangs does not hold up the others. */
  public void close() { synchronized (this) { closed = true; } for (Ear e : ears) e.end(); work(Ear::close); }
  public void again() { work(Ear::again); }
  /** Ask whether connections are still alive from which nothing has come for this many seconds. @return whether there is anything to ask; the phone should stay awake that long */
  public boolean ping(int seconds) {
    boolean any = false;
    for (Ear e : ears) if (e.silent(seconds)) any = true;
    if (any) work(e -> { if (e.silent(seconds)) e.ping(); });
    return any;
  }
  public static final int ECHO = 8_000;
  /**
   * Only the n quietest relays keep the connection (0: all). Envelopes are on all of them anyway, the others are only polled now and then ({@link #round}).
   * If a connection breaks, all step in until enough are up again.
   */
  public void thrifty(int n) {
    synchronized (this) {
      if (keep == n || closed) return;
      keep = n; keepers.clear(); wanted.clear();
      if (n > 0) for (Ear e : best()) if (e.live && keepers.size() < n) keepers.add(e);
    }
    settle();
  }
  /** Check the parked ones and, if necessary, take a quieter relay */
  public void round() {
    synchronized (this) {
      if (keep == 0 || closed || !enoughKept()) return;
      for (Ear e : best().subList(0, Math.min(keep, ears.size()))) if (!keepers.contains(e)) wanted.add(e); // an old one only hangs up once it is up
    }
    settle();
    work(Ear::look);
  }
  private boolean enoughKept() { return keepers.size() >= Math.min(keep, ears.size()); }
  private final Map<Ear, Long> since = new java.util.HashMap<>();
  private void settle() { settle(false); }
  /** lost: one dropped out, so each of the others looks, even if a replacement was up before its turn came */
  private void settle(boolean lost) { work(e -> { boolean was, live; synchronized (this) { was = e.isParked(); live = e.live; e.parked = keep > 0 && enoughKept() && !keepers.contains(e) && !wanted.contains(e); } if (was != e.parked) e.turned(live); else if (lost) e.look(); }); }
  private void count(Ear e) { Long at = since.remove(e); if (at != null) habit(e)[1] += Math.max(0, now() - at); if (e.live && !e.isParked()) since.put(e, now()); }
  private static long[] habit(Ear e) { synchronized (HABITS) { return HABITS.computeIfAbsent(e.name(), k -> new long[2]); } }
  synchronized void nudged(Ear e) { habit(e)[0]++; }
  /** First get to know them all, then the one with the rarest nudges */
  private List<Ear> best() {
    for (Ear e : ears) count(e);
    List<Ear> all = new ArrayList<>(ears);
    all.sort(java.util.Comparator.comparingDouble(e -> { long[] h = habit(e); return h[1] < ENOUGH ? -1 : (double) h[0] / h[1]; }));
    return all;
  }
  private void work(java.util.function.Consumer<Ear> task) { for (Ear e : ears) { Thread t = new Thread(() -> task.accept(e), "accanto-relay-ruf"); t.setDaemon(true); t.start(); } }
  /** Something new has come since ready. */
  public synchronized boolean stirred() { return stirred; }
  /** Stop waiting for silent relays. */
  public void enough() { int n; synchronized (this) { if (told || closed) return; told = true; n = live(); } owner.ready(n); }

  private int live() { int n = 0; for (Ear e : ears) if (e.live) n++; return n; }
  long now() { return clock.getAsLong(); }

  void state(Ear ear, boolean live) {
    synchronized (this) {
      ear.live = live; count(ear);
      ear.settled = true;
      if (keep > 0 && !closed) {
        if (live && !enoughKept()) { wanted.remove(ear); keepers.add(ear); settle(); }
        else if (live && wanted.remove(ear)) { List<Ear> order = best(); order.retainAll(keepers); keepers.remove(order.get(order.size() - 1)); keepers.add(ear); settle(); } // the busiest one goes
        else if (!live && (keepers.remove(ear) | wanted.remove(ear))) settle(true);
      }
      if (told) return;
      for (Ear e : ears) if (!e.settled) return;
    }
    enough();
  }
  void event(long id) {
    synchronized (this) { if (known.put(id, true) != null || !told || closed) return; stirred = true; } // before that the page is still awake and gets it itself
    owner.news();
  }
  void cut() { synchronized (this) { if (!told || closed) return; stirred = true; } owner.news(); }
  void slow() { synchronized (this) { if (closed) return; } owner.slow(); }
}
