package org.accanto.link;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/** Hört an einem Relay mit, solange die Seite schläft: WebSocket (RFC 6455) und Abos, sonst nichts. Kennt weder Schlüssel noch Inhalte. Ein Thread je Relay. */
final class Ear implements Runnable {
  static final int LIMIT = 500, MAX = 1024 * 1024;
  static final long WINDOW = 3 * 86_400; // Umschläge sind bis zu 2 Tage rückdatiert
  private static final int PATIENCE = 10_000, QUIET = 9 * 60_000, ANSWER = 30_000;
  private static final long PAUSE = 5_000, LONGEST = 5 * 60_000;
  private static final Pattern TYPE = Pattern.compile("\\s*\\[\\s*\"([A-Z]+)\"\\s*(?:,\\s*\"([^\"]*)\")?"), ID = Pattern.compile("\"id\"\\s*:\\s*\"([0-9a-f]{16})[0-9a-f]{48}\"");

  private final Ears all;
  private final URI url;
  private final List<String> filters; // Nachrichten
  private final String slow; // Abgleich mit eigenen Geräten, eilt nicht; oder null
  private Socket socket;
  private OutputStream out;
  private long pause = PAUSE;
  private int count;
  private volatile boolean closed;
  volatile boolean parked; // nur auf Zuruf (poll) kurz nachsehen, was da ist, und wieder auflegen. Unter der Sperre von all gesetzt
  private volatile boolean poll;
  private volatile int heard; // empfangene Rahmen
  private volatile long last; // wann zuletzt, in Sekunden
  boolean settled, live; // erster Versuch vorbei; hört gerade zu. Beides unter der Sperre von all

  Ear(Ears all, String url, List<String> filters, String slow) {
    this.all = all; this.url = URI.create(url); this.filters = filters; this.slow = slow;
    String host = this.url.getHost();
    if (host == null || !("wss".equals(this.url.getScheme()) || "ws".equals(this.url.getScheme()) && (host.equals("localhost") || host.equals("127.0.0.1")))) throw new IllegalArgumentException("Relay-Adresse");
  }

  @Override public void run() {
    while (!closed) {
      if (parked && !poll) { synchronized (this) { try { if (parked && !poll && !closed) wait(); } catch (InterruptedException e) { return; } } continue; }
      poll = false;
      boolean refused = false;
      try { connect(); refused = listen(); } catch (IOException | RuntimeException e) { /* gleich noch einmal */ }
      shut();
      all.state(this, false);
      if (refused || closed) return;
      if (parked) continue;
      synchronized (this) {
        try { if (!closed) wait(pause); } catch (InterruptedException e) { return; }
        pause = Math.min(pause * 2, LONGEST);
      }
    }
  }
  static volatile Thread forbidden; // nur für den Test: auf diesem Thread darf nichts ins Netz
  private static void check() { if (Thread.currentThread() == forbidden) throw new IllegalStateException("Netz auf dem Hauptthread"); }
  void end() { closed = true; }
  /** Auch das Schließen schreibt bei TLS noch ins Netz: nie auf dem Hauptthread, Android bricht sonst ab. Aufrufe kommen deshalb über Ears.work */
  void close() { closed = true; shut(); synchronized (this) { notifyAll(); } }
  /** Neues Netz: Die alte Verbindung taugt nichts mehr. */
  void again() { shut(); synchronized (this) { pause = PAUSE / 5; notifyAll(); } }
  boolean isParked() { return parked; }
  /** parked hat sich geändert. Wer gerade erst verbindet, darf noch zu Ende nachsehen, ob etwas da ist. */
  void turned(boolean live) { if (parked && live) { poll = false; shut(); } else if (parked) look(); else synchronized (this) { pause = PAUSE; notifyAll(); } }
  synchronized void look() { if (parked) { poll = true; notifyAll(); } }
  boolean silent(int seconds) { return !parked && all.now() - last >= seconds; }
  String name() { return url.toString(); }
  /** Kommt keine Antwort, ist die Verbindung tot: Mobilfunknetze vergessen stille Verbindungen, ohne Bescheid zu sagen. */
  void ping() {
    Socket s; synchronized (this) { s = socket; }
    int before = heard;
    try { send(9, new byte[0]); Thread.sleep(Ears.ECHO); } catch (IOException | RuntimeException e) { shut(); return; } catch (InterruptedException e) { return; }
    synchronized (this) { if (heard != before || socket != s) return; }
    shut();
  }
  private void shut() { check(); Socket s; synchronized (this) { s = socket; socket = null; out = null; } if (s != null) try { s.close(); } catch (IOException | RuntimeException ignored) { } }

  private DataInputStream in;

  private void connect() throws IOException {
    boolean tls = "wss".equals(url.getScheme());
    int port = url.getPort() > 0 ? url.getPort() : tls ? 443 : 80;
    Socket s = new Socket();
    synchronized (this) { if (closed) throw new IOException("zu"); socket = s; }
    s.connect(new InetSocketAddress(url.getHost(), port), PATIENCE);
    s.setSoTimeout(PATIENCE);
    if (tls) {
      SSLSocket x = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(s, url.getHost(), port, true);
      SSLParameters p = x.getSSLParameters(); p.setEndpointIdentificationAlgorithm("HTTPS"); x.setSSLParameters(p); // sonst prüft niemand den Namen im Zertifikat
      x.startHandshake();
      synchronized (this) { if (closed || socket != s) { x.close(); throw new IOException("zu"); } socket = s = x; }
    }
    byte[] nonce = new byte[16]; new SecureRandom().nextBytes(nonce);
    String key = Base64.getEncoder().encodeToString(nonce), path = url.getRawPath() == null || url.getRawPath().isEmpty() ? "/" : url.getRawPath();
    OutputStream o = s.getOutputStream();
    o.write(("GET " + path + (url.getRawQuery() == null ? "" : "?" + url.getRawQuery()) + " HTTP/1.1\r\nHost: " + url.getHost() + (url.getPort() > 0 ? ":" + port : "")
        + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
    o.flush();
    in = new DataInputStream(new BufferedInputStream(s.getInputStream()));
    String head = head();
    if (!head.startsWith("HTTP/1.1 101") || !head.toLowerCase(java.util.Locale.ROOT).contains("\nsec-websocket-accept: " + accept(key).toLowerCase(java.util.Locale.ROOT) + "\r")) throw new IOException("kein WebSocket");
    synchronized (this) { if (socket != s) throw new IOException("zu"); out = o; }
    count = 0;
    long since = all.now() - WINDOW;
    StringBuilder req = new StringBuilder("[\"REQ\",\"w\"");
    for (String f : filters) req.append(',').append(with(f, "\"since\":" + since + ",\"limit\":" + LIMIT));
    send(1, req.append(']').toString().getBytes(StandardCharsets.UTF_8));
    if (slow != null) send(1, ("[\"REQ\",\"v\"," + with(slow, "\"since\":" + (all.now() - 60)) + "]").getBytes(StandardCharsets.UTF_8));
  }
  private static String with(String filter, String more) { return filter.substring(0, filter.lastIndexOf('}')) + "," + more + "}"; }
  private String head() throws IOException {
    StringBuilder s = new StringBuilder();
    while (s.length() < 8192) { s.append((char) in.readUnsignedByte()); if (s.length() > 3 && s.substring(s.length() - 4).equals("\r\n\r\n")) return s.toString(); }
    throw new IOException("Antwort zu lang");
  }
  static String accept(String key) {
    try { return Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII))); }
    catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
  }

  /** @return true, wenn das Relay uns nicht zuhören lässt */
  private boolean listen() throws IOException {
    boolean slowLive = false;
    for (;;) {
      String text = read();
      Matcher m = TYPE.matcher(text);
      if (!m.lookingAt()) continue;
      String type = m.group(1), sub = m.group(2);
      switch (type) {
        case "EVENT":
          if ("v".equals(sub)) { if (slowLive) all.slow(); break; }
          Matcher id = ID.matcher(text);
          if (id.find()) { count++; all.event(Long.parseUnsignedLong(id.group(1), 16)); }
          break;
        case "EOSE":
          if ("v".equals(sub)) { slowLive = true; break; }
          synchronized (this) { pause = PAUSE; }
          all.state(this, true);
          if (count >= 100 && count % 50 == 0) all.cut(); // runde Zahl: Das Relay hat vermutlich gekürzt, da kann etwas fehlen
          if (parked) return false;
          break;
        case "CLOSED":
          if ("v".equals(sub)) break;
          return text.contains("auth-required") || text.contains("restricted");
        default: // OK, NOTICE, AUTH
      }
    }
  }

  // ---- Rahmen ----

  /** Nächste Textnachricht */
  private String read() throws IOException {
    byte[] text = new byte[0];
    for (;;) {
      int first = first(), op = first & 15, len = in.readUnsignedByte();
      if ((first & 0x70) != 0 || (len & 0x80) != 0) throw new IOException("Rahmen");
      long size = len == 126 ? in.readUnsignedShort() : len == 127 ? in.readLong() : len;
      if (size < 0 || size + text.length > MAX) throw new IOException("zu groß");
      byte[] data = new byte[(int) size]; in.readFully(data);
      if (op == 8) throw new IOException("beendet");
      if (op == 9) { all.nudged(this); send(10, data); continue; }
      if (op == 10) continue;
      if (op > 2) throw new IOException("Rahmen");
      int at = text.length; text = java.util.Arrays.copyOf(text, at + data.length); System.arraycopy(data, 0, text, at, data.length);
      if ((first & 0x80) != 0) return new String(text, StandardCharsets.UTF_8);
    }
  }
  /** Wartet auf den nächsten Rahmen. Bei langer Stille einmal nachfragen. */
  private int first() throws IOException {
    Socket s; synchronized (this) { s = socket; }
    if (s == null) throw new IOException("zu");
    s.setSoTimeout(QUIET);
    int b;
    try { b = in.read(); } catch (SocketTimeoutException e) { send(9, new byte[0]); s.setSoTimeout(ANSWER); b = in.read(); }
    if (b < 0) throw new IOException("beendet");
    heard++; last = all.now();
    s.setSoTimeout(PATIENCE);
    return b;
  }
  private synchronized void send(int op, byte[] data) throws IOException {
    check();
    if (out == null) throw new IOException("zu");
    byte[] mask = new byte[4]; new SecureRandom().nextBytes(mask);
    java.io.ByteArrayOutputStream f = new java.io.ByteArrayOutputStream(data.length + 14);
    f.write(0x80 | op);
    if (data.length < 126) f.write(0x80 | data.length);
    else if (data.length < 65_536) { f.write(0x80 | 126); f.write(data.length >> 8); f.write(data.length); }
    else { f.write(0x80 | 127); for (int i = 7; i >= 0; i--) f.write((int) ((long) data.length >> 8 * i)); }
    f.write(mask, 0, 4);
    for (int i = 0; i < data.length; i++) f.write(data[i] ^ mask[i & 3]);
    out.write(f.toByteArray()); out.flush();
  }
}
