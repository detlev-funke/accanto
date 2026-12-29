package org.accanto.link;

import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.function.LongSupplier;

/**
 * A connection: turns packets that can get lost into an ordered, acknowledged stream of frames.
 * Knows no Android and no threads – all calls come from the same thread.
 *
 * The stream consists of frames [length:4][data]. DATA packets carry their position in the stream, so loss, duplication,
 * reordering, truncation and a change of path in the middle of a frame are harmless: the receiver acknowledges up to where
 * it has everything without gaps, the sender resumes there.
 */
public final class Link {
  public static final int MAX_FRAME = 256 * 1024, MAX_WAITING = 4 * 1024 * 1024, MAX_FRAMES = 256;
  public static final int MIN_PACKET = 20;
  public static final byte HELLO = 1, DATA = 2, ACK = 3, NAK = 4, PING = 5, PONG = 6, WANT = 7, BYE = 8, JOIN = 9, SLOW = 10;
  static final int VERSION = 1, DATA_HEAD = 5, HEAVY = 8 * 1024, FRAMES_PER_SECOND = 1000;
  static final int WINDOW = 8 * 1024, FAST_WINDOW = 64 * 1024; // in flight unacknowledged; the receiver acknowledges every quarter
  static final long PING_AFTER = 8_000, DEAD_AFTER = 25_000, HELLO_EVERY = 2_000, RESEND = 1_500;

  /** Without any acknowledgement: how long the fast path still counts as alive, how long the base path. Radio can go silent in one direction without a sound. */
  static final long FAST_STALL = 2_000, STALL = 3_500; // enough for two retries
  static final long PROBE = 1_500;

  public interface Owner {
    void up();
    void frame(byte[] data);
    /** Exactly once, even if {@link #up} never came. */
    void closed(String reason);
    /** A lot to send (true) or everything acknowledged (false). */
    void load(boolean heavy);
  }
  public interface Done { /** @param error null = arrived completely */ void done(String error); }

  private static final class Out {
    final byte[] data; final long start, end; final Done done;
    Out(byte[] data, long start, Done done) { this.data = data; this.start = start; end = start + 4 + data.length; this.done = done; }
    byte at(long pos) { int i = (int) (pos - start); return i < 4 ? (byte) (data.length >>> (24 - 8 * i)) : data[i - 4]; }
  }

  public final boolean out;
  private final Owner owner;
  private final LongSupplier clock;
  private final byte[] hello;
  private byte[] peerHello;
  private Transport base, fast;
  private boolean up, closed, silent, dismissed, pumping, bye, heavy;

  // Sending: una ≤ next ≤ end, sent = furthest position ever sent
  private final ArrayDeque<Out> queue = new ArrayDeque<>();
  private long una, next, sent, end, progressAt, movedAt;
  // Receiving
  private final byte[] head = new byte[4];
  private int headLen, need = -1, have, unacked, frames;
  private byte[] body;
  private long got, nakFor = -1, nakAt, frameSecond;

  private long heardAt, pingAt, helloAt, probeUntil;
  private boolean helloDue, ackDue, nakDue, pingDue, pongDue, wantDue, slowDue;

  /** @param nonce 8 random bytes @param psm L2CAP channel on which we accept, 0 = none */
  public Link(boolean out, byte[] nonce, int psm, Transport base, Owner owner, LongSupplier clock) {
    if (nonce.length != 8) throw new IllegalArgumentException("nonce needs 8 bytes");
    this.out = out; this.base = base; this.owner = owner; this.clock = clock;
    hello = new byte[12];
    hello[0] = HELLO; hello[1] = VERSION; System.arraycopy(nonce, 0, hello, 2, 8); hello[10] = (byte) (psm >>> 8); hello[11] = (byte) psm;
    heardAt = helloAt = clock.getAsLong();
    helloDue = out;
  }

  /** Starts the greeting (only needed on the dialling side). */
  public void start() { pump(); }

  public boolean isUp() { return up; }
  public boolean isClosed() { return closed; }
  /** Ended because no answer came any more: the other side does not know about it. */
  public boolean silent() { return silent; }
  /** The other side has said goodbye: not a break, it may no longer be there under this ID */
  public boolean dismissed() { return dismissed; }
  public boolean isFast() { return fast != null; }
  public boolean idle() { return queue.isEmpty(); }
  /** Waiting for an answer: call {@link #tick} more often then. */
  public boolean waiting() { return !up || !queue.isEmpty() || probeUntil > 0; }
  /** For the log. */
  @Override public String toString() {
    long now = clock.getAsLong();
    return (out ? "dialled" : "accepted") + ", heard ago: " + (now - heardAt) + " ms, acknowledged " + una + " of " + end + (queue.isEmpty() ? "" : " for " + (now - movedAt) + " ms")
        + ", received " + got + (base.free ? "" : ", packet stuck for " + (now - base.since) + " ms") + (fast == null ? "" : ", fast path");
  }
  public int peerPsm() { return peerHello == null ? 0 : (peerHello[10] & 255) << 8 | peerHello[11] & 255; }

  /** First packet on the fast path: proves which connection it belongs to. */
  public byte[] join() { byte[] p = Arrays.copyOf(peerHello, 9); p[0] = JOIN; System.arraycopy(peerHello, 2, p, 1, 8); return p; }
  public boolean joinedBy(byte[] p) { return up && p.length == 9 && p[0] == JOIN && Arrays.equals(Arrays.copyOfRange(p, 1, 9), Arrays.copyOfRange(hello, 2, 10)); }
  /** The same greeting again? Otherwise the other side has started anew. */
  public boolean greetedBy(byte[] p) { return peerHello == null || Arrays.equals(Arrays.copyOf(p, 12), peerHello); }

  // ---- Sending ----

  public void send(byte[] data, Done done) {
    if (closed) { done.done("connection closed"); return; }
    if (data.length == 0 || data.length > MAX_FRAME) { done.done("frame is empty or too large"); return; }
    if (queue.size() >= MAX_FRAMES || end - una + data.length > MAX_WAITING) { done.done("too many frames waiting"); return; }
    Out o = new Out(data, end, done);
    if (queue.isEmpty()) movedAt = clock.getAsLong();
    queue.add(o); end = o.end;
    if (!heavy && end - una >= HEAVY) { heavy = true; if (!out && fast == null) wantDue = true; owner.load(true); }
    pump();
  }

  /** The network has changed: some phones go silent in one direction when that happens, without anyone reporting it. If nobody answers within {@link #PROBE}, it is over. */
  public void probe() {
    if (!up || closed || probeUntil > 0) return;
    probeUntil = clock.getAsLong() + PROBE; pingDue = true;
    pump();
  }

  /** The path is free for the next packet. */
  public void sent(Transport t) { t.free = true; pump(); }

  /** Only large things take the fast path. Everything else stays on the base path, because the fast one may be dead unnoticed. */
  private boolean rushing() { return heavy && fast != null; }

  private void pump() {
    if (pumping) return;
    pumping = true;
    try {
      for (;;) {
        Transport t = base;
        byte[] p = t.free ? control() : null;
        if (p == null) {
          t = rushing() ? fast : base;
          if (!t.free || (p = data(t)) == null) return;
        }
        t.free = false; t.since = clock.getAsLong();
        t.send(p);
      }
    } finally { pumping = false; }
  }

  private byte[] control() {
    if (bye) { bye = false; return new byte[]{BYE}; }
    if (closed) return null;
    if (helloDue) { helloDue = false; helloAt = clock.getAsLong(); return hello; }
    if (!up) return null;
    if (slowDue) { slowDue = false; return new byte[]{SLOW}; }
    if (nakDue || ackDue) { byte type = nakDue ? NAK : ACK; nakDue = ackDue = false; unacked = 0; return numbered(type, got, 0); }
    if (pongDue) { pongDue = false; return new byte[]{PONG}; }
    if (pingDue) { pingDue = false; return new byte[]{PING}; }
    if (wantDue) { wantDue = false; return new byte[]{WANT}; }
    return null;
  }

  private byte[] data(Transport t) {
    if (!up || closed) return null;
    int n = (int) Math.min(Math.min(end, una + (t.fast() ? FAST_WINDOW : WINDOW)) - next, Math.max(t.max(), MIN_PACKET) - DATA_HEAD);
    if (n <= 0) return null;
    if (next == una) progressAt = clock.getAsLong();
    byte[] p = numbered(DATA, next, n);
    int i = DATA_HEAD;
    for (Out o : queue) {
      while (i < p.length && next >= o.start && next < o.end) {
        if (next < o.start + 4) { p[i++] = o.at(next++); continue; }
        int from = (int) (next - o.start - 4), len = Math.min(p.length - i, o.data.length - from);
        System.arraycopy(o.data, from, p, i, len);
        i += len; next += len;
      }
      if (i == p.length) break;
    }
    sent = Math.max(sent, next);
    return p;
  }

  private static byte[] numbered(byte type, long pos, int extra) {
    byte[] p = new byte[DATA_HEAD + extra];
    p[0] = type;
    for (int i = 0; i < 4; i++) p[1 + i] = (byte) (pos >>> (24 - 8 * i));
    return p;
  }

  /** Full position from its lower 32 bits, calculated from a nearby known position. */
  private static long near(long base, byte[] p) {
    int low = (p[1] & 255) << 24 | (p[2] & 255) << 16 | (p[3] & 255) << 8 | p[4] & 255;
    return base + (low - (int) base);
  }

  // ---- Receiving ----

  public void receive(Transport t, byte[] p) {
    if (closed || p == null || p.length == 0) return;
    long now = heardAt = clock.getAsLong();
    switch (p[0]) {
      case HELLO: greet(p); break;
      case BYE: dismissed = true; close("other side hung up", false); return;
      case PING: pongDue = true; break;
      case PONG: probeUntil = 0; break;
      case WANT: if (up && out) owner.load(true); break;
      case SLOW: if (up && fast != null) slow(false); break;
      case DATA: if (up && p.length > DATA_HEAD) data(t, p, now); break;
      case ACK: case NAK: if (up && p.length >= DATA_HEAD) acked(near(una, p), p[0] == NAK, now); break;
      default: // anything unknown comes from newer versions
    }
    if (!closed) pump();
  }

  private void greet(byte[] p) {
    if (p.length < 12 || p[1] < 1) { close("other side speaks another version", true); return; }
    if (!greetedBy(p)) { close("other side started over", false); return; }
    if (!out) helloDue = true;
    if (up) return;
    peerHello = Arrays.copyOf(p, 12);
    up = true; movedAt = clock.getAsLong();
    if (!out) pump(); // greet back first, then data
    owner.up();
  }

  private void data(Transport t, byte[] p, long now) {
    long pos = near(got, p);
    long skip = got - pos;
    int len = p.length - DATA_HEAD;
    if (pos > got) { // gap: report once, then again only after a while
      if (nakFor != got || now - nakAt > 1500) { nakFor = got; nakAt = now; nakDue = true; }
      return;
    }
    if (skip >= len) { ackDue = true; return; } // already there: our acknowledgement was probably lost
    unacked += len - (int) skip;
    got += len - skip;
    if (unacked >= (t.fast() ? FAST_WINDOW : WINDOW) / 4) ackDue = true;
    feed(p, DATA_HEAD + (int) skip, now);
  }

  private void feed(byte[] p, int i, long now) {
    while (i < p.length && !closed) {
      if (need < 0) {
        head[headLen++] = p[i++];
        if (headLen < 4) continue;
        headLen = 0;
        need = (head[0] & 255) << 24 | (head[1] & 255) << 16 | (head[2] & 255) << 8 | head[3] & 255;
        if (need < 1 || need > MAX_FRAME) { close("other side sends invalid frames", true); return; }
        have = 0; body = new byte[Math.min(need, 4096)];
        continue;
      }
      int n = Math.min(p.length - i, need - have);
      // memory only grows with what really arrives
      if (have + n > body.length) body = Arrays.copyOf(body, Math.min(need, Math.max(have + n, body.length * 2)));
      System.arraycopy(p, i, body, have, n);
      i += n; have += n;
      if (have < need) continue;
      byte[] whole = body;
      body = null; need = -1; ackDue = true;
      if (now - frameSecond >= 1000) { frameSecond = now; frames = 0; }
      if (++frames > FRAMES_PER_SECOND) { close("other side sends too many frames", true); return; }
      owner.frame(whole);
    }
  }

  private void acked(long pos, boolean gap, long now) {
    if (pos < una || pos > sent) return; // outdated or made up
    if (pos > una) { una = pos; progressAt = movedAt = now; probeUntil = 0; next = Math.max(next, una); }
    if (gap) next = una;
    while (!queue.isEmpty() && queue.peek().end <= una) queue.poll().done.done(null);
    if (heavy && queue.isEmpty() && !closed) { heavy = false; owner.load(false); }
  }

  // ---- Paths and time ----

  /** Fast path is up: from now on large things go over it. */
  public void attachFast(Transport t) { if (closed) return; fast = t; movedAt = clock.getAsLong(); pump(); }

  /** A path is gone. The fast one is replaceable, the base path is not. */
  public void detach(Transport t) {
    if (closed) return;
    if (t == fast) slow(true); else if (t == base) close("connection was lost", false);
  }

  /** Back to the base path. @param tell let the other side know, it may not notice otherwise */
  private void slow(boolean tell) {
    Transport old = fast;
    fast = null; next = una; movedAt = clock.getAsLong(); slowDue = tell;
    old.drop();
    pump();
  }

  /** Call about every second, every half second while {@link #waiting} holds. */
  public void tick() {
    if (closed) return;
    long now = clock.getAsLong();
    if (now - heardAt > DEAD_AFTER) { fade("other side no longer answers"); return; }
    if (probeUntil > 0 && now >= probeUntil) { fade("connection has gone silent"); return; }
    if (fast != null && (!fast.free && now - fast.since >= FAST_STALL || rushing() && now - movedAt >= FAST_STALL)) { slow(true); return; }
    if (!base.free && now - base.since >= STALL) { silent = true; detach(base); return; }
    if (up && !rushing() && !queue.isEmpty() && now - movedAt >= STALL) { fade("nothing arrives any more"); return; }
    if (unacked > 0) ackDue = true; // acknowledge partial data too, so that the other side can see progress
    if (!up) { if (out && now - helloAt >= HELLO_EVERY) helloDue = true; }
    else {
      if (now - heardAt >= PING_AFTER && now - pingAt >= PING_AFTER / 2) { pingAt = now; pingDue = true; }
      if (next > una && now - progressAt >= RESEND) { next = una; progressAt = now; }
    }
    pump();
  }

  private void fade(String reason) { silent = true; close(reason, true); }

  /** @param polite still let the other side know; the path stays open a moment for that */
  public void close(String reason, boolean polite) {
    if (closed) return;
    closed = true; body = null;
    while (!queue.isEmpty()) queue.poll().done.done(reason);
    if (polite) { bye = true; pump(); }
    owner.closed(reason);
  }
}
