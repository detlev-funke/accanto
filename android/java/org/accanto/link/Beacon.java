package org.accanto.link;

import java.util.UUID;

/**
 * The ID as a service UUID: the front like our service, the last 6 bytes are the ID. iPhones cannot advertise service data,
 * only UUIDs; this way the ID is still in the main packet unabridged.
 */
public final class Beacon {
  public static final UUID SERVICE = UUID.fromString("0eeb99de-80d8-4787-9bca-eb828c5dd721");
  private static final long ID = (1L << 48) - 1;
  /** For scan filters: only the fixed part counts. */
  public static final UUID MASK = new UUID(-1L, ~ID);

  /** @param id 12 hex characters */
  public static UUID uuid(String id) { return new UUID(SERVICE.getMostSignificantBits(), SERVICE.getLeastSignificantBits() & ~ID | Long.parseLong(id, 16) & ID); }

  /** ID from an advertised UUID; null if it is not ours (the service itself is not an ID either). */
  public static String id(UUID u) {
    if (u.equals(SERVICE) || u.getMostSignificantBits() != SERVICE.getMostSignificantBits() || ((u.getLeastSignificantBits() ^ SERVICE.getLeastSignificantBits()) & ~ID) != 0) return null;
    return String.format("%012x", u.getLeastSignificantBits() & ID);
  }
}
