package org.accanto.link;

/** A path on which packets travel (GATT or L2CAP). Only ever accepts one packet at a time. */
public abstract class Transport {
  boolean free = true;
  long since;

  /** Largest packet in bytes. */
  public abstract int max();
  /** Fast path with a large send window? */
  public boolean fast() { return false; }
  /** Sends a packet; afterwards {@link Link#sent} or {@link Link#detach} must follow exactly once. */
  public abstract void send(byte[] packet);
  /** The connection no longer uses this path. */
  public void drop() {}
}
