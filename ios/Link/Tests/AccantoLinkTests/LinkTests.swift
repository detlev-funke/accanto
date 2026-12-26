import XCTest
@testable import AccantoLink

/// Dieselben Fälle wie android/test/org/accanto/link/LinkTest.java.
final class LinkTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  func testZerlegung() { for mtu in [20, 23, 100, 182, 244, 512] { Pair(mtu, mtu, mtu).open().exchange(60_000, 1, 2, mtu - 9, mtu - 8, mtu - 5, 5000, 1, 20_000) } }
  func testUngleichePaketgroessen() { Pair(20, 512, 3).open().exchange(60_000, 700, 3, 9000) }
  func testGroessterRahmen() { Pair(512, 512, 4).open().exchange(60_000, Link.maxFrame) }

  func testVerlustDopplungVertauschung() {
    for seed in 1...30 {
      if seed <= 3 || seed % 10 == 0 { Pair(180, 509, seed).faults(0.05, 0.05, 0.1).open().exchange(600_000, 10, 5000, 1, 30_000, 7) }
      else { Pair(60, 244, seed).faults(0.08, 0.1, 0.2).open().exchange(900_000, 10, 5000, 1, 7) }
    }
  }

  func testGekuerztePakete() { let p = Pair(512, 512, 5).open(); p.ab.cut = 100; p.ba.cut = 100; p.exchange(200_000, 3000) }

  func testStromstellenUeber32Bit() {
    let p = Pair(244, 244, 6).open(), at = Int64(1) << 32 - 700
    for l in [p.a.link!, p.b.link!] { l.una = at; l.next = at; l.sent = at; l.end = at; l.got = at }
    p.exchange(30_000, 300, 300, 300, 5000)
    XCTAssertGreaterThan(p.a.link.got, 1 << 32)
  }

  func testUebergroesseLeeresUeberfuellung() {
    let p = Pair(244, 244, 7).open(), big = Outcome(), empty = Outcome()
    p.a.link.send(Bytes(repeating: 0, count: Link.maxFrame + 1), big.done); p.a.link.send([], empty.done)
    XCTAssertTrue(big.error != nil && empty.error != nil, "angenommen")
    var refused = 0
    for _ in 0..<40 { let o = Outcome(); p.a.link.send(Bytes(repeating: 0, count: Link.maxFrame), o.done); if o.error != nil { refused += 1 } }
    XCTAssertGreaterThanOrEqual(refused, 24, "Warteschlange unbegrenzt")
    p.w.run(1_200_000)
    XCTAssertTrue(p.a.link.idle && p.a.closes == 0, "steckt fest")
    p.exchange(30_000, 100)
  }

  func testBehaupteteUebergroesse() {
    let p = Pair(244, 244, 8).open()
    p.b.link.receive(p.ba, [Link.DATA, 0, 0, 0, 0, 0x7f, 255, 255, 255])
    XCTAssertEqual(p.b.closes, 1, "noch offen")
    p.w.run(1000)
    XCTAssertTrue(p.a.closes == 1 && p.a.reason!.contains("aufgelegt"), "Gegenseite weiß nichts")
    let q = Pair(244, 244, 8).open()
    q.b.link.receive(q.ba, [Link.DATA, 0, 0, 0, 0, 255, 255, 255, 255]) // in Java eine negative Länge
    XCTAssertEqual(q.b.closes, 1, "noch offen")
  }

  func testUnsinn() {
    var r = Dice(9)
    for i in 0..<3000 {
      let p = Pair(100, 100, i)
      if i % 2 == 0 { _ = p.open() }
      p.a.link.send(Bytes(repeating: 0, count: 500)) { _ in }
      for _ in 0..<20 {
        var x = (0..<Int.random(in: 0..<30, using: &r)).map { _ in UInt8.random(in: 0...255, using: &r) }
        if !x.isEmpty { x[0] = UInt8.random(in: 0..<12, using: &r) }
        if x.count > 4, Bool.random(using: &r) { x[1] = 0; x[2] = 0; x[3] = 0 }
        if x.count > 1, r.chance(0.2) { x[1] = 0x80 }
        p.a.link.receive(p.ab, x); p.b.link.receive(p.ba, x)
      }
      p.w.run(100)
      XCTAssertTrue(p.a.closes <= 1 && p.b.closes <= 1, "mehrfach zu")
    }
    let p = Pair(100, 100, 1).open()
    p.b.link.receive(p.ba, [Link.DATA, 0x80, 0, 0, 0, 1, 2, 3]) // genau 2^31 daneben
  }

  func testRahmenflut() {
    let p = Pair(512, 512, 10).open()
    var flood = [Link.DATA] + Bytes(repeating: 0, count: 504)
    for i in stride(from: 5, to: flood.count, by: 5) { flood[i + 3] = 1 }
    var n = 0
    while n < 20, p.b.closes == 0 { flood[3] = UInt8((n * 500) >> 8); flood[4] = UInt8((n * 500) & 255); p.b.link.receive(p.ba, flood); n += 1 }
    XCTAssertTrue(p.b.closes == 1 && p.b.got.count == Link.framesPerSecond, "offen nach \(p.b.got.count)")
  }

  func testAbbruchMittenImRahmen() {
    let p = Pair(244, 244, 11).open(), o = Outcome(), o2 = Outcome()
    p.a.link.send(bytes(100_000, 1), o.done); p.a.link.send(bytes(10, 1), o2.done)
    p.w.run(300)
    p.a.link.detach(p.ab); p.b.link.detach(p.ba); p.a.link.detach(p.ab); p.a.link.close("nochmal", polite: true)
    XCTAssertTrue(p.a.closes == 1 && p.b.closes == 1 && p.b.got.isEmpty, "Ende")
    XCTAssertTrue(o.calls == 1 && o.error != nil && o2.calls == 1 && o2.error != nil, "wartende Aufrufe")
    let late = Outcome()
    p.a.link.send([0], late.done)
    XCTAssertNotNil(late.error, "Senden nach dem Ende")
    p.w.run(60_000)
    XCTAssertEqual([p.a.closes, p.b.closes], [1, 1], "doppelt gemeldet")
  }

  func testToteGegenstelle() {
    let p = Pair(244, 244, 12).open()
    p.w.run(600_000)
    XCTAssertEqual(p.a.closes + p.b.closes, 0, "in Ruhe beendet: \(p.a.reason ?? "")")
    p.ab.loss = 1; p.ba.loss = 1
    p.w.run(30_000)
    XCTAssertEqual([p.a.closes, p.b.closes], [1, 1], "nicht bemerkt")
  }

  func testHaengenderFunkauftrag() {
    let p = Pair(244, 244, 13).open(), o = Outcome()
    p.ab.stuck = true
    p.a.link.send(Bytes(repeating: 0, count: 10), o.done)
    p.w.run(4_500)
    XCTAssertTrue(p.a.closes == 1 && o.error != nil, "hängt")
  }

  func testSehrLangsamerFunk() {
    let p = Pair(244, 244, 14).open()
    p.ab.perPacket = 120 // rund 2 kB/s
    p.exchange(90_000, 60_000)
    XCTAssertLessThan(Double(p.ab.packets), 60_000 / 239 * 1.3, "zu viele Wiederholungen")
  }

  func testWechselDesWeges() {
    let p = Pair(100, 100, 15).open(), o = Outcome(), big = bytes(200_000, 1)
    p.b.link.send(big, o.done) // die Annehmende hat viel: bittet die Anwählende um den schnellen Weg
    p.w.run(500)
    XCTAssertEqual(p.a.loads, 1, "kein Wunsch angekommen")
    let (x, y) = p.fast(50)
    p.w.run(150)
    XCTAssertTrue(o.calls == 0 && y.packets > 5, "schneller Weg ungenutzt")
    x.stuck = true; y.stuck = true
    p.a.link.detach(x); p.b.link.detach(y)
    p.w.run(60_000)
    XCTAssertTrue(o.ok && p.a.got.first == big, "nicht angekommen")
    p.exchange(60_000, 3000, 10)
  }

  func testSchnellerWegStirbtLautlos() {
    let p = Pair(244, 244, 16).open(), (x, _) = p.fast(60), o = Outcome()
    x.stuck = true
    p.a.link.send(bytes(5000, 1), o.done)
    p.w.run(20_000)
    XCTAssertTrue(o.ok && p.a.closes == 0, "nicht zurückgefallen")
  }

  /// So auf echten Handys gesehen (WLAN aus): Der schnelle Weg endet nur auf einer Seite, die andere schreibt weiter hinein.
  func testSchnellerWegEndetEinseitig() {
    for way in 0..<2 {
      let p = Pair(244, 244, 30 + way).open(), (x, y) = p.fast(70 + way)
      p.exchange(3000, 500)
      let here = way == 0 ? p.a : p.b, there = way == 0 ? p.b : p.a, had = here.got.count, o = Outcome(), big = Outcome()
      x.loss = 1; y.loss = 1
      here.link.detach(way == 0 ? x : y); p.w.run(300)
      there.link.send(bytes(200, 1), o.done); p.w.run(200)
      XCTAssertTrue(o.ok && here.got.count == had + 1, "stockt")
      there.link.send(bytes(20_000, 1), big.done); p.w.run(1500)
      XCTAssertTrue(big.ok && !there.link.isFast, "Großes stockt")
      p.exchange(3000, 300, 4000)
    }
  }

  func testSchnellerWegVerschlucktAlles() {
    for way in 0..<3 {
      let p = Pair(244, 244, 40 + way).open(), (x, y) = p.fast(80 + way)
      p.exchange(3000, 500)
      if way != 1 { x.loss = 1 }
      if way != 0 { y.loss = 1 }
      p.exchange(200, 300); p.exchange(4900, 20_000)
    }
  }

  func testGrundwegVerschlucktEineRichtung() {
    let p = Pair(244, 244, 46).open(), o = Outcome()
    p.ba.loss = 1; p.b.link.send(bytes(200, 1), o.done); p.w.run(4500)
    XCTAssertTrue(p.b.closes == 1 && o.calls == 1 && o.error != nil, "hängt noch")
  }

  func testProbe() {
    let p = Pair(244, 244, 47).open()
    p.a.link.probe(); p.b.link.probe(); p.w.run(30_000)
    XCTAssertTrue(p.a.closes + p.b.closes == 0 && !p.a.link.waiting, "Gesundes beendet")
    p.a.link.send(bytes(100_000, 1)) { _ in }; p.a.link.probe(); p.w.run(20_000)
    XCTAssertEqual(p.a.closes, 0, "unter Last beendet")
    p.ba.loss = 1; p.b.link.probe(); p.w.run(2_000)
    XCTAssertEqual(p.b.closes, 1, "nicht bemerkt")
  }

  func testAusweis() {
    let w = World(), p = Pair(244, 244, 17, w).open(), q = Pair(244, 244, 18, w).open()
    XCTAssertTrue(!q.b.link.joined(by: p.a.link.join()) && p.b.link.joined(by: p.a.link.join()) && !p.b.link.joined(by: [Link.JOIN]), "verwechselt")
  }

  func testZweiGegenstellen() {
    let w = World(), p = Pair(244, 244, 19, w).faults(0.03, 0.03, 0).open(), q = Pair(100, 512, 20, w).open(), o = Outcome()
    q.a.link.send(bytes(80_000, 5), o.done)
    p.exchange(200_000, 20_000, 3, 4000)
    XCTAssertTrue(o.ok && q.b.got == [bytes(80_000, 5)], "zweite gestört")
    q.a.link.close("fertig", polite: true)
    w.run(1000)
    XCTAssertTrue(q.b.closes == 1 && p.a.closes == 0, "Auflegen")
    p.exchange(60_000, 50)
  }

  func testGegenseitigesAnwaehlen() {
    let w = World(), p = Pair(244, 244, 21, w), q = Pair(244, 244, 22, w)
    p.a.link.start(); q.a.link.start()
    w.run(1000)
    p.exchange(20_000, 500); q.exchange(20_000, 500)
  }

  func testVerloreneUndNeueBegruessung() {
    let p = Pair(244, 244, 23)
    p.ab.loss = 1; p.a.link.start(); p.w.run(1500); p.ab.loss = 0; p.w.run(3000)
    XCTAssertEqual([p.a.ups, p.b.ups], [1, 1], "nicht wiederholt")
    let again = [Link.HELLO, 1] + Bytes(repeating: 0, count: 10)
    XCTAssertFalse(p.b.link.greeted(by: again), "Neubeginn unerkannt")
    p.b.link.receive(p.ba, again)
    XCTAssertEqual(p.b.closes, 1, "alte Verbindung lebt")
  }
}
