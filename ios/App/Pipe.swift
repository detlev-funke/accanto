import CoreBluetooth

/// Schneller Weg für viele Daten: L2CAP-Kanal neben der GATT-Verbindung. Geht er nicht oder bricht er ab, läuft alles über GATT weiter.
@MainActor final class Pipe: NSObject, @preconcurrency Transport {
  var free = true, since: Int64 = 0
  let max = 2048, fast = true
  weak var link: Link?
  private unowned let radio: Radio
  private weak var host: Host? // gesetzt, solange der Ausweis fehlt
  private let channel: CBL2CAPChannel // hält den Kanal offen
  private let input: InputStream?, output: OutputStream?
  private var stream = PacketStream(), outbox: Bytes = []
  private var sending = false, over = false

  /// - Parameters:
  ///   - join: Ausweis, den der Anwählende zuerst schickt
  ///   - host: bei angenommenen Kanälen; dort weist sich die Gegenseite aus
  init(_ radio: Radio, _ channel: CBL2CAPChannel, join: Bytes? = nil, host: Host? = nil) {
    self.radio = radio; self.channel = channel; self.host = host
    input = channel.inputStream; output = channel.outputStream
    super.init()
    if let join { outbox = PacketStream.wrap(join) }
    for s in [input, output] as [Stream?] { s?.delegate = self; s?.schedule(in: .main, forMode: .common); s?.open() }
  }

  func drop() { close() }
  func send(_ p: Bytes) { outbox += PacketStream.wrap(p); sending = true; flush() }

  private func flush() {
    guard !over, let output else { return }
    while !outbox.isEmpty, output.hasSpaceAvailable {
      let n = output.write(outbox, maxLength: outbox.count)
      if n <= 0 { return close() }
      outbox.removeFirst(n)
    }
    if outbox.isEmpty, sending { sending = false; link?.sent(self) }
  }

  private func read() {
    guard let input else { return }
    var b = Bytes(repeating: 0, count: 16 * 1024)
    let n = input.read(&b, maxLength: b.count) // steht noch mehr an, meldet sich der Strom wieder
    if n <= 0 { return close() }
    guard let packets = try? stream.feed(b[..<n]) else { return close() }
    for p in packets where !over {
      if let link { link.receive(self, p) } else if let h = host { host = nil; h.remove(self); radio.joined(self, p) }
    }
  }

  func close() {
    if over { return }
    over = true
    for s in [input, output] as [Stream?] { s?.delegate = nil; s?.close(); s?.remove(from: .main, forMode: .common) }
    host?.remove(self)
    radio.gone(self)
    link?.detach(self)
  }
}

extension Pipe: @preconcurrency StreamDelegate {
  func stream(_ s: Stream, handle event: Stream.Event) {
    switch event {
    case .hasBytesAvailable: read()
    case .hasSpaceAvailable: flush()
    case .errorOccurred, .endEncountered: close()
    default: break
    }
  }
}
