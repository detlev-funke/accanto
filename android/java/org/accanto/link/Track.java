package org.accanto.link;

/** Filters locations and headings so that the UI only gets what is new and usable. Times in ms of a clock that never jumps back. */
public final class Track {
  static final long EVERY = 2_000, REST = 10_000, STALE = 15_000, TURN = 200;
  static final double STEP = 3, COARSE = 50;

  private boolean known, turned;
  private double lat, lon, acc, deg;
  private long at, turnedAt;

  /** true if the location should be reported: at most every 2 s, every 10 s when standing still. */
  public boolean fix(double lat, double lon, double acc, long now) {
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && acc > 0 && acc < 1e6)) return false;
    if (known) {
      long since = now - at;
      if (since < EVERY) return false;
      if (acc > COARSE && acc > 3 * this.acc && since < STALE) return false; // a cell tower fix does not displace fresh GPS
      if (distance(this.lat, this.lon, lat, lon) < STEP && acc > this.acc / 2 && since < REST) return false;
    }
    known = true; this.lat = lat; this.lon = lon; this.acc = acc; at = now;
    return true;
  }

  /** Metres; accurate enough for short distances. */
  static double distance(double lat1, double lon1, double lat2, double lon2) {
    double east = Math.IEEEremainder(lon2 - lon1, 360) * Math.cos(Math.toRadians((lat1 + lat2) / 2));
    return Math.hypot(lat2 - lat1, east) * 111_195;
  }

  /** Heading brought to 0 to below 360; -1 if it should not be reported: at most 5 per second and only when turning. */
  public double turn(double deg, long now) {
    if (Double.isNaN(deg) || Double.isInfinite(deg)) return -1;
    double d = (deg % 360 + 360) % 360;
    if (turned && (now - turnedAt < TURN || Math.abs(Math.IEEEremainder(d - this.deg, 360)) < 1)) return -1;
    turned = true; this.deg = d; turnedAt = now;
    return d;
  }

  /**
   * Where the phone is pointing, from the rotation matrix (device → east, north, up). Held flat, the top edge of the image counts, upright the back;
   * the sum of both is right in between too.
   * @param rotation rotation of the image in quarters (Display.getRotation)
   */
  public static double heading(float[] r, int rotation) {
    int column = rotation % 2 == 0 ? 1 : 0, sign = rotation < 2 ? 1 : -1;
    return Math.toDegrees(Math.atan2(sign * r[column] - r[2], sign * r[3 + column] - r[5]));
  }
}
