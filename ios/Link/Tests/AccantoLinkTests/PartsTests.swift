import XCTest
@testable import AccantoLink

final class PartsTests: XCTestCase {
  func testDrosselung() {
    var b = Budget(4, span: 30_000)
    for i in 0..<4 { XCTAssertTrue(b.take(1000 + Int64(i)), "zu streng") }
    XCTAssertTrue(!b.take(2000) && b.delay(2000) == 29_000)
    XCTAssertTrue(b.take(31_000) && !b.take(31_000) && b.take(31_001), "Fenster wandert nicht")
    var ok: [Int64] = [], r = Dice(1), t: Int64 = 100_000
    while ok.count < 2000 {
      t += Int64.random(in: 0..<5000, using: &r)
      if b.take(t) { if ok.count >= 4 { XCTAssertGreaterThanOrEqual(t - ok[ok.count - 4], 30_000) }; ok.append(t) }
    }
  }

  func testSichtungen() {
    typealias S = Seen<String>
    var s = S()
    XCTAssertTrue(s.hit("a", "g1", 0) && !s.hit("a", "g2", 1999) && s.hit("a", "g3", 2000) && s.device("a", 2000) == "g3", "Drosselung")
    XCTAssertTrue(s.device("a", 2000 + S.keep + 1) == nil && s.device("b", 0) == nil, "Verfall")
    let told = (0..<10_000).filter { s.hit("x\($0)", "g", 5000) }.count
    XCTAssertTrue(told == S.reports && s.device("a", 5000) == nil && s.device("x9999", 5000) != nil, "Flut: \(told)")
  }

  func testPaketeImByteStrom() throws {
    let a = bytes(300, 1), two = PacketStream.wrap(a) + PacketStream.wrap(a)
    for step in [1, 7, 303, 1000] { // beliebig zerstückelt
      var s = PacketStream(), got: [Bytes] = []
      for i in stride(from: 0, to: two.count, by: step) { got += try s.feed(two[i ..< min(i + step, two.count)]) }
      XCTAssertEqual(got, [a, a])
    }
    var s = PacketStream()
    XCTAssertEqual(try s.feed([0, 5, 1]), [], "unvollständig")
    for bad: Bytes in [[0, 0], [255, 255, 0]] { var s = PacketStream(); XCTAssertThrowsError(try s.feed(bad)) }
  }

  func testKennung() {
    XCTAssertNil(Beacon.id(Beacon.service)); XCTAssertNil(Beacon.id("00000000-0000-0000-0000-000000000005")); XCTAssertNil(Beacon.id("180A"))
    XCTAssertEqual(Beacon.uuid("0a0b0c0d0e0f"), "0eeb99de-80d8-4787-9bca-0a0b0c0d0e0f")
    XCTAssertEqual(Beacon.id("0EEB99DE-80D8-4787-9BCA-0A0B0C0D0E0F"), "0a0b0c0d0e0f") // CoreBluetooth schreibt groß
    XCTAssertFalse(Beacon.valid("0A0B0C0D0E0F") || Beacon.valid("0a") || Beacon.valid("0a0b0c0d0e0g"))
  }

  func testSchlafIstKeineFunkstille() {
    var real: Int64 = 1000
    let c = WakeClock { real }
    real = 2000; XCTAssertEqual(c.now(), 2000)
    real = 600_000; XCTAssertEqual(c.now(), 5000, "Schlaf zählt höchstens 3 s")
    real = 601_000; XCTAssertEqual(c.now(), 6000)
    real = 900_000; c.resume(); XCTAssertEqual(c.now(), 6000)
  }

  func testStandorte() {
    var t = Track()
    let m = 1 / 111_195.0 // ein Meter in Grad
    XCTAssertFalse(t.fix(.nan, 0, 5, 0) || t.fix(91, 0, 5, 0) || t.fix(1, 1, 0, 0), "Unsinn angenommen")
    XCTAssertTrue(t.fix(50, 8, 10, 0)); XCTAssertFalse(t.fix(50 + 20 * m, 8, 10, 1_999)); XCTAssertTrue(t.fix(50 + 20 * m, 8, 10, 2_000), "2 s")
    XCTAssertFalse(t.fix(50 + 21 * m, 8, 10, 5_000)); XCTAssertTrue(t.fix(50 + 21 * m, 8, 10, 12_000), "im Stehen")
    XCTAssertTrue(t.fix(50 + 21 * m, 8, 4, 14_000), "genauer geworden")
    XCTAssertFalse(t.fix(50 + 900 * m, 8, 800, 17_000)); XCTAssertTrue(t.fix(50 + 900 * m, 8, 800, 29_000), "Funkzelle")
    XCTAssertEqual(Track.distance(50, 179.9999, 50, -179.9999), 14.3, accuracy: 0.1, "Datumsgrenze")
  }

  func testBlickrichtung() {
    var t = Track()
    XCTAssertEqual(t.turn(-90, 0), 270); XCTAssertNil(t.turn(0, 199)); XCTAssertNotNil(t.turn(359.6, 200)); XCTAssertNil(t.turn(0.3, 500), "kaum gedreht")
    XCTAssertEqual(t.turn(361, 500), 1); XCTAssertNil(t.turn(.nan, 900))
  }
}
