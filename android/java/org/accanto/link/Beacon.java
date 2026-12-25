package org.accanto.link;

import java.util.UUID;

/**
 * Die Kennung als Dienst-UUID: vorn wie unser Dienst, die letzten 6 Byte sind die Kennung. iPhones können keine Service-Daten werben,
 * nur UUIDs; so steht die Kennung trotzdem ungekürzt im Hauptpaket.
 */
public final class Beacon {
  public static final UUID SERVICE = UUID.fromString("0eeb99de-80d8-4787-9bca-eb828c5dd721");
  private static final long ID = (1L << 48) - 1;
  /** Für Suchfilter: nur der feste Teil zählt. */
  public static final UUID MASK = new UUID(-1L, ~ID);

  /** @param id 12 Hex-Zeichen */
  public static UUID uuid(String id) { return new UUID(SERVICE.getMostSignificantBits(), SERVICE.getLeastSignificantBits() & ~ID | Long.parseLong(id, 16) & ID); }

  /** Kennung aus einer beworbenen UUID; null, wenn sie nicht von uns ist (auch der Dienst selbst ist keine Kennung). */
  public static String id(UUID u) {
    if (u.equals(SERVICE) || u.getMostSignificantBits() != SERVICE.getMostSignificantBits() || ((u.getLeastSignificantBits() ^ SERVICE.getLeastSignificantBits()) & ~ID) != 0) return null;
    return String.format("%012x", u.getLeastSignificantBits() & ID);
  }
}
