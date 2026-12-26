/// Eine Verbindung: macht aus verlierbaren Paketen einen geordneten, bestätigten Strom von Rahmen.
/// Kennt kein CoreBluetooth und keine Threads – alle Aufrufe kommen vom selben Thread. Spricht dasselbe wie android/java/org/accanto/link/Link.java;
/// android/test/funkformat.txt hält das Byte für Byte fest.
///
/// Der Strom besteht aus Rahmen [Länge:4][Daten]. DATA-Pakete tragen ihre Stelle im Strom, deshalb sind Verlust, Dopplung,
/// Vertauschung, Kürzung und der Wechsel des Weges mitten im Rahmen harmlos: Der Empfänger bestätigt, bis wohin
/// er lückenlos hat, der Sender setzt dort neu an.
final class Link {
  static let maxFrame = 256 * 1024, maxWaiting: Int64 = 4 * 1024 * 1024, maxFrames = 256, minPacket = 20
  static let HELLO: UInt8 = 1, DATA: UInt8 = 2, ACK: UInt8 = 3, NAK: UInt8 = 4, PING: UInt8 = 5, PONG: UInt8 = 6, WANT: UInt8 = 7, BYE: UInt8 = 8, JOIN: UInt8 = 9, SLOW: UInt8 = 10
  static let version: UInt8 = 1, dataHead = 5, heavyAt: Int64 = 8 * 1024, framesPerSecond = 1000
  static let window: Int64 = 8 * 1024, fastWindow: Int64 = 64 * 1024 // unbestätigt unterwegs; der Empfänger bestätigt je Viertel
  static let pingAfter: Int64 = 8_000, deadAfter: Int64 = 25_000, helloEvery: Int64 = 2_000, resendAfter: Int64 = 1_500

  /// Ohne jede Bestätigung: so lange gilt der schnelle Weg noch als lebendig, so lange der Grundweg. Funk kann in einer Richtung lautlos verstummen.
  static let fastStall: Int64 = 2_000, stall: Int64 = 3_500 // reicht für zwei Wiederholungen
  static let probeTime: Int64 = 1_500

  protocol Owner: AnyObject {
    func up()
    func frame(_ data: Bytes)
    /// Genau einmal, auch wenn `up` nie kam.
    func closed(_ reason: String)
    /// Viel zu senden (true) bzw. alles bestätigt (false).
    func load(_ heavy: Bool)
  }
  /// nil = vollständig angekommen
  typealias Done = (_ error: String?) -> Void

  private struct Out {
    let data: Bytes, start: Int64, done: Done
    var end: Int64 { start + 4 + Int64(data.count) }
  }

  let out: Bool
  private weak var owner: Owner?
  private let clock: Clock
  private let hello: Bytes
  private var peerHello: Bytes?
  private let base: Transport
  private var fast: Transport?
  private(set) var isUp = false, isClosed = false
  /// Beendet, weil keine Antwort mehr kam: Die Gegenseite weiß davon nichts.
  private(set) var silent = false
  private var pumping = false, bye = false, heavy = false

  // Senden: una ≤ next ≤ end, sent = weiteste je gesendete Stelle. Nicht privat, damit die Tests den Überlauf prüfen können.
  private var queue: [Out] = []
  var una: Int64 = 0, next: Int64 = 0, sent: Int64 = 0, end: Int64 = 0
  private var progressAt: Int64 = 0, movedAt: Int64 = 0
  // Empfangen
  var got: Int64 = 0
  private var head: Bytes = [], need = -1, body: Bytes = []
  private var unacked = 0, frames = 0, nakFor: Int64 = -1, nakAt: Int64 = 0, frameSecond: Int64 = 0

  private var heardAt: Int64, pingAt: Int64 = 0, helloAt: Int64, probeUntil: Int64 = 0
  private var helloDue: Bool, ackDue = false, nakDue = false, pingDue = false, pongDue = false, wantDue = false, slowDue = false

  /// - Parameters:
  ///   - nonce: 8 zufällige Byte
  ///   - psm: L2CAP-Kanal, auf dem wir annehmen, 0 = keiner
  init(out: Bool, nonce: Bytes, psm: UInt16, base: Transport, owner: Owner, clock: @escaping Clock) {
    precondition(nonce.count == 8, "Nonce braucht 8 Byte")
    self.out = out; self.base = base; self.owner = owner; self.clock = clock
    hello = [Link.HELLO, Link.version] + nonce + [UInt8(psm >> 8), UInt8(psm & 255)]
    heardAt = clock(); helloAt = heardAt
    helloDue = out
  }

  /// Beginnt die Begrüßung (nur auf der anwählenden Seite nötig).
  func start() { pump() }

  var isFast: Bool { fast != nil }
  var idle: Bool { queue.isEmpty }
  /// Wartet auf eine Antwort: dann öfter `tick` aufrufen.
  var waiting: Bool { !isUp || !queue.isEmpty || probeUntil > 0 }
  var peerPsm: UInt16 { peerHello.map { UInt16($0[10]) << 8 | UInt16($0[11]) } ?? 0 }

  /// Erstes Paket auf dem schnellen Weg: weist nach, zu welcher Verbindung er gehört.
  func join() -> Bytes { [Link.JOIN] + (peerHello?[2..<10] ?? []) }
  func joined(by p: Bytes) -> Bool { isUp && p.count == 9 && p[0] == Link.JOIN && p[1...] == hello[2..<10] }
  /// Dieselbe Begrüßung noch einmal? Sonst hat die Gegenseite neu begonnen.
  func greeted(by p: Bytes) -> Bool { peerHello == nil || peerHello! == Bytes(p.prefix(12)) }

  // MARK: Senden

  func send(_ data: Bytes, _ done: @escaping Done) {
    if isClosed { return done("Die Verbindung ist zu.") }
    if data.isEmpty || data.count > Link.maxFrame { return done("Der Rahmen ist leer oder zu groß.") }
    if queue.count >= Link.maxFrames || end - una + Int64(data.count) > Link.maxWaiting { return done("Es warten zu viele Rahmen.") }
    let o = Out(data: data, start: end, done: done)
    if queue.isEmpty { movedAt = clock() }
    queue.append(o); end = o.end
    if !heavy, end - una >= Link.heavyAt { heavy = true; if !out, fast == nil { wantDue = true }; owner?.load(true) }
    pump()
  }

  /// Das Netz hat sich geändert: Manche Handys verstummen dabei in einer Richtung, ohne dass es jemand meldet. Antwortet niemand binnen `probeTime`, ist Schluss.
  func probe() {
    if !isUp || isClosed || probeUntil > 0 { return }
    probeUntil = clock() + Link.probeTime; pingDue = true
    pump()
  }

  /// Der Weg ist für das nächste Paket frei.
  func sent(_ t: Transport) { t.free = true; pump() }

  /// Nur Großes nimmt den schnellen Weg. Alles andere bleibt auf dem Grundweg, denn der schnelle kann unbemerkt tot sein.
  private var rushing: Bool { heavy && fast != nil }

  private func pump() {
    if pumping { return }
    pumping = true
    defer { pumping = false }
    while true {
      var way = base, p = base.free ? control() : nil
      if p == nil {
        if rushing, let fast { way = fast }
        if way.free { p = data(way) }
      }
      guard let p else { return }
      way.free = false; way.since = clock()
      way.send(p)
    }
  }

  private func control() -> Bytes? {
    if bye { bye = false; return [Link.BYE] }
    if isClosed { return nil }
    if helloDue { helloDue = false; helloAt = clock(); return hello }
    if !isUp { return nil }
    if slowDue { slowDue = false; return [Link.SLOW] }
    if nakDue || ackDue { let type = nakDue ? Link.NAK : Link.ACK; nakDue = false; ackDue = false; unacked = 0; return Link.numbered(type, got) }
    if pongDue { pongDue = false; return [Link.PONG] }
    if pingDue { pingDue = false; return [Link.PING] }
    if wantDue { wantDue = false; return [Link.WANT] }
    return nil
  }

  private func data(_ t: Transport) -> Bytes? {
    if !isUp || isClosed { return nil }
    let n = Int(min(min(end, una + (t.fast ? Link.fastWindow : Link.window)) - next, Int64(max(t.max, Link.minPacket) - Link.dataHead)))
    if n <= 0 { return nil }
    if next == una { progressAt = clock() }
    var p = Link.numbered(Link.DATA, next)
    let size = Link.dataHead + n
    p.reserveCapacity(size)
    for o in queue where next >= o.start && next < o.end {
      while p.count < size, next < o.start + 4 { p.append(UInt8(truncatingIfNeeded: o.data.count >> (24 - 8 * Int(next - o.start)))); next += 1 }
      if p.count == size { break }
      let from = Int(next - o.start - 4), len = min(size - p.count, o.data.count - from)
      p += o.data[from ..< from + len]
      next += Int64(len)
      if p.count == size { break }
    }
    sent = max(sent, next)
    return p
  }

  private static func numbered(_ type: UInt8, _ pos: Int64) -> Bytes { [type] + [24, 16, 8, 0].map { UInt8(truncatingIfNeeded: pos >> $0) } }

  /// Volle Stelle aus ihren unteren 32 Bit, gerechnet von einer nahen bekannten Stelle.
  private static func near(_ base: Int64, _ p: Bytes) -> Int64 {
    let low = p[1...4].reduce(UInt32(0)) { $0 << 8 | UInt32($1) }
    return base + Int64(Int32(bitPattern: low &- UInt32(truncatingIfNeeded: base)))
  }

  // MARK: Empfangen

  func receive(_ t: Transport, _ p: Bytes) {
    guard !isClosed, let type = p.first else { return }
    let now = clock()
    heardAt = now
    switch type {
    case Link.HELLO: greet(p)
    case Link.BYE: return close("Die Gegenseite hat aufgelegt.", polite: false)
    case Link.PING: pongDue = true
    case Link.PONG: probeUntil = 0
    case Link.WANT: if isUp, out { owner?.load(true) }
    case Link.SLOW: if isUp, fast != nil { slow(tell: false) }
    case Link.DATA: if isUp, p.count > Link.dataHead { data(t, p, now) }
    case Link.ACK, Link.NAK: if isUp, p.count >= Link.dataHead { acked(Link.near(una, p), gap: type == Link.NAK, now) }
    default: break // Unbekanntes stammt von neueren Fassungen
    }
    if !isClosed { pump() }
  }

  private func greet(_ p: Bytes) {
    if p.count < 12 || Int8(bitPattern: p[1]) < 1 { return close("Die Gegenseite spricht eine andere Fassung.", polite: true) }
    if !greeted(by: p) { return close("Die Gegenseite hat neu begonnen.", polite: false) }
    if !out { helloDue = true }
    if isUp { return }
    peerHello = Bytes(p.prefix(12))
    isUp = true; movedAt = clock()
    if !out { pump() } // erst zurückgrüßen, dann Daten
    owner?.up()
  }

  private func data(_ t: Transport, _ p: Bytes, _ now: Int64) {
    let pos = Link.near(got, p), len = p.count - Link.dataHead
    if pos > got { // Lücke: einmal melden, erst nach einer Weile wieder
      if nakFor != got || now - nakAt > 1500 { nakFor = got; nakAt = now; nakDue = true }
      return
    }
    if got - pos >= Int64(len) { ackDue = true; return } // schon da: Unsere Bestätigung ging wohl verloren
    let skip = Int(got - pos)
    unacked += len - skip
    got += Int64(len - skip)
    if unacked >= Int(t.fast ? Link.fastWindow : Link.window) / 4 { ackDue = true }
    feed(p, Link.dataHead + skip, now)
  }

  private func feed(_ p: Bytes, _ from: Int, _ now: Int64) {
    var i = from
    while i < p.count, !isClosed {
      if need < 0 {
        head.append(p[i]); i += 1
        if head.count < 4 { continue }
        need = head.reduce(0) { $0 << 8 | Int($1) } // 64 Bit, wird also nie negativ
        head.removeAll(keepingCapacity: true)
        if need < 1 || need > Link.maxFrame { return close("Die Gegenseite schickt ungültige Rahmen.", polite: true) }
        body = [] // Speicher wächst nur mit dem, was wirklich ankommt
        continue
      }
      let n = min(p.count - i, need - body.count)
      body += p[i ..< i + n]
      i += n
      if body.count < need { continue }
      let whole = body
      body = []; need = -1; ackDue = true
      if now - frameSecond >= 1000 { frameSecond = now; frames = 0 }
      frames += 1
      if frames > Link.framesPerSecond { return close("Die Gegenseite schickt zu viele Rahmen.", polite: true) }
      owner?.frame(whole)
    }
  }

  private func acked(_ pos: Int64, gap: Bool, _ now: Int64) {
    if pos < una || pos > sent { return } // veraltet oder erfunden
    if pos > una { una = pos; progressAt = now; movedAt = now; probeUntil = 0; next = max(next, una) }
    if gap { next = una }
    while let o = queue.first, o.end <= una { queue.removeFirst(); o.done(nil) }
    if heavy, queue.isEmpty, !isClosed { heavy = false; owner?.load(false) }
  }

  // MARK: Wege und Zeit

  /// Schneller Weg steht: ab jetzt geht Großes darüber.
  func attachFast(_ t: Transport) { if isClosed { return }; fast = t; movedAt = clock(); pump() }

  /// Ein Weg ist weg. Der schnelle ist ersetzbar, der Grundweg nicht.
  func detach(_ t: Transport) {
    if isClosed { return }
    if t === fast { slow(tell: true) } else if t === base { close("Die Verbindung ist abgerissen.", polite: false) }
  }

  /// Zurück auf den Grundweg.
  /// - Parameter tell: Gegenseite Bescheid geben, sie merkt es sonst vielleicht nicht
  private func slow(tell: Bool) {
    let old = fast
    fast = nil; next = una; movedAt = clock(); slowDue = tell
    old?.drop()
    pump()
  }

  /// Etwa jede Sekunde aufrufen, solange `waiting` gilt jede halbe.
  func tick() {
    if isClosed { return }
    let now = clock()
    if now - heardAt > Link.deadAfter { return fade("Die Gegenseite antwortet nicht mehr.") }
    if probeUntil > 0, now >= probeUntil { return fade("Die Verbindung ist verstummt.") }
    if let f = fast, (!f.free && now - f.since >= Link.fastStall) || (rushing && now - movedAt >= Link.fastStall) { return slow(tell: true) }
    if !base.free, now - base.since >= Link.stall { silent = true; return detach(base) }
    if isUp, !rushing, !queue.isEmpty, now - movedAt >= Link.stall { return fade("Es kommt nichts mehr an.") }
    if unacked > 0 { ackDue = true } // auch Angefangenes bestätigen, damit drüben Fortschritt zu sehen ist
    if !isUp { if out, now - helloAt >= Link.helloEvery { helloDue = true } } else {
      if now - heardAt >= Link.pingAfter, now - pingAt >= Link.pingAfter / 2 { pingAt = now; pingDue = true }
      if next > una, now - progressAt >= Link.resendAfter { next = una; progressAt = now }
    }
    pump()
  }

  private func fade(_ reason: String) { silent = true; close(reason, polite: true) }

  /// - Parameter polite: Gegenseite noch Bescheid sagen; der Weg bleibt dafür einen Moment offen
  func close(_ reason: String, polite: Bool) {
    if isClosed { return }
    isClosed = true; body = []
    while !queue.isEmpty { queue.removeFirst().done(reason) }
    if polite { bye = true; pump() }
    owner?.closed(reason)
  }
}
