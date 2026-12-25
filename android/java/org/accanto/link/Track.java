package org.accanto.link;

/** Siebt Standorte und Blickrichtungen, damit die Oberfläche nur bekommt, was neu und brauchbar ist. Zeiten in ms einer Uhr, die nie zurückspringt. */
public final class Track {
  static final long EVERY = 2_000, REST = 10_000, STALE = 15_000, TURN = 200;
  static final double STEP = 3, COARSE = 50;

  private boolean known, turned;
  private double lat, lon, acc, deg;
  private long at, turnedAt;

  /** true, wenn der Standort gemeldet werden soll: höchstens alle 2 s, im Stehen alle 10 s. */
  public boolean fix(double lat, double lon, double acc, long now) {
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && acc > 0 && acc < 1e6)) return false;
    if (known) {
      long since = now - at;
      if (since < EVERY) return false;
      if (acc > COARSE && acc > 3 * this.acc && since < STALE) return false; // Funkzelle verdrängt kein frisches GPS
      if (distance(this.lat, this.lon, lat, lon) < STEP && acc > this.acc / 2 && since < REST) return false;
    }
    known = true; this.lat = lat; this.lon = lon; this.acc = acc; at = now;
    return true;
  }

  /** Meter; für kurze Strecken genau genug. */
  static double distance(double lat1, double lon1, double lat2, double lon2) {
    double east = Math.IEEEremainder(lon2 - lon1, 360) * Math.cos(Math.toRadians((lat1 + lat2) / 2));
    return Math.hypot(lat2 - lat1, east) * 111_195;
  }

  /** Richtung auf 0 bis unter 360 gebracht; -1, wenn sie nicht gemeldet werden soll: höchstens 5 je Sekunde und nur bei Drehung. */
  public double turn(double deg, long now) {
    if (Double.isNaN(deg) || Double.isInfinite(deg)) return -1;
    double d = (deg % 360 + 360) % 360;
    if (turned && (now - turnedAt < TURN || Math.abs(Math.IEEEremainder(d - this.deg, 360)) < 1)) return -1;
    turned = true; this.deg = d; turnedAt = now;
    return d;
  }

  /**
   * Wohin das Handy zeigt, aus der Drehmatrix (Gerät → Osten, Norden, oben). Flach zählt die Oberkante des Bildes, aufrecht die Rückseite;
   * die Summe beider stimmt auch dazwischen.
   * @param rotation Drehung des Bildes in Vierteln (Display.getRotation)
   */
  public static double heading(float[] r, int rotation) {
    int column = rotation % 2 == 0 ? 1 : 0, sign = rotation < 2 ? 1 : -1;
    return Math.toDegrees(Math.atan2(sign * r[column] - r[2], sign * r[3 + column] - r[5]));
  }
}
