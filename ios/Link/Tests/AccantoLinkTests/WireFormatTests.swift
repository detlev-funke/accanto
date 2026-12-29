import Foundation
import XCTest
@testable import AccantoLink

/// The same fixed sequence as LinkTest.Tape in Java. Both must produce android/test/funkformat.txt packet for packet, otherwise the devices do not understand each other.
final class WireFormatTests: XCTestCase {
  func testFunkformatWieAndroid() throws {
    var file = URL(fileURLWithPath: #filePath)
    for _ in 0..<5 { file.deleteLastPathComponent() }
    let want = try String(contentsOf: file.appendingPathComponent("android/test/funkformat.txt"), encoding: .utf8).split(separator: "\n").map(String.init), got = Tape().run()
    XCTAssertGreaterThan(want.count, 50)
    for (i, (w, g)) in zip(want, got).enumerated() where w != g { return XCTFail("line \(i + 1): \(g) instead of \(w)") }
    XCTAssertEqual(want.count, got.count)
  }
}

private func pattern(_ n: Int, _ from: Int) -> Bytes { (0..<n).map { UInt8(truncatingIfNeeded: from + 7 * $0 + ($0 >> 8)) } }

private final class Tape {
  var lines: [String] = [], air: [() -> Void] = [], a = Side(), b = Side(), now: Int64 = 1000, drop = 0

  final class Way: Transport {
    var free = true, since: Int64 = 0
    let name: String, max: Int, fast: Bool, from: Side, to: Side
    unowned let tape: Tape
    var back: Way!
    init(_ tape: Tape, _ name: String, _ max: Int, _ fast: Bool, _ from: Side, _ to: Side) { self.tape = tape; self.name = name; self.max = max; self.fast = fast; self.from = from; self.to = to }
    func send(_ p: Bytes) {
      tape.log(name, p)
      let lost = tape.drop > 0
      if lost { tape.drop -= 1 }
      tape.air.append { [self] in from.link.sent(self); if !lost { to.link.receive(back, p) } }
    }
  }
  func ways(_ x: String, _ y: String, _ maxA: Int, _ maxB: Int, _ fast: Bool) -> (Way, Way) {
    let p = Way(self, x, maxA, fast, a, b), q = Way(self, y, maxB, fast, b, a)
    p.back = q; q.back = p
    return (p, q)
  }
  func log(_ who: String, _ p: Bytes) {
    let sum = p.reduce(UInt32(0x811c_9dc5)) { ($0 ^ UInt32($1)) &* 0x0100_0193 }
    lines.append("\(who) \(p.count) \(String(format: "%08x", sum)) \(p.prefix(12).map { String(format: "%02x", $0) }.joined())")
  }
  func settle() { while !air.isEmpty { air.removeFirst()() } }
  func wait(_ ms: Int64) { now += ms; a.link.tick(); b.link.tick(); settle() }

  func run() -> [String] {
    for id in ["000000000000", "0123456789ab", "ffffffffffff"] { lines.append("Kennung \(id) \(Beacon.uuid(id))"); XCTAssertEqual(Beacon.id(Beacon.uuid(id)), id) }
    let w = ways("A", "B", 60, 100, false)
    a.link = Link(out: true, nonce: pattern(8, 1), psm: 0, base: w.0, owner: a) { [unowned self] in now }
    b.link = Link(out: false, nonce: pattern(8, 0xa1), psm: 0x0123, base: w.1, owner: b) { [unowned self] in now }
    a.link.start(); settle()
    a.link.send(pattern(1, 1)) { _ in }; a.link.send(pattern(200, 2)) { _ in }; settle()
    lines.append("Verlust"); drop = 1; a.link.send(pattern(150, 3)) { _ in }; settle(); wait(2_000); wait(4_000)
    lines.append("Stille"); wait(9_000)
    lines.append("Viel"); b.link.send(pattern(9_000, 4)) { _ in }; for _ in 0..<6 { air.removeFirst()() }
    log("Ausweis", PacketStream.wrap(a.link.join()))
    let f = ways("A+", "B+", 2048, 1500, true)
    b.link.attachFast(f.1); a.link.attachFast(f.0); settle()
    lines.append("Zurück"); a.link.send(pattern(4_000, 5)) { _ in }; a.link.detach(f.0); b.link.detach(f.1); settle()
    lines.append("Ende"); a.link.close("fertig", polite: true); settle()
    XCTAssertTrue(b.got.count == 4 && a.got == [pattern(9_000, 4)] && b.got.last == pattern(4_000, 5) && b.closes == 1, "sequence \(b.got.count)/\(a.got.count)")
    return lines
  }
}
