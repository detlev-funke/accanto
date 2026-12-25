/// Pakete auf einem Byte-Strom (L2CAP): [Länge:2][Paket].
struct PacketStream {
  static let max = 4096
  struct Broken: Error {}
  private var waiting: Bytes = []

  /// Nimmt gelesene Bytes entgegen und liefert die Pakete, die damit vollständig sind.
  mutating func feed(_ bytes: some Sequence<UInt8>) throws -> [Bytes] {
    waiting += bytes
    var out: [Bytes] = [], i = 0
    while waiting.count - i >= 2 {
      let n = Int(waiting[i]) << 8 | Int(waiting[i + 1])
      if n < 1 || n > Self.max { throw Broken() }
      if waiting.count - i - 2 < n { break }
      out.append(Bytes(waiting[i + 2 ..< i + 2 + n]))
      i += 2 + n
    }
    waiting.removeFirst(i)
    return out
  }

  static func wrap(_ packet: Bytes) -> Bytes { [UInt8(packet.count >> 8), UInt8(packet.count & 255)] + packet }
}
