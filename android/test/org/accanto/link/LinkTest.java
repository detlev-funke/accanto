package org.accanto.link;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.PriorityQueue;
import java.util.Random;
import java.util.UUID;

/** Small test run without third-party packages: two connections over a simulated, moody radio with an artificial clock. */
public final class LinkTest {
  // ---- Simulation ----
  static final class World {
    record Event(long at, long order, Runnable run) {}
    final PriorityQueue<Event> events = new PriorityQueue<>(Comparator.comparingLong(Event::at).thenComparingLong(Event::order));
    long now = 1_000, order;
    void in(long ms, Runnable r) { events.add(new Event(now + ms, order++, r)); }
    void run(long ms) {
      long until = now + ms;
      while (!events.isEmpty() && events.peek().at <= until) { Event e = events.poll(); now = e.at; e.run.run(); }
      now = until;
    }
  }

  /** A one-way path with selectable faults. */
  static class Wire extends Transport {
    final World w; final Random r; final int max; final boolean fast;
    double loss, dup, swap; int cut = Integer.MAX_VALUE; boolean stuck; long perPacket = 5; int packets;
    Side to; Wire back;
    Wire(World w, int max, boolean fast, long seed) { this.w = w; this.max = max; this.fast = fast; r = new Random(seed); }
    @Override public int max() { return max; }
    @Override public boolean fast() { return fast; }
    @Override public void send(byte[] p) {
      check(free == false && p.length <= max, "packet does not fit: " + p.length + " > " + max);
      packets++;
      if (stuck) return;
      Side from = back.to;
      w.in(perPacket, () -> from.link.sent(this));
      if (r.nextDouble() < loss) return;
      byte[] q = p.length > cut ? Arrays.copyOf(p, cut) : p.clone();
      long delay = 20 + (r.nextDouble() < swap ? r.nextInt(40) : 0);
      w.in(delay, () -> to.link.receive(back, q));
      if (r.nextDouble() < dup) w.in(delay + r.nextInt(30), () -> to.link.receive(back, q));
    }
  }

  static final class Side implements Link.Owner {
    Link link; final List<byte[]> got = new ArrayList<>(); int ups, closes; String reason; boolean heavy; int loads;
    Runnable onLoad = () -> {};
    @Override public void up() { ups++; }
    @Override public void frame(byte[] d) { check(closes == 0, "frame after the end"); got.add(d); }
    @Override public void closed(String why) { closes++; reason = why; }
    @Override public void load(boolean on) { heavy = on; if (on) { loads++; onLoad.run(); } }
  }

  static final class Pair {
    final World w; final Side a = new Side(), b = new Side(); final Wire ab, ba;
    Pair(World w, int mtuA, int mtuB, long seed) {
      this.w = w;
      ab = new Wire(w, mtuA, false, seed); ba = new Wire(w, mtuB, false, seed + 1);
      ab.back = ba; ba.back = ab; ab.to = b; ba.to = a;
      a.link = new Link(true, nonce(seed), 0, ab, a, () -> w.now);
      b.link = new Link(false, nonce(seed + 9), 0x80, ba, b, () -> w.now);
      ticks();
    }
    void ticks() { w.in(500, () -> { a.link.tick(); b.link.tick(); ticks(); }); }
    Pair faults(double loss, double dup, double swap) { for (Wire x : new Wire[]{ab, ba}) { x.loss = loss; x.dup = dup; x.swap = swap; } return this; }
    Pair open() { a.link.start(); w.run(10_000); check(a.ups == 1 && b.ups == 1, "greeting: " + a.ups + "/" + b.ups); return this; }
    /** Lay a fast path, as the shell does on request. */
    Wire[] fast(long seed) {
      Wire x = new Wire(w, 2048, true, seed), y = new Wire(w, 2048, true, seed + 1);
      x.back = y; y.back = x; x.to = b; y.to = a; x.perPacket = y.perPacket = 1;
      check(b.link.joinedBy(a.link.join()), "pass for the fast path");
      b.link.attachFast(y); a.link.attachFast(x);
      return new Wire[]{x, y};
    }
  }

  static byte[] nonce(long seed) { byte[] n = new byte[8]; new Random(seed).nextBytes(n); return n; }
  static byte[] bytes(int n, long seed) { byte[] b = new byte[n]; new Random(seed).nextBytes(b); return b; }
  static void check(boolean ok, String what) { if (!ok) throw new AssertionError(what); }

  static final class Outcome implements Link.Done { int calls; String error; public void done(String e) { calls++; error = e; } boolean ok() { return calls == 1 && error == null; } }

  /** Sends frames in both directions and checks content, order and acknowledgement. */
  static void exchange(Pair p, long time, int... sizes) {
    List<Outcome> done = new ArrayList<>();
    int a0 = p.a.got.size(), b0 = p.b.got.size();
    for (int i = 0; i < sizes.length; i++) {
      Outcome x = new Outcome(), y = new Outcome(); done.add(x); done.add(y);
      p.a.link.send(bytes(sizes[i], i), x); p.b.link.send(bytes(sizes[i], 100 + i), y);
    }
    p.w.run(time);
    check(p.a.closes + p.b.closes == 0, "unexpectedly closed: " + p.a.reason + " / " + p.b.reason);
    check(p.b.got.size() - b0 == sizes.length && p.a.got.size() - a0 == sizes.length, "frames: " + (p.b.got.size() - b0) + "/" + (p.a.got.size() - a0) + " of " + sizes.length);
    for (int i = 0; i < sizes.length; i++) {
      check(Arrays.equals(p.b.got.get(b0 + i), bytes(sizes[i], i)), "content there " + i);
      check(Arrays.equals(p.a.got.get(a0 + i), bytes(sizes[i], 100 + i)), "content back " + i);
    }
    for (Outcome o : done) check(o.ok(), "acknowledgement: " + o.calls + " " + o.error);
    check(p.a.link.idle() && p.b.link.idle(), "not empty");
  }

  // ---- Transcript ----
  static byte[] pattern(int n, int from) { byte[] b = new byte[n]; for (int i = 0; i < n; i++) b[i] = (byte) (from + 7 * i + (i >> 8)); return b; }

  /** Fixed sequence without randomness; test/funkformat.txt records every packet. The iPhone shell must produce the same lines (ios/Link/Tests). */
  static final class Tape {
    final List<String> lines = new ArrayList<>(); final java.util.ArrayDeque<Runnable> air = new java.util.ArrayDeque<>();
    final Side a = new Side(), b = new Side(); long now = 1000; int drop;

    final class Way extends Transport {
      final String name; final int max; final boolean fast; Way back; Side from, to;
      Way(String name, int max, boolean fast, Side from, Side to) { this.name = name; this.max = max; this.fast = fast; this.from = from; this.to = to; }
      @Override public int max() { return max; }
      @Override public boolean fast() { return fast; }
      @Override public void send(byte[] p) {
        log(name, p);
        boolean lost = drop > 0 && drop-- > 0;
        air.add(() -> { from.link.sent(this); if (!lost) to.link.receive(back, p); });
      }
    }
    Way[] ways(String x, String y, int maxA, int maxB, boolean fast) { Way p = new Way(x, maxA, fast, a, b), q = new Way(y, maxB, fast, b, a); p.back = q; q.back = p; return new Way[]{p, q}; }
    void log(String who, byte[] p) {
      int sum = 0x811c9dc5; for (byte x : p) sum = (sum ^ x & 255) * 0x01000193;
      StringBuilder s = new StringBuilder(who + " " + p.length + " " + String.format("%08x", sum) + " ");
      for (int i = 0; i < Math.min(p.length, 12); i++) s.append(String.format("%02x", p[i]));
      lines.add(s.toString());
    }
    void settle() { while (!air.isEmpty()) air.poll().run(); }
    void wait(int ms) { now += ms; a.link.tick(); b.link.tick(); settle(); }

    List<String> run() {
      for (String id : new String[]{"000000000000", "0123456789ab", "ffffffffffff"}) { lines.add("Kennung " + id + " " + Beacon.uuid(id)); check(id.equals(Beacon.id(Beacon.uuid(id))), id); }
      Way[] w = ways("A", "B", 60, 100, false);
      a.link = new Link(true, pattern(8, 1), 0, w[0], a, () -> now); b.link = new Link(false, pattern(8, 0xa1), 0x0123, w[1], b, () -> now);
      a.link.start(); settle();
      a.link.send(pattern(1, 1), e -> {}); a.link.send(pattern(200, 2), e -> {}); settle();
      lines.add("Verlust"); drop = 1; a.link.send(pattern(150, 3), e -> {}); settle(); wait(2_000); wait(4_000);
      lines.add("Stille"); wait(9_000);
      lines.add("Viel"); b.link.send(pattern(9_000, 4), e -> {}); for (int i = 0; i < 6; i++) air.poll().run();
      log("Ausweis", PacketStream.wrap(a.link.join()));
      Way[] f = ways("A+", "B+", 2048, 1500, true); b.link.attachFast(f[1]); a.link.attachFast(f[0]); settle();
      lines.add("Zurück"); a.link.send(pattern(4_000, 5), e -> {}); a.link.detach(f[0]); b.link.detach(f[1]); settle();
      lines.add("Ende"); a.link.close("fertig", true); settle();
      check(b.got.size() == 4 && a.got.size() == 1 && Arrays.equals(a.got.get(0), pattern(9_000, 4)) && Arrays.equals(b.got.get(3), pattern(4_000, 5)) && b.closes == 1, "sequence " + b.got.size() + "/" + a.got.size());
      return lines;
    }
  }

  // ---- Cases ----
  interface Case { void run() throws Exception; }
  static int failed, count;
  static void test(String name, Case c) {
    count++;
    try { c.run(); System.out.println("ok   " + name); } catch (Throwable t) { failed++; System.out.println("FAIL " + name + ": " + t); for (int i = 0; i < Math.min(4, t.getStackTrace().length); i++) System.out.println("       " + t.getStackTrace()[i]); }
  }

  public static void main(String[] args) throws IOException {
    Path tape = Path.of(args[0]);
    if (args.length > 1) { Files.write(tape, new Tape().run()); System.out.println("rewritten: " + tape); return; }
    test("radio format as recorded", () -> {
      List<String> want = Files.readAllLines(tape), is = new Tape().run();
      for (int i = 0; i < Math.max(want.size(), is.size()); i++) check(i < want.size() && i < is.size() && want.get(i).equals(is.get(i)), "line " + (i + 1) + ": " + (i < is.size() ? is.get(i) : "missing"));
    });

    for (int mtu : new int[]{20, 23, 100, 182, 244, 512})
      test("splitting at " + mtu + " bytes per packet", () -> exchange(new Pair(new World(), mtu, mtu, mtu).open(), 60_000, 1, 2, mtu - 9, mtu - 8, mtu - 5, 5000, 1, 20_000));

    test("unequal packet sizes", () -> exchange(new Pair(new World(), 20, 512, 3).open(), 60_000, 700, 3, 9000));
    test("largest frame", () -> exchange(new Pair(new World(), 512, 512, 4).open(), 60_000, Link.MAX_FRAME));

    for (long seed = 1; seed <= 30; seed++) {
      long s = seed;
      if (s <= 3 || s % 10 == 0) test("loss, duplication, reordering, seed " + s, () -> exchange(new Pair(new World(), 180, 509, s).faults(.05, .05, .1).open(), 600_000, 10, 5000, 1, 30_000, 7));
      else try { exchange(new Pair(new World(), 60, 244, s).faults(.08, .1, .2).open(), 900_000, 10, 5000, 1, 7); } catch (AssertionError e) { test("seed " + s, () -> { throw e; }); }
    }

    test("truncated packets still arrive", () -> { Pair p = new Pair(new World(), 512, 512, 5).open(); p.ab.cut = p.ba.cut = 100; exchange(p, 200_000, 3000); });

    test("stream positions wrap past 32 bits", () -> {
      for (String f : new String[]{"una", "next", "sent", "end", "got"}) check(Link.class.getDeclaredField(f) != null, f);
      Pair p = new Pair(new World(), 244, 244, 6).open();
      for (Link l : new Link[]{p.a.link, p.b.link}) for (String f : new String[]{"una", "next", "sent", "end", "got"}) { var x = Link.class.getDeclaredField(f); x.setAccessible(true); x.setLong(l, (1L << 32) - 700); }
      exchange(p, 30_000, 300, 300, 300, 5000);
    });

    test("oversized, empty and overflowing are refused", () -> {
      Pair p = new Pair(new World(), 244, 244, 7).open();
      Outcome big = new Outcome(), empty = new Outcome();
      p.a.link.send(new byte[Link.MAX_FRAME + 1], big); p.a.link.send(new byte[0], empty);
      check(big.error != null && empty.error != null, "accepted");
      int refused = 0;
      for (int i = 0; i < 40; i++) { Outcome o = new Outcome(); p.a.link.send(new byte[Link.MAX_FRAME], o); if (o.error != null) refused++; }
      check(refused >= 24, "queue unlimited: " + refused);
      exchange2(p);
    });

    test("claimed oversize ends the connection without allocating memory", () -> {
      Pair p = new Pair(new World(), 244, 244, 8).open();
      p.b.link.receive(p.ba, new byte[]{Link.DATA, 0, 0, 0, 0, 0x7f, -1, -1, -1});
      check(p.b.closes == 1, "still open");
      p.w.run(1000);
      check(p.a.closes == 1 && p.a.reason.contains("hung up"), "other side knows nothing: " + p.a.reason);
    });

    test("nonsense crashes nothing", () -> {
      Random r = new Random(9);
      for (int i = 0; i < 3000; i++) {
        Pair p = new Pair(new World(), 100, 100, i); if (i % 2 == 0) p.open();
        p.a.link.send(new byte[500], e -> {});
        for (int k = 0; k < 20; k++) {
          byte[] x = new byte[r.nextInt(30)]; r.nextBytes(x); if (x.length > 0) x[0] = (byte) r.nextInt(12);
          if (x.length > 4 && r.nextBoolean()) { x[1] = x[2] = x[3] = 0; }
          if (x.length > 1 && r.nextInt(5) == 0) x[1] = (byte) 0x80;
          p.a.link.receive(p.ab, x); p.b.link.receive(p.ba, x);
        }
        p.w.run(100);
        check(p.a.closes <= 1 && p.b.closes <= 1, "closed several times");
      }
      Pair p = new Pair(new World(), 100, 100, 1).open();
      p.b.link.receive(p.ba, new byte[]{Link.DATA, (byte) 0x80, 0, 0, 0, 1, 2, 3}); // off by exactly 2^31
    });

    test("a flood of frames is ended", () -> {
      Pair p = new Pair(new World(), 512, 512, 10).open();
      byte[] flood = new byte[5 + 500]; flood[0] = Link.DATA;
      for (int i = 5; i < flood.length; i += 5) flood[i + 3] = 1;
      for (int n = 0; n < 20 && p.b.closes == 0; n++) { int at = n * 500; flood[3] = (byte) (at >> 8); flood[4] = (byte) at; p.b.link.receive(p.ba, flood); }
      check(p.b.closes == 1 && p.b.got.size() == Link.FRAMES_PER_SECOND, "open after " + p.b.got.size());
    });

    test("break-off in the middle of a frame", () -> {
      Pair p = new Pair(new World(), 244, 244, 11).open();
      Outcome o = new Outcome(), o2 = new Outcome();
      p.a.link.send(bytes(100_000, 1), o); p.a.link.send(bytes(10, 1), o2);
      p.w.run(300);
      p.a.link.detach(p.ab); p.b.link.detach(p.ba); p.a.link.detach(p.ab); p.a.link.close("nochmal", true);
      check(p.a.closes == 1 && p.b.closes == 1 && p.b.got.isEmpty(), "Ende");
      check(o.calls == 1 && o.error != null && o2.calls == 1 && o2.error != null, "waiting calls");
      Outcome late = new Outcome(); p.a.link.send(new byte[1], late); check(late.error != null, "sending after the end");
      p.w.run(60_000); check(p.a.closes == 1 && p.b.closes == 1, "reported twice");
    });

    test("a dead peer is noticed within 30 s, a quiet one is not", () -> {
      Pair p = new Pair(new World(), 244, 244, 12).open();
      p.w.run(600_000); check(p.a.closes + p.b.closes == 0, "ended while quiet: " + p.a.reason);
      p.ab.loss = p.ba.loss = 1; p.w.run(30_000);
      check(p.a.closes == 1 && p.b.closes == 1, "not noticed");
    });

    test("a stuck radio job is noticed", () -> {
      Pair p = new Pair(new World(), 244, 244, 13).open();
      p.ab.stuck = true; Outcome o = new Outcome(); p.a.link.send(new byte[10], o); p.w.run(4_500);
      check(p.a.closes == 1 && o.error != null, "stuck");
    });

    test("very slow radio does not lead to a death spiral", () -> {
      Pair p = new Pair(new World(), 244, 244, 14).open(); p.ab.perPacket = 120; // around 2 kB/s
      exchange(p, 90_000, 60_000);
      check(p.ab.packets < 60_000 / 239 * 1.3, "too many retransmissions: " + p.ab.packets);
    });

    test("switch to the fast path and back in the middle of a frame", () -> {
      Pair p = new Pair(new World(), 100, 100, 15).open();
      Outcome o = new Outcome(); byte[] big = bytes(200_000, 1);
      p.b.link.send(big, o); // the accepting side has a lot: asks the dialling side for the fast path
      p.w.run(500); check(p.a.loads == 1, "no request arrived");
      Wire[] f = p.fast(50); p.w.run(150);
      check(o.calls == 0 && f[1].packets > 5, "fast path unused");
      f[0].stuck = f[1].stuck = true; p.a.link.detach(f[0]); p.b.link.detach(f[1]);
      p.w.run(60_000);
      check(o.ok() && Arrays.equals(p.a.got.get(0), big), "did not arrive");
      exchange(p, 60_000, 3000, 10);
    });

    test("fast path dies silently", () -> {
      Pair p = new Pair(new World(), 244, 244, 16).open(); Wire[] f = p.fast(60);
      f[0].stuck = true; Outcome o = new Outcome(); p.a.link.send(bytes(5000, 1), o); p.w.run(20_000);
      check(o.ok() && p.a.closes == 0, "did not fall back");
    });

    // Seen like this on real phones (S24 Ultra and S20, Wi-Fi off): the fast path ends on one side only, the other keeps writing into it without anything arriving.
    test("fast path ends on one side only: the other does not stall", () -> {
      for (int way = 0; way < 2; way++) {
        Pair p = new Pair(new World(), 244, 244, 30 + way).open(); Wire[] f = p.fast(70 + way); exchange(p, 3000, 500);
        Side here = way == 0 ? p.a : p.b, there = way == 0 ? p.b : p.a; int had = here.got.size();
        f[0].loss = f[1].loss = 1; here.link.detach(f[way]); p.w.run(300);
        Outcome o = new Outcome(), big = new Outcome(); there.link.send(bytes(200, 1), o); p.w.run(200); check(o.ok() && here.got.size() == had + 1, "stalls");
        there.link.send(bytes(20_000, 1), big); p.w.run(1500); check(big.ok() && !there.link.isFast(), "large ones stall"); exchange(p, 3000, 300, 4000);
      }
    });
    test("fast path swallows everything without anyone noticing: goes on in under 5 s", () -> {
      for (int way = 0; way < 3; way++) {
        Pair p = new Pair(new World(), 244, 244, 40 + way).open(); Wire[] f = p.fast(80 + way); exchange(p, 3000, 500);
        if (way != 1) f[0].loss = 1; if (way != 0) f[1].loss = 1;
        exchange(p, 200, 300); exchange(p, 4900, 20_000);
      }
    });
    test("fast path jams while writing: goes on in under 5 s", () -> {
      Pair p = new Pair(new World(), 244, 244, 45).open(); Wire[] f = p.fast(90); f[1].stuck = true; exchange(p, 200, 300); exchange(p, 4900, 20_000);
    });
    test("base path swallows one direction: closed after at most 4.5 s so that it reconnects", () -> {
      Pair p = new Pair(new World(), 244, 244, 46).open(); p.ba.loss = 1; Outcome o = new Outcome(); p.b.link.send(bytes(200, 1), o); p.w.run(4500);
      check(p.b.closes == 1 && o.calls == 1 && o.error != null, "still stuck");
    });

    test("probe after a network change: silent ones are noticed in 2 s, healthy ones stay", () -> {
      Pair p = new Pair(new World(), 244, 244, 47).open();
      p.a.link.probe(); p.b.link.probe(); p.w.run(30_000); check(p.a.closes + p.b.closes == 0 && !p.a.link.waiting(), "healthy one ended");
      p.a.link.send(bytes(100_000, 1), e -> {}); p.a.link.probe(); p.w.run(20_000); check(p.a.closes == 0, "ended under load");
      p.ba.loss = 1; p.b.link.probe(); p.w.run(2_000); check(p.b.closes == 1 && p.b.reason.contains("gone silent"), "not noticed");
    });

    test("pass for the fast path is only valid for its own connection", () -> {
      World w = new World(); Pair p = new Pair(w, 244, 244, 17).open(), q = new Pair(w, 244, 244, 18).open();
      check(!q.b.link.joinedBy(p.a.link.join()) && p.b.link.joinedBy(p.a.link.join()) && !p.b.link.joinedBy(new byte[]{Link.JOIN}), "mixed up");
    });

    test("two peers at once", () -> {
      World w = new World(); Pair p = new Pair(w, 244, 244, 19).faults(.03, .03, 0).open(), q = new Pair(w, 100, 512, 20).open();
      Outcome o = new Outcome(); q.a.link.send(bytes(80_000, 5), o);
      exchange(p, 200_000, 20_000, 3, 4000);
      check(o.ok() && q.b.got.size() == 1 && Arrays.equals(q.b.got.get(0), bytes(80_000, 5)), "second one disturbed");
      q.a.link.close("fertig", true); w.run(1000);
      check(q.b.closes == 1 && p.a.closes == 0, "hanging up");
      exchange(p, 60_000, 50);
    });

    test("dialling each other at the same time gives two usable connections", () -> {
      World w = new World(); Pair p = new Pair(w, 244, 244, 21), q = new Pair(w, 244, 244, 22);
      p.a.link.start(); q.a.link.start(); w.run(1000);
      exchange(p, 20_000, 500); exchange(q, 20_000, 500);
    });

    test("lost and new greeting", () -> {
      Pair p = new Pair(new World(), 244, 244, 23); p.ab.loss = 1; p.a.link.start(); p.w.run(1500); p.ab.loss = 0; p.w.run(3000);
      check(p.a.ups == 1 && p.b.ups == 1, "not repeated");
      byte[] again = new byte[12]; again[0] = Link.HELLO; again[1] = 1;
      check(!p.b.link.greetedBy(again), "restart not recognised"); p.b.link.receive(p.ba, again); check(p.b.closes == 1, "old connection is alive");
    });

    test("throttling", () -> {
      Budget b = new Budget(4, 30_000);
      for (int i = 0; i < 4; i++) check(b.take(1000 + i), "too strict");
      check(!b.take(2000) && b.delay(2000) == 29_000, "waiting time " + b.delay(2000));
      check(b.take(31_000) && !b.take(31_000) && b.take(31_001), "window does not move");
      long[] ok = new long[2000]; int n = 0; Random r = new Random(1); long t = 100_000;
      while (n < ok.length) { t += r.nextInt(5000); if (b.take(t)) { if (n >= 4) check(t - ok[n - 4] >= 30_000, "more than 4 in 30 s"); ok[n++] = t; } }
    });

    test("sightings: throttled, limited, most recent device", () -> {
      Seen<String> s = new Seen<>();
      check(s.hit("a", "g1", 0) && !s.hit("a", "g2", 1999) && s.hit("a", "g3", 2000) && "g3".equals(s.device("a", 2000)), "throttling");
      check(s.at("a") == 2000 && s.at("b") == 0, "last seen " + s.at("a"));
      check(s.device("a", 2000 + Seen.KEEP + 1) == null && s.device("b", 0) == null, "expiry");
      Seen<String> f = new Seen<>(); f.hit("a", "g", 0); f.forget("a");
      check(f.device("a", 1) == null && f.at("a") == 0 && f.hit("a", "g", 100), "forgotten, then new again");
      Seen<String> c = new Seen<>(); c.calm = true;
      check(c.hit("a", "g", 0) && !c.hit("a", "g", Seen.CALM - 1) && c.hit("b", "g", 100) && c.hit("a", "g", Seen.CALM), "less often in the background, new ones at once");
      int told = 0; for (int i = 0; i < 10_000; i++) if (s.hit("x" + i, "g", 5000)) told++;
      check(told == Seen.REPORTS && s.device("a", 5000) == null && s.device("x9999", 5000) != null, "flood: " + told);
    });

    test("packets in the byte stream", () -> {
      byte[] a = bytes(300, 1), wa = PacketStream.wrap(a), two = Arrays.copyOf(wa, wa.length * 2); System.arraycopy(wa, 0, two, wa.length, wa.length);
      PacketStream s = new PacketStream(new ByteArrayInputStream(two)); check(Arrays.equals(s.read(), a) && Arrays.equals(s.read(), a), "content");
      for (byte[] bad : new byte[][]{{}, {0, 0}, {-1, -1, 0}, {0, 5, 1}}) try { new PacketStream(new ByteArrayInputStream(bad)).read(); throw new AssertionError("accepted"); } catch (IOException expected) { }
    });

    test("ID in the service UUID", () -> {
      check(Beacon.id(Beacon.SERVICE) == null && Beacon.id(new UUID(0, 0)) == null && Beacon.id(new UUID(Beacon.SERVICE.getMostSignificantBits(), 5)) == null, "foreign one recognised");
      check(Beacon.uuid("0a0b0c0d0e0f").toString().equals("0eeb99de-80d8-4787-9bca-0a0b0c0d0e0f") && Beacon.MASK.toString().equals("ffffffff-ffff-ffff-ffff-000000000000"), "structure");
    });

    test("locations: throttled, rough ones do not displace exact ones", () -> {
      Track t = new Track(); double m = 1 / 111_195.0; // one metre in degrees
      check(!t.fix(Double.NaN, 0, 5, 0) && !t.fix(91, 0, 5, 0) && !t.fix(1, 1, 0, 0), "nonsense accepted");
      check(t.fix(50, 8, 10, 0) && !t.fix(50 + 20 * m, 8, 10, 1_999) && t.fix(50 + 20 * m, 8, 10, 2_000), "2 s");
      check(!t.fix(50 + 21 * m, 8, 10, 5_000) && t.fix(50 + 21 * m, 8, 10, 12_000), "standing still");
      check(t.fix(50 + 21 * m, 8, 4, 14_000), "became more exact");
      check(!t.fix(50 + 900 * m, 8, 800, 17_000) && t.fix(50 + 900 * m, 8, 800, 29_000), "radio cell");
      check(Math.abs(Track.distance(50, 179.9999, 50, -179.9999) - 14.3) < .1, "date line");
    });

    test("viewing direction", () -> {
      Track t = new Track();
      check(t.turn(-90, 0) == 270 && t.turn(0, 199) == -1 && t.turn(359.6, 200) > 359 && t.turn(.3, 500) == -1 && t.turn(361, 500) == 1 && t.turn(Double.NaN, 900) == -1, "throttling");
      float[] flat = {1, 0, 0, 0, 1, 0, 0, 0, 1}, upright = {1, 0, 0, 0, 0, -1, 0, 1, 0}, east = {0, 1, 0, -1, 0, 0, 0, 0, 1};
      check(Track.heading(flat, 0) == 0 && Track.heading(upright, 0) == 0 && Track.heading(east, 0) == 90, "portrait");
      check(Track.heading(flat, 1) == 90 && Track.heading(flat, 3) == -90 && Math.abs(Track.heading(flat, 2)) == 180, "landscape");
    });

    test("versions on GitHub", () -> {
      String home = "https://github.com/detlev-funke/accanto/releases/";
      check("0.1.0.136".equals(Release.at(home + "tag/v0.1.0.136", home)) && Release.code("0.1.0.136") == 136, "recognised");
      for (String s : new String[] {null, home, home + "tag/v0.1.0", home + "tag/v0.1.0.136/../x", home + "tag/v0.1.0.136?x=1", home + "tag/v0.1.0.999999999", "https://example.org/releases/tag/v0.1.0.136", "https://github.com/login"}) check(Release.at(s, home) == null, "" + s);
    });

    test("interim results of speech recognition", () -> { // the same cases as in PartsTests.swift, “!” at the end: sentence finished
      String[][] cases = {{"Hallo", "Hallo ich", "Hallo, ich komme!", "Hallo, ich komme"}, {"Hallo ich komme später", "bis", "bis dann!", "!", "Hallo ich komme später bis dann"}, {"Ja!", "Gut", "Gut so!", "Ja Gut so"},
          {"Ich komme gleich!", "Ich", "Ich bringe Brot!", "Ich komme gleich Ich bringe Brot"}, {"Ich komme heute erst", "später", "Ich komme heute erst später!", "Ich komme heute erst später"}, {"Und ihr geht", "Unterwegs geht", "Unterwegs geht es!", "Unterwegs geht es"}};
      for (String[] c : cases) {
        Heard h = new Heard();
        for (int i = 0; i < c.length - 1; i++) { boolean end = c[i].endsWith("!"); h.hear(end ? c[i].substring(0, c[i].length() - 1) : c[i], end); }
        check(h.text().equals(c[c.length - 1]), h.text());
      }
      Heard h = new Heard(); h.hear("Eins zwei drei", false); h.settle(); h.hear("Eins zwei drei vier", false); check(h.text().equals("Eins zwei drei Eins zwei drei vier"), h.text());
    });

    System.out.println(count - failed + " of " + count + " passed");
    if (failed > 0) System.exit(1);
  }

  /** After the overflow it continues. */
  static void exchange2(Pair p) { p.w.run(1_200_000); check(p.a.link.idle() && p.a.closes == 0, "stuck"); exchange(p, 30_000, 100); }
}
