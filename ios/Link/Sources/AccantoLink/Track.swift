import Foundation

/// Filters locations and headings, so that the UI only gets what is new and usable. Times in ms of a clock that never jumps back.
struct Track {
  static let every: Int64 = 2_000, rest: Int64 = 10_000, stale: Int64 = 15_000, turn: Int64 = 200
  static let step = 3.0, coarse = 50.0

  private var fix: (lat: Double, lon: Double, acc: Double, at: Int64)?
  private var turned: (deg: Double, at: Int64)?

  /// true if the location should be reported: at most every 2 s, every 10 s when standing still.
  mutating func fix(_ lat: Double, _ lon: Double, _ acc: Double, _ now: Int64) -> Bool {
    guard abs(lat) <= 90, abs(lon) <= 180, acc > 0, acc < 1e6 else { return false }
    if let f = fix {
      let since = now - f.at
      if since < Self.every { return false }
      if acc > Self.coarse, acc > 3 * f.acc, since < Self.stale { return false } // a radio cell does not displace fresh GPS
      if Self.distance(f.lat, f.lon, lat, lon) < Self.step, acc > f.acc / 2, since < Self.rest { return false }
    }
    fix = (lat, lon, acc, now)
    return true
  }

  /// Metres; accurate enough for short distances.
  static func distance(_ lat1: Double, _ lon1: Double, _ lat2: Double, _ lon2: Double) -> Double {
    let east = (lon2 - lon1).remainder(dividingBy: 360) * cos((lat1 + lat2) / 2 * .pi / 180)
    return hypot(lat2 - lat1, east) * 111_195
  }

  /// Heading normalised to 0 up to below 360; nil if it should not be reported: at most 5 per second and only when turning.
  mutating func turn(_ deg: Double, _ now: Int64) -> Double? {
    guard deg.isFinite else { return nil }
    let d = (deg.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
    if let t = turned, now - t.at < Self.turn || abs((d - t.deg).remainder(dividingBy: 360)) < 1 { return nil }
    turned = (d, now)
    return d
  }
}
