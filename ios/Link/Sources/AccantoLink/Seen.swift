/// Zuletzt gesehene Kennungen mit ihrem Gerät. Begrenzt, damit erfundene Kennungen weder Speicher noch Oberfläche fluten.
struct Seen<Device> {
  static var max: Int { 256 }
  static var reports: Int { 50 }
  static var every: Int64 { 2_000 }
  static var keep: Int64 { 180_000 }

  private struct Entry { var device: Device; var at, told: Int64; var used: UInt64 }
  private var entries: [String: Entry] = [:]
  private var uses: UInt64 = 0
  private var reports = Budget(Self.reports, span: 1_000)

  /// Merkt sich das Gerät; true, wenn die Sichtung gemeldet werden soll.
  mutating func hit(_ id: String, _ device: Device, _ now: Int64) -> Bool {
    uses += 1
    var e = entries[id] ?? Entry(device: device, at: now, told: now - Self.every, used: uses)
    if entries[id] == nil, entries.count >= Self.max, let oldest = entries.min(by: { $0.value.used < $1.value.used }) { entries[oldest.key] = nil }
    e.device = device; e.at = now; e.used = uses
    let tell = now - e.told >= Self.every && reports.take(now)
    if tell { e.told = now }
    entries[id] = e
    return tell
  }

  mutating func device(_ id: String, _ now: Int64) -> Device? {
    guard let e = entries[id] else { return nil }
    uses += 1; entries[id]?.used = uses
    return now - e.at > Self.keep ? nil : e.device
  }

  mutating func clear() { entries.removeAll() }
}
