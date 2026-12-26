package org.accanto.link;

/** Ein Weg, auf dem Pakete reisen (GATT oder L2CAP). Nimmt immer nur ein Paket zur Zeit an. */
public abstract class Transport {
  boolean free = true;
  long since;

  /** Größtes Paket in Byte. */
  public abstract int max();
  /** Schneller Weg mit großem Sendefenster? */
  public boolean fast() { return false; }
  /** Schickt ein Paket; danach muss genau einmal {@link Link#sent} oder {@link Link#detach} folgen. */
  public abstract void send(byte[] packet);
  /** Die Verbindung nutzt diesen Weg nicht mehr. */
  public void drop() {}
}
