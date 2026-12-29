package org.accanto.app;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothServerSocket;
import android.bluetooth.BluetoothSocket;
import java.io.IOException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicInteger;
import org.accanto.link.Link;
import org.accanto.link.PacketStream;
import org.accanto.link.Transport;

/** Fast path for lots of data: L2CAP channel alongside the GATT connection. If it does not work or breaks off, everything continues over GATT. */
@SuppressLint("MissingPermission")
final class Pipe extends Transport {
  private static final int PACKET = 2048, MAX_UNKNOWN = 4;
  private static final long JOIN_WITHIN = 5_000, CONNECT_WITHIN = 8_000;
  private static final AtomicInteger unknown = new AtomicInteger(); // accepted, but not identified yet
  private static final byte[] END = new byte[0];

  interface Opened { void done(Pipe pipe); }

  private final Radio radio;
  private final BluetoothSocket socket;
  private final LinkedBlockingQueue<byte[]> outbox = new LinkedBlockingQueue<>();
  private final Semaphore room = new Semaphore(32); // slows the reader down when the radio thread cannot keep up
  private volatile boolean over;
  private int max = 512;
  Link link;

  private Pipe(Radio radio, BluetoothSocket socket) { this.radio = radio; this.socket = socket; }

  @Override public int max() { return max; }
  @Override public boolean fast() { return true; }
  @Override public void drop() { close(); }
  @Override public void send(byte[] p) { outbox.add(PacketStream.wrap(p)); }

  void close() {
    if (over) return;
    over = true;
    outbox.add(END);
    Radio.shut(socket);
    radio.post(() -> { radio.gone(this); if (link != null) link.detach(this); });
  }

  private static void thread(String name, Runnable r) { Thread t = new Thread(r, name); t.setDaemon(true); t.start(); }

  private void size() { int n = socket.getMaxTransmitPacketSize() - 2; if (n >= 64) max = Math.min(n, PACKET); }

  private void writing() {
    thread("funk-schreiben", () -> {
      try {
        for (byte[] p; (p = outbox.take()) != END; ) { socket.getOutputStream().write(p); radio.post(() -> { if (link != null) link.sent(this); }); }
      } catch (IOException | InterruptedException | RuntimeException e) { close(); }
    });
  }
  private void reading(PacketStream in) throws IOException, InterruptedException {
    for (;;) {
      byte[] p = in.read();
      room.acquire();
      radio.post(() -> { room.release(); if (!over && link != null) link.receive(this, p); });
    }
  }

  /** Dials the other side's channel; opened runs on the radio thread, only on success. */
  static Pipe dial(Radio radio, BluetoothDevice device, int psm, byte[] join, Opened opened) {
    BluetoothSocket s;
    try { s = device.createInsecureL2capChannel(psm); } catch (IOException | RuntimeException e) { return null; }
    Pipe p = new Pipe(radio, s);
    Runnable late = () -> Radio.shut(s);
    radio.h.postDelayed(late, CONNECT_WITHIN); // connect() has no time limit
    thread("funk-lesen", () -> {
      try {
        s.connect();
        radio.h.removeCallbacks(late);
        p.size();
        s.getOutputStream().write(PacketStream.wrap(join));
        radio.post(() -> { if (!p.over) opened.done(p); if (p.link != null) p.writing(); });
        p.reading(new PacketStream(s.getInputStream()));
      } catch (IOException | InterruptedException | RuntimeException e) {
        radio.h.removeCallbacks(late);
        p.close();
      }
    });
    return p;
  }

  /** Accepts fast paths as long as Bluetooth is running. */
  static final class Listener {
    final int psm;
    volatile boolean dead;
    private final BluetoothServerSocket server;
    private Listener(BluetoothServerSocket server) { this.server = server; psm = server.getPsm(); }
    void close() { dead = true; Radio.shut(server); }
  }

  static Listener listen(Radio radio, BluetoothAdapter adapter) {
    BluetoothServerSocket server;
    try { server = adapter.listenUsingInsecureL2capChannel(); } catch (IOException | RuntimeException e) { return null; } // GATT only, then
    Listener l = new Listener(server);
    thread("funk-annehmen", () -> {
      while (!l.dead) {
        BluetoothSocket s;
        try { s = server.accept(); } catch (IOException e) { l.close(); return; }
        if (unknown.incrementAndGet() > MAX_UNKNOWN) { unknown.decrementAndGet(); Radio.shut(s); continue; }
        thread("funk-lesen", () -> welcome(radio, new Pipe(radio, s)));
      }
    });
    return l;
  }

  private static void welcome(Radio radio, Pipe p) {
    Runnable late = p::close;
    boolean counted = true;
    radio.h.postDelayed(late, JOIN_WITHIN);
    try {
      PacketStream in = new PacketStream(p.socket.getInputStream());
      byte[] first = in.read();
      radio.h.removeCallbacks(late);
      unknown.decrementAndGet(); counted = false;
      p.size();
      radio.post(() -> { radio.joined(p, first); if (p.link != null) p.writing(); });
      p.reading(in);
    } catch (IOException | InterruptedException | RuntimeException e) {
      if (counted) unknown.decrementAndGet();
      radio.h.removeCallbacks(late);
      p.close();
    }
  }
}
