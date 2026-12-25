/// Uhr, die nicht zählt, solange iOS die App schlafen legt: Schlafen ist keine Funkstille. Muss dafür etwa jede Sekunde gefragt werden.
final class WakeClock {
  private let real: Clock, step: Int64
  private var last: Int64, slept: Int64 = 0

  init(step: Int64 = 3_000, _ real: @escaping Clock) { self.real = real; self.step = step; last = real() }

  func now() -> Int64 {
    let r = real()
    if r - last > step { slept += r - last - step }
    last = r
    return r - slept
  }
  /// Nach einer Zeit ohne Verbindungen, in der niemand gefragt hat.
  func resume() { slept += real() - last; last = real() }
}
