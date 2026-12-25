import Foundation
import XCTest
@testable import AccantoLink

/// Zwei Verbindungen über einen simulierten, launischen Funk mit künstlicher Uhr.
final class World {
  private struct Event { let at: Int64, order: Int, run: () -> Void }
  private var events: [Event] = [] // aufsteigend
  private var order = 0
  var now: Int64 = 1_000

  func after(_ ms: Int64, _ run: @escaping () -> Void) {
    let at = now + ms
    order += 1
    var low = 0, high = events.count
    while low < high { let m = (low + high) / 2; if events[m].at <= at { low = m + 1 } else { high = m } }
    events.insert(Event(at: at, order: order, run: run), at: low)
  }
  func run(_ ms: Int64) {
    let until = now + ms
    while let e = events.first, e.at <= until { events.removeFirst(); now = e.at; e.run() }
    now = until
  }
}

/// Wiederholbarer Zufall (SplitMix64).
struct Dice: RandomNumberGenerator {
  private var state: UInt64
  init(_ seed: Int) { state = UInt64(bitPattern: Int64(seed)) &* 0x9E37_79B9_7F4A_7C15 }
  mutating func next() -> UInt64 {
    state &+= 0x9E37_79B9_7F4A_7C15
    var z = state
    z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
    z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
    return z ^ (z >> 31)
  }
  mutating func chance(_ p: Double) -> Bool { p > 0 && Double.random(in: 0..<1, using: &self) < p }
}
func bytes(_ n: Int, _ seed: Int) -> Bytes { var d = Dice(seed); return (0..<n).map { _ in UInt8.random(in: 0...255, using: &d) } }

/// Ein Weg in eine Richtung mit wählbaren Fehlern.
final class Wire: Transport {
  var free = true, since: Int64 = 0
  let max: Int, fast: Bool
  private let w: World
  private var dice: Dice
  var loss = 0.0, dup = 0.0, swap = 0.0, cut = Int.max, stuck = false, perPacket: Int64 = 5, packets = 0
  unowned var to: Side!, from: Side!, back: Wire!

  init(_ w: World, _ max: Int, fast: Bool, _ seed: Int) { self.w = w; self.max = max; self.fast = fast; dice = Dice(seed) }

  func send(_ p: Bytes) {
    XCTAssertTrue(!free && p.count <= max, "Paket passt nicht: \(p.count) > \(max)")
    packets += 1
    if stuck { return }
    w.after(perPacket) { [self] in from.link.sent(self) }
    if dice.chance(loss) { return }
    let q = Bytes(p.prefix(cut)), delay = 20 + (dice.chance(swap) ? Int64.random(in: 0..<40, using: &dice) : 0)
    w.after(delay) { [self] in to.link.receive(back, q) }
    if dice.chance(dup) { w.after(delay + Int64.random(in: 0..<30, using: &dice)) { [self] in to.link.receive(back, q) } }
  }
}

final class Side: Link.Owner {
  var link: Link!, got: [Bytes] = [], ups = 0, closes = 0, reason: String?, loads = 0
  func up() { ups += 1 }
  func frame(_ d: Bytes) { XCTAssertEqual(closes, 0, "Rahmen nach dem Ende"); got.append(d) }
  func closed(_ why: String) { closes += 1; reason = why }
  func load(_ on: Bool) { if on { loads += 1 } }
}

final class Pair {
  let w: World, a = Side(), b = Side(), ab: Wire, ba: Wire
  private var more: [Wire] = []

  init(_ mtuA: Int, _ mtuB: Int, _ seed: Int, _ world: World = World()) {
    w = world
    ab = Wire(w, mtuA, fast: false, seed); ba = Wire(w, mtuB, fast: false, seed + 1)
    join(ab, ba)
    a.link = Link(out: true, nonce: bytes(8, seed), psm: 0, base: ab, owner: a) { [w] in w.now }
    b.link = Link(out: false, nonce: bytes(8, seed + 9), psm: 0x80, base: ba, owner: b) { [w] in w.now }
    ticks()
  }
  private func join(_ x: Wire, _ y: Wire) { x.back = y; y.back = x; x.from = a; x.to = b; y.from = b; y.to = a; more += [x, y] }
  private func ticks() { w.after(1000) { [self] in a.link.tick(); b.link.tick(); ticks() } }

  func faults(_ loss: Double, _ dup: Double, _ swap: Double) -> Pair { for x in [ab, ba] { x.loss = loss; x.dup = dup; x.swap = swap }; return self }
  func open(line: UInt = #line) -> Pair { a.link.start(); w.run(10_000); XCTAssertEqual([a.ups, b.ups], [1, 1], "Begrüßung", line: line); return self }
  /// Schnellen Weg legen, wie es die Hülle auf Wunsch tut.
  func fast(_ seed: Int) -> (Wire, Wire) {
    let x = Wire(w, 2048, fast: true, seed), y = Wire(w, 2048, fast: true, seed + 1)
    join(x, y); x.perPacket = 1; y.perPacket = 1
    XCTAssertTrue(b.link.joined(by: a.link.join()), "Ausweis für den schnellen Weg")
    b.link.attachFast(y); a.link.attachFast(x)
    return (x, y)
  }

  /// Schickt Rahmen in beide Richtungen und prüft Inhalt, Reihenfolge und Bestätigung.
  func exchange(_ time: Int64, _ sizes: Int..., line: UInt = #line) {
    var done: [Outcome] = []
    let a0 = a.got.count, b0 = b.got.count
    for (i, n) in sizes.enumerated() {
      let x = Outcome(), y = Outcome()
      done += [x, y]
      a.link.send(bytes(n, i), x.done); b.link.send(bytes(n, 100 + i), y.done)
    }
    w.run(time)
    XCTAssertEqual(a.closes + b.closes, 0, "unerwartet zu: \(a.reason ?? "") / \(b.reason ?? "")", line: line)
    XCTAssertTrue(Array(b.got.dropFirst(b0)) == sizes.enumerated().map { bytes($1, $0) }, "Inhalt hin", line: line)
    XCTAssertTrue(Array(a.got.dropFirst(a0)) == sizes.enumerated().map { bytes($1, 100 + $0) }, "Inhalt her", line: line)
    for o in done { XCTAssertTrue(o.ok, "Bestätigung: \(o.calls) \(o.error ?? "")", line: line) }
    XCTAssertTrue(a.link.idle && b.link.idle, "nicht leer", line: line)
  }
}

final class Outcome {
  var calls = 0, error: String?
  func done(_ e: String?) { calls += 1; error = e }
  var ok: Bool { calls == 1 && error == nil }
}
