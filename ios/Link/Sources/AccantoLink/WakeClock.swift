/// Clock that does not count while iOS puts the app to sleep: sleeping is not radio silence. Must be asked about every second for that.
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
  /// After a time without connections in which nobody asked.
  func resume() { slept += real() - last; last = real() }
}
