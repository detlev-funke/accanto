/// Höchstens max Vorgänge je Zeitspanne.
struct Budget {
  private var at: [Int64]
  private let span: Int64
  private var used = 0

  init(_ max: Int, span: Int64) { at = Array(repeating: 0, count: max); self.span = span }

  /// Millisekunden, bis wieder einer erlaubt ist; 0 = jetzt.
  func delay(_ now: Int64) -> Int64 { used < at.count ? 0 : Swift.max(0, at[used % at.count] + span - now) }

  mutating func take(_ now: Int64) -> Bool {
    if delay(now) > 0 { return false }
    at[used % at.count] = now
    used = used + 1 < 2 * at.count ? used + 1 : at.count // Ringstelle behalten
    return true
  }
}
