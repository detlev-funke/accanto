package org.accanto.link;

import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;

/** Packets on a byte stream (L2CAP): [length:2][packet]. */
public final class PacketStream {
  public static final int MAX = 4096;
  private final DataInputStream in;

  public PacketStream(InputStream in) { this.in = new DataInputStream(in); }

  /** Waits for the next packet. */
  public byte[] read() throws IOException {
    int n = in.readUnsignedShort();
    if (n < 1 || n > MAX) throw new IOException("invalid packet length");
    byte[] p = new byte[n];
    in.readFully(p);
    return p;
  }

  public static byte[] wrap(byte[] packet) {
    byte[] b = new byte[packet.length + 2];
    b[0] = (byte) (packet.length >>> 8); b[1] = (byte) packet.length;
    System.arraycopy(packet, 0, b, 2, packet.length);
    return b;
  }
}
