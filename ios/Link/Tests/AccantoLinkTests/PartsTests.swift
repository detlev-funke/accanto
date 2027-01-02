import XCTest
@testable import AccantoLink

final class PartsTests: XCTestCase {
  func testDrosselung() {
    var b = Budget(4, span: 30_000)
    for i in 0..<4 { XCTAssertTrue(b.take(1000 + Int64(i)), "too strict") }
    XCTAssertTrue(!b.take(2000) && b.delay(2000) == 29_000)
    XCTAssertTrue(b.take(31_000) && !b.take(31_000) && b.take(31_001), "window does not move")
    var ok: [Int64] = [], r = Dice(1), t: Int64 = 100_000
    while ok.count < 2000 {
      t += Int64.random(in: 0..<5000, using: &r)
      if b.take(t) { if ok.count >= 4 { XCTAssertGreaterThanOrEqual(t - ok[ok.count - 4], 30_000) }; ok.append(t) }
    }
  }

  func testStuecke() {
    let s = Pieces.rate
    var p = Pieces(), loud = [Int16](repeating: 9000, count: 130 * s)
    for t in [50, 98] { for i in t * s ..< t * s + s { loud[i] = 3 } } // two pauses in speech
    var got: [[Int16]] = []
    for i in stride(from: 0, to: loud.count, by: 2 * s) { p.add(Array(loud[i ..< min(i + 2 * s, loud.count)])); while let x = p.next(last: false) { got.append(x) } }
    while let x = p.next(last: true) { got.append(x) }
    XCTAssertEqual(got.flatMap { $0 }, loud, "something got lost")
    XCTAssertTrue(got.allSatisfy { $0.count <= Pieces.most } && got.count == 3)
    XCTAssertTrue((50 * s ... 51 * s).contains(got[0].count) && (98 * s ... 99 * s).contains(got[0].count + got[1].count), "not in the pause")
    var none = Pieces(); XCTAssertNil(none.next(last: true))
    none.add([1, 2]); XCTAssertNil(none.next(last: false)); XCTAssertEqual(none.next(last: true), [1, 2]); XCTAssertNil(none.next(last: true))
  }

  func testZwischenergebnisse() {
    func all(_ steps: [(String, Bool)]) -> String { var h = Heard(); for (t, end) in steps { h.hear(t, end: end) }; return h.text }
    XCTAssertEqual(all([("Hallo", false), ("Hallo ich", false), ("Hallo, ich komme", true)]), "Hallo, ich komme")
    XCTAssertEqual(all([("Hallo ich komme später", false), ("bis", false), ("bis dann", true), ("", true)]), "Hallo ich komme später bis dann", "restart after the pause")
    XCTAssertEqual(all([("Ja", true), ("Gut", false), ("Gut so", true)]), "Ja Gut so")
    XCTAssertEqual(all([("Ich komme gleich", true), ("Ich", false), ("Ich bringe Brot", true)]), "Ich komme gleich Ich bringe Brot")
    XCTAssertEqual(all([("Ich komme heute erst", false), ("später", false), ("Ich komme heute erst später", true)]), "Ich komme heute erst später", "everything after all in the end")
    XCTAssertEqual(all([("Und ihr geht", false), ("Unterwegs geht", false), ("Unterwegs geht es", true)]), "Unterwegs geht es", "mere correction")
    var h = Heard(); h.hear("Eins zwei drei"); h.settle(); h.hear("Eins zwei drei vier"); XCTAssertEqual(h.text, "Eins zwei drei Eins zwei drei vier")
    h.again(); XCTAssertEqual(h.text, "Eins zwei drei")
  }

  func testWege() {
    XCTAssertEqual(Ways(old: true).state, "ready"); XCTAssertNil(Ways(old: true).load); XCTAssertEqual(Ways(old: true).order, [], "as before iOS 26")
    XCTAssertNil(Ways().state, "not this language")
    let offered = Ways(fine: .missing, plain: .missing, old: true)
    XCTAssertTrue(offered.state == "ready" && offered.better && offered.load == .fine && offered.order.isEmpty, "the old one goes on working until the pack is there")
    let arriving = Ways(fine: .loading, plain: .ready, old: true)
    XCTAssertTrue(arriving.state == "ready" && !arriving.better && arriving.order == [.plain])
    let there = Ways(fine: .ready, plain: .ready, old: true)
    XCTAssertTrue(there.state == "ready" && !there.better && there.load == nil && there.order == [.fine, .plain], "if one fails, the next has its turn")
    XCTAssertEqual(Ways(fine: .missing).state, "missing"); XCTAssertEqual(Ways(fine: .loading, plain: .missing).state, "loading")
    let without = Ways(plain: .missing)
    XCTAssertTrue(without.state == "missing" && without.load == .plain && !without.better, "iPhone without the better one")
    XCTAssertFalse(Ways(plain: .missing, old: true).better, "the same model, nothing to gain")
  }

  func testSprachwahl() {
    let known = ["de-DE", "de-AT", "en-US", "en-GB", "zh-CN", "zh-TW", "es-ES"]
    XCTAssertEqual(Ways.match("de-AT", known, there: ["de-DE"]), "de-AT"); XCTAssertEqual(Ways.match("de-CH", known), "de-DE")
    XCTAssertEqual(Ways.match("en-AU", known, there: ["en-GB"]), "en-GB", "preferably one that is there"); XCTAssertEqual(Ways.match("es", known), "es-ES")
    XCTAssertNil(Ways.match("zh-HK", known), "written differently"); XCTAssertNil(Ways.match("e", known)); XCTAssertNil(Ways.match("pl-PL", known)); XCTAssertNil(Ways.match("de-DE", []))
  }

  func testWendungen() {
    var p = Phrases()
    p.hear("Hallo", from: 0, to: 1, final: false); p.hear("Hallo ich", from: 0, to: 2, final: false); XCTAssertEqual(p.text, "Hallo ich", "better every time")
    p.hear("komme", from: 2, to: 3, final: false); XCTAssertEqual(p.text, "Hallo ich komme")
    p.hear("Hallo, ich", from: 0, to: 2, final: true); XCTAssertEqual(p.text, "Hallo, ich komme", "the next phrase stays")
    p.hear(" komme gleich.", from: 2, to: 4, final: true); XCTAssertEqual(p.text, "Hallo, ich komme gleich.")
    p.hear(" Bis", from: 4, to: 5, final: false); p.hear("", from: 4, to: 5, final: true); XCTAssertEqual(p.text, "Hallo, ich komme gleich.", "taken back")
    p.hear("Ja", from: 6, to: 7, final: true); p.hear("?", from: 7, to: 7, final: true); XCTAssertEqual(p.text, "Hallo, ich komme gleich. Ja?")
    var late = Phrases(); late.hear("zwei", from: 1, to: 2, final: false); late.hear("eins", from: 0, to: 1, final: false); XCTAssertEqual(late.text, "eins zwei")
    late.hear("eins zwei drei", from: 0, to: 3, final: false); XCTAssertEqual(late.text, "eins zwei drei", "two become one")
    XCTAssertEqual(Phrases.join("你好", "世界"), "你好世界"); XCTAssertEqual(Phrases.join("", "a"), "a"); XCTAssertEqual(Phrases.join("a", ""), "a")
  }

  func testSichtungen() {
    typealias S = Seen<String>
    var s = S()
    XCTAssertTrue(s.hit("a", "g1", 0) && !s.hit("a", "g2", 1999) && s.hit("a", "g3", 2000) && s.device("a", 2000) == "g3", "throttling")
    XCTAssertTrue(s.device("a", 2000 + S.keep + 1) == nil && s.device("b", 0) == nil, "expiry")
    let told = (0..<10_000).filter { s.hit("x\($0)", "g", 5000) }.count
    XCTAssertTrue(told == S.reports && s.device("a", 5000) == nil && s.device("x9999", 5000) != nil, "flood: \(told)")
  }

  func testPaketeImByteStrom() throws {
    let a = bytes(300, 1), two = PacketStream.wrap(a) + PacketStream.wrap(a)
    for step in [1, 7, 303, 1000] { // chopped up arbitrarily
      var s = PacketStream(), got: [Bytes] = []
      for i in stride(from: 0, to: two.count, by: step) { got += try s.feed(two[i ..< min(i + step, two.count)]) }
      XCTAssertEqual(got, [a, a])
    }
    var s = PacketStream()
    XCTAssertEqual(try s.feed([0, 5, 1]), [], "incomplete")
    for bad: Bytes in [[0, 0], [255, 255, 0]] { var s = PacketStream(); XCTAssertThrowsError(try s.feed(bad)) }
  }

  func testKennung() {
    XCTAssertNil(Beacon.id(Beacon.service)); XCTAssertNil(Beacon.id("00000000-0000-0000-0000-000000000005")); XCTAssertNil(Beacon.id("180A"))
    XCTAssertEqual(Beacon.uuid("0a0b0c0d0e0f"), "0eeb99de-80d8-4787-9bca-0a0b0c0d0e0f")
    XCTAssertEqual(Beacon.id("0EEB99DE-80D8-4787-9BCA-0A0B0C0D0E0F"), "0a0b0c0d0e0f") // CoreBluetooth writes upper case
    XCTAssertFalse(Beacon.valid("0A0B0C0D0E0F") || Beacon.valid("0a") || Beacon.valid("0a0b0c0d0e0g"))
  }

  func testSchlafIstKeineFunkstille() {
    var real: Int64 = 1000
    let c = WakeClock { real }
    real = 2000; XCTAssertEqual(c.now(), 2000)
    real = 600_000; XCTAssertEqual(c.now(), 5000, "sleep counts for 3 s at most")
    real = 601_000; XCTAssertEqual(c.now(), 6000)
    real = 900_000; c.resume(); XCTAssertEqual(c.now(), 6000)
  }

  func testStandorte() {
    var t = Track()
    let m = 1 / 111_195.0 // one metre in degrees
    XCTAssertFalse(t.fix(.nan, 0, 5, 0) || t.fix(91, 0, 5, 0) || t.fix(1, 1, 0, 0), "nonsense accepted")
    XCTAssertTrue(t.fix(50, 8, 10, 0)); XCTAssertFalse(t.fix(50 + 20 * m, 8, 10, 1_999)); XCTAssertTrue(t.fix(50 + 20 * m, 8, 10, 2_000), "2 s")
    XCTAssertFalse(t.fix(50 + 21 * m, 8, 10, 5_000)); XCTAssertTrue(t.fix(50 + 21 * m, 8, 10, 12_000), "standing still")
    XCTAssertTrue(t.fix(50 + 21 * m, 8, 4, 14_000), "became more exact")
    XCTAssertFalse(t.fix(50 + 900 * m, 8, 800, 17_000)); XCTAssertTrue(t.fix(50 + 900 * m, 8, 800, 29_000), "radio cell")
    XCTAssertEqual(Track.distance(50, 179.9999, 50, -179.9999), 14.3, accuracy: 0.1, "date line")
  }

  func testBlickrichtung() {
    var t = Track()
    XCTAssertEqual(t.turn(-90, 0), 270); XCTAssertNil(t.turn(0, 199)); XCTAssertNotNil(t.turn(359.6, 200)); XCTAssertNil(t.turn(0.3, 500), "barely turned")
    XCTAssertEqual(t.turn(361, 500), 1); XCTAssertNil(t.turn(.nan, 900))
  }
}
