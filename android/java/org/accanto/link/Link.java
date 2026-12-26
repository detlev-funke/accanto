package org.accanto.link;

import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.function.LongSupplier;

/**
 * Eine Verbindung: macht aus verlierbaren Paketen einen geordneten, bestätigten Strom von Rahmen.
 * Kennt kein Android und keine Threads – alle Aufrufe kommen vom selben Thread.
 *
 * Der Strom besteht aus Rahmen [Länge:4][Daten]. DATA-Pakete tragen ihre Stelle im Strom, deshalb sind Verlust, Dopplung,
 * Vertauschung, Kürzung und der Wechsel des Weges mitten im Rahmen harmlos: Der Empfänger bestätigt, bis wohin
 * er lückenlos hat, der Sender setzt dort neu an.
 */
public final class Link {
  public static final int MAX_FRAME = 256 * 1024, MAX_WAITING = 4 * 1024 * 1024, MAX_FRAMES = 256;
  public static final int MIN_PACKET = 20;
  public static final byte HELLO = 1, DATA = 2, ACK = 3, NAK = 4, PING = 5, PONG = 6, WANT = 7, BYE = 8, JOIN = 9, SLOW = 10;
  static final int VERSION = 1, DATA_HEAD = 5, HEAVY = 8 * 1024, FRAMES_PER_SECOND = 1000;
  static final int WINDOW = 8 * 1024, FAST_WINDOW = 64 * 1024; // unbestätigt unterwegs; der Empfänger bestätigt je Viertel
  static final long PING_AFTER = 8_000, DEAD_AFTER = 25_000, HELLO_EVERY = 2_000, RESEND = 1_500;

  /** Ohne jede Bestätigung: so lange gilt der schnelle Weg noch als lebendig, so lange der Grundweg. Funk kann in einer Richtung lautlos verstummen. */
  static final long FAST_STALL = 2_000, STALL = 3_500; // reicht für zwei Wiederholungen
  static final long PROBE = 1_500;

  public interface Owner {
    void up();
    void frame(byte[] data);
    /** Genau einmal, auch wenn {@link #up} nie kam. */
    void closed(String reason);
    /** Viel zu senden (true) bzw. alles bestätigt (false). */
    void load(boolean heavy);
  }
  public interface Done { /** @param error null = vollständig angekommen */ void done(String error); }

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

  // Senden: una ≤ next ≤ end, sent = weiteste je gesendete Stelle
  private final ArrayDeque<Out> queue = new ArrayDeque<>();
  private long una, next, sent, end, progressAt, movedAt;
  // Empfangen
  private final byte[] head = new byte[4];
  private int headLen, need = -1, have, unacked, frames;
  private byte[] body;
  private long got, nakFor = -1, nakAt, frameSecond;

  private long heardAt, pingAt, helloAt, probeUntil;
  private boolean helloDue, ackDue, nakDue, pingDue, pongDue, wantDue, slowDue;

  /** @param nonce 8 zufällige Byte @param psm L2CAP-Kanal, auf dem wir annehmen, 0 = keiner */
  public Link(boolean out, byte[] nonce, int psm, Transport base, Owner owner, LongSupplier clock) {
    if (nonce.length != 8) throw new IllegalArgumentException("Nonce braucht 8 Byte");
    this.out = out; this.base = base; this.owner = owner; this.clock = clock;
    hello = new byte[12];
    hello[0] = HELLO; hello[1] = VERSION; System.arraycopy(nonce, 0, hello, 2, 8); hello[10] = (byte) (psm >>> 8); hello[11] = (byte) psm;
    heardAt = helloAt = clock.getAsLong();
    helloDue = out;
  }

  /** Beginnt die Begrüßung (nur auf der anwählenden Seite nötig). */
  public void start() { pump(); }

  public boolean isUp() { return up; }
  public boolean isClosed() { return closed; }
  /** Beendet, weil keine Antwort mehr kam: Die Gegenseite weiß davon nichts. */
  public boolean silent() { return silent; }
  /** Die Gegenseite hat sich verabschiedet: kein Abriss, unter dieser Kennung ist sie vielleicht nicht mehr da */
  public boolean dismissed() { return dismissed; }
  public boolean isFast() { return fast != null; }
  public boolean idle() { return queue.isEmpty(); }
  /** Wartet auf eine Antwort: dann öfter {@link #tick} aufrufen. */
  public boolean waiting() { return !up || !queue.isEmpty() || probeUntil > 0; }
  /** Fürs Protokoll. */
  @Override public String toString() {
    long now = clock.getAsLong();
    return (out ? "angewählt" : "angenommen") + ", gehört vor " + (now - heardAt) + " ms, bestätigt " + una + " von " + end + (queue.isEmpty() ? "" : " seit " + (now - movedAt) + " ms")
        + ", empfangen " + got + (base.free ? "" : ", Paket hängt seit " + (now - base.since) + " ms") + (fast == null ? "" : ", schneller Weg");
  }
  public int peerPsm() { return peerHello == null ? 0 : (peerHello[10] & 255) << 8 | peerHello[11] & 255; }

  /** Erstes Paket auf dem schnellen Weg: weist nach, zu welcher Verbindung er gehört. */
  public byte[] join() { byte[] p = Arrays.copyOf(peerHello, 9); p[0] = JOIN; System.arraycopy(peerHello, 2, p, 1, 8); return p; }
  public boolean joinedBy(byte[] p) { return up && p.length == 9 && p[0] == JOIN && Arrays.equals(Arrays.copyOfRange(p, 1, 9), Arrays.copyOfRange(hello, 2, 10)); }
  /** Dieselbe Begrüßung noch einmal? Sonst hat die Gegenseite neu begonnen. */
  public boolean greetedBy(byte[] p) { return peerHello == null || Arrays.equals(Arrays.copyOf(p, 12), peerHello); }

  // ---- Senden ----

  public void send(byte[] data, Done done) {
    if (closed) { done.done("Die Verbindung ist zu."); return; }
    if (data.length == 0 || data.length > MAX_FRAME) { done.done("Der Rahmen ist leer oder zu groß."); return; }
    if (queue.size() >= MAX_FRAMES || end - una + data.length > MAX_WAITING) { done.done("Es warten zu viele Rahmen."); return; }
    Out o = new Out(data, end, done);
    if (queue.isEmpty()) movedAt = clock.getAsLong();
    queue.add(o); end = o.end;
    if (!heavy && end - una >= HEAVY) { heavy = true; if (!out && fast == null) wantDue = true; owner.load(true); }
    pump();
  }

  /** Das Netz hat sich geändert: Manche Handys verstummen dabei in einer Richtung, ohne dass es jemand meldet. Antwortet niemand binnen {@link #PROBE}, ist Schluss. */
  public void probe() {
    if (!up || closed || probeUntil > 0) return;
    probeUntil = clock.getAsLong() + PROBE; pingDue = true;
    pump();
  }

  /** Der Weg ist für das nächste Paket frei. */
  public void sent(Transport t) { t.free = true; pump(); }

  /** Nur Großes nimmt den schnellen Weg. Alles andere bleibt auf dem Grundweg, denn der schnelle kann unbemerkt tot sein. */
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

  /** Volle Stelle aus ihren unteren 32 Bit, gerechnet von einer nahen bekannten Stelle. */
  private static long near(long base, byte[] p) {
    int low = (p[1] & 255) << 24 | (p[2] & 255) << 16 | (p[3] & 255) << 8 | p[4] & 255;
    return base + (low - (int) base);
  }

  // ---- Empfangen ----

  public void receive(Transport t, byte[] p) {
    if (closed || p == null || p.length == 0) return;
    long now = heardAt = clock.getAsLong();
    switch (p[0]) {
      case HELLO: greet(p); break;
      case BYE: dismissed = true; close("Die Gegenseite hat aufgelegt.", false); return;
      case PING: pongDue = true; break;
      case PONG: probeUntil = 0; break;
      case WANT: if (up && out) owner.load(true); break;
      case SLOW: if (up && fast != null) slow(false); break;
      case DATA: if (up && p.length > DATA_HEAD) data(t, p, now); break;
      case ACK: case NAK: if (up && p.length >= DATA_HEAD) acked(near(una, p), p[0] == NAK, now); break;
      default: // Unbekanntes stammt von neueren Fassungen
    }
    if (!closed) pump();
  }

  private void greet(byte[] p) {
    if (p.length < 12 || p[1] < 1) { close("Die Gegenseite spricht eine andere Fassung.", true); return; }
    if (!greetedBy(p)) { close("Die Gegenseite hat neu begonnen.", false); return; }
    if (!out) helloDue = true;
    if (up) return;
    peerHello = Arrays.copyOf(p, 12);
    up = true; movedAt = clock.getAsLong();
    if (!out) pump(); // erst zurückgrüßen, dann Daten
    owner.up();
  }

  private void data(Transport t, byte[] p, long now) {
    long pos = near(got, p);
    long skip = got - pos;
    int len = p.length - DATA_HEAD;
    if (pos > got) { // Lücke: einmal melden, erst nach einer Weile wieder
      if (nakFor != got || now - nakAt > 1500) { nakFor = got; nakAt = now; nakDue = true; }
      return;
    }
    if (skip >= len) { ackDue = true; return; } // schon da: Unsere Bestätigung ging wohl verloren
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
        if (need < 1 || need > MAX_FRAME) { close("Die Gegenseite schickt ungültige Rahmen.", true); return; }
        have = 0; body = new byte[Math.min(need, 4096)];
        continue;
      }
      int n = Math.min(p.length - i, need - have);
      // Speicher wächst nur mit dem, was wirklich ankommt
      if (have + n > body.length) body = Arrays.copyOf(body, Math.min(need, Math.max(have + n, body.length * 2)));
      System.arraycopy(p, i, body, have, n);
      i += n; have += n;
      if (have < need) continue;
      byte[] whole = body;
      body = null; need = -1; ackDue = true;
      if (now - frameSecond >= 1000) { frameSecond = now; frames = 0; }
      if (++frames > FRAMES_PER_SECOND) { close("Die Gegenseite schickt zu viele Rahmen.", true); return; }
      owner.frame(whole);
    }
  }

  private void acked(long pos, boolean gap, long now) {
    if (pos < una || pos > sent) return; // veraltet oder erfunden
    if (pos > una) { una = pos; progressAt = movedAt = now; probeUntil = 0; next = Math.max(next, una); }
    if (gap) next = una;
    while (!queue.isEmpty() && queue.peek().end <= una) queue.poll().done.done(null);
    if (heavy && queue.isEmpty() && !closed) { heavy = false; owner.load(false); }
  }

  // ---- Wege und Zeit ----

  /** Schneller Weg steht: ab jetzt geht Großes darüber. */
  public void attachFast(Transport t) { if (closed) return; fast = t; movedAt = clock.getAsLong(); pump(); }

  /** Ein Weg ist weg. Der schnelle ist ersetzbar, der Grundweg nicht. */
  public void detach(Transport t) {
    if (closed) return;
    if (t == fast) slow(true); else if (t == base) close("Die Verbindung ist abgerissen.", false);
  }

  /** Zurück auf den Grundweg. @param tell Gegenseite Bescheid geben, sie merkt es sonst vielleicht nicht */
  private void slow(boolean tell) {
    Transport old = fast;
    fast = null; next = una; movedAt = clock.getAsLong(); slowDue = tell;
    old.drop();
    pump();
  }

  /** Etwa jede Sekunde aufrufen, solange {@link #waiting} gilt jede halbe. */
  public void tick() {
    if (closed) return;
    long now = clock.getAsLong();
    if (now - heardAt > DEAD_AFTER) { fade("Die Gegenseite antwortet nicht mehr."); return; }
    if (probeUntil > 0 && now >= probeUntil) { fade("Die Verbindung ist verstummt."); return; }
    if (fast != null && (!fast.free && now - fast.since >= FAST_STALL || rushing() && now - movedAt >= FAST_STALL)) { slow(true); return; }
    if (!base.free && now - base.since >= STALL) { silent = true; detach(base); return; }
    if (up && !rushing() && !queue.isEmpty() && now - movedAt >= STALL) { fade("Es kommt nichts mehr an."); return; }
    if (unacked > 0) ackDue = true; // auch Angefangenes bestätigen, damit drüben Fortschritt zu sehen ist
    if (!up) { if (out && now - helloAt >= HELLO_EVERY) helloDue = true; }
    else {
      if (now - heardAt >= PING_AFTER && now - pingAt >= PING_AFTER / 2) { pingAt = now; pingDue = true; }
      if (next > una && now - progressAt >= RESEND) { next = una; progressAt = now; }
    }
    pump();
  }

  private void fade(String reason) { silent = true; close(reason, true); }

  /** @param polite Gegenseite noch Bescheid sagen; der Weg bleibt dafür einen Moment offen */
  public void close(String reason, boolean polite) {
    if (closed) return;
    closed = true; body = null;
    while (!queue.isEmpty()) queue.poll().done.done(reason);
    if (polite) { bye = true; pump(); }
    owner.closed(reason);
  }
}
