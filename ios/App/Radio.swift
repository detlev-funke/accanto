import CoreBluetooth
import Network
import UIKit

struct Fail: Error {
  let code: String, message: String
  init(_ code: String, _ message: String) { self.code = code; self.message = message }
}
typealias Answer<T> = (Result<T, Fail>) -> Void

/// Führt etwas nach ms auf dem Haupt-Thread aus.
@MainActor func later(_ ms: Int, _ work: @escaping @MainActor () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(ms)) { MainActor.assumeIsolated { work() } } }

/// Bluetooth-Funk: werben, suchen, anwählen, annehmen. Alles auf dem Haupt-Thread. `converge` stellt immer wieder den gewünschten Zustand her,
/// egal was dazwischenkam. Gegenstück: android/java/org/accanto/app/Radio.java
@MainActor final class Radio: NSObject {
  static let service = CBUUID(string: Beacon.service), channel = CBUUID(string: "b503b529-0113-4355-9fa6-e4dfa9f5a186")
  private static let maxLinks = 6, maxIn = 4, dialTime = 14_500, convergeEvery = 10_000, grace = 20_000
  static let farewell = 400 // so lange bleibt der Weg nach dem Auflegen offen, damit der Abschied ankommt

  @MainActor protocol Events: AnyObject {
    func radio(_ state: String)
    func seen(_ id: String, _ rssi: Int?)
    func link(_ link: Int, _ id: String?, _ out: Bool)
    func data(_ link: Int, _ data: Bytes)
    func closed(_ link: Int, silent: Bool)
    /// Die Seite nimmt nichts mehr entgegen (im Hintergrund hält iOS sie an).
    var stalled: Bool { get }
  }

  private weak var events: Events?
  private(set) var central: CBCentralManager?
  private var asking: CBCentralManager? // bittet darum, Bluetooth einzuschalten
  private var host: Host?
  private var known: [() -> Void] = [] // warten auf den ersten Zustand von Bluetooth
  private var seen = Seen<CBPeripheral>()
  private let clock = WakeClock(Radio.now)

  private var id: String? // gesetzt = Funk gewünscht
  private var told: String?
  private var visible = false, scanning = false, turn = 0
  private var quietUntil: Int64 = 0
  private var hold = UIBackgroundTaskIdentifier.invalid
  /// Verbindungen auch im Hintergrund behalten
  var keep = false
  private(set) var conns: [Conn] = []
  private var dials: [Dial] = [] // vorderste wählt gerade
  private var nextLink = 1, ticking = false

  private let net = NWPathMonitor()

  init(events: Events) {
    self.events = events
    super.init()
    net.pathUpdateHandler = { [weak self] _ in Task { @MainActor in self?.shaken() } }
    net.start(queue: .main)
  }
  /// Netzwechsel lassen auf manchen Handys die Senderichtung bestehender Verbindungen verstummen. Deshalb mehrmals nachfragen, bis sich der Funk beruhigt hat.
  private func shaken() {
    if conns.isEmpty { return }
    for ms in [200, 2_000, 4_500] { later(ms) { for c in self.conns { c.link.probe() } } }
  }

  nonisolated static func now() -> Int64 { Int64(DispatchTime.now().uptimeNanoseconds / 1_000_000) } // steht still, wenn das Gerät schläft
  /// Zählt außerdem nicht, solange iOS die App anhält.
  var awake: Int64 { clock.now() }

  // MARK: Zustand

  private var isReady: Bool { central?.state == .poweredOn && host?.manager.state == .poweredOn }
  var state: String {
    if CBCentralManager.authorization != .allowedAlways { return "denied" }
    if central?.state == .unsupported { return "unsupported" }
    return !isReady ? "off" : id == nil ? "ready" : "running"
  }
  private func report() { let s = state; if s != told { told = s; events?.radio(s) } }

  /// Legt die Bluetooth-Objekte an; beim ersten Mal fragt iOS dabei nach dem Recht.
  private func open() {
    if central != nil { return }
    central = CBCentralManager(delegate: self, queue: nil, options: [CBCentralManagerOptionShowPowerAlertKey: false])
    host = Host(self)
  }
  private func whenKnown(_ work: @escaping () -> Void, within ms: Int?) {
    known.append(work); check()
    if let ms { later(ms) { self.flush() } }
  }
  private func check() {
    if CBCentralManager.authorization == .notDetermined { return } // die Rückfrage steht noch auf dem Bildschirm
    let states = [central?.state, host?.manager.state]
    if !states.contains(where: { $0 == nil || $0 == .unknown || $0 == .resetting }) { flush() }
  }
  private func flush() { let k = known; known = []; k.forEach { $0() } }

  /// Bluetooth hat sich gemeldet: an, aus, erlaubt, verboten.
  func changed() {
    check()
    if !isReady { host?.lost(); down("Bluetooth ist aus.") }
    converge()
  }

  /// Zustand, sobald er feststeht; fragt nie nach dem Recht.
  func settled(_ then: @escaping (String) -> Void) {
    if CBCentralManager.authorization != .allowedAlways { return then(state) }
    open()
    whenKnown({ then(self.state) }, within: 1_500)
  }

  func permit(_ then: @escaping (_ state: String, _ blocked: Bool) -> Void) {
    switch CBCentralManager.authorization {
    case .notDetermined: open(); whenKnown({ then(self.state, false) }, within: nil) // die Antwort auf die Rückfrage ist der erste Zustand
    case .allowedAlways:
      open()
      whenKnown({
        if self.central?.state == .poweredOff { self.asking = CBCentralManager(delegate: nil, queue: nil, options: [CBCentralManagerOptionShowPowerAlertKey: true]) }
        then(self.state, false)
      }, within: 1_500)
    default: then(state, true)
    }
  }

  // MARK: Aufrufe von außen

  func start(_ newId: String) -> String { id = newId; if CBCentralManager.authorization == .allowedAlways { open() }; defer { converge() }; return state }
  func rotate(_ newId: String) throws -> String { if id == nil { throw Fail("stopped", "Der Funk läuft nicht.") }; return start(newId) }
  func stop() { id = nil; down("Der Funk wurde beendet."); report() }

  func visible(_ on: Bool) {
    visible = on
    if on {
      release()
      later(1_000) { if self.visible { self.host?.quiet(); self.converge() } } // iOS hält uns noch kurz für unsichtbar und würbe sonst ohne Kennung
      return
    }
    quiet()
    if conns.isEmpty && dials.isEmpty { return }
    if hold == .invalid { hold = UIApplication.shared.beginBackgroundTask(withName: "funk") { [weak self] in self?.release() } }
    turn += 1
    let mine = turn
    later(Self.grace) {
      if self.visible || mine != self.turn { return }
      if !self.keep { self.down("Die App ist im Hintergrund.") }
      later(Self.farewell + 100) { if !self.visible, mine == self.turn { self.release() } }
    }
  }
  private func release() { if hold != .invalid { UIApplication.shared.endBackgroundTask(hold); hold = .invalid } }
  /// Unsichtbar weder werben noch suchen: iOS strahlte dann nur noch den Dienst ohne Kennung aus, und eine Suche ohne Dienstliste liefert nichts.
  private func quiet() { host?.quiet(); if scanning { central?.stopScan(); scanning = false } }

  func connect(_ target: String, _ r: @escaping Answer<Int>) {
    if id == nil || !isReady { return r(.failure(Fail("stopped", "Der Funk läuft nicht."))) }
    if let c = conns.first(where: { $0.id == target && $0.announced }) { return r(.success(c.number)) }
    if let d = dials.first(where: { $0.id == target }) { d.results.append(r); return }
    guard let p = seen.device(target, Radio.now()) else { return r(.failure(Fail("unseen", "Das Gerät ist gerade nicht in der Nähe."))) }
    if conns.count + dials.count >= Self.maxLinks { return r(.failure(Fail("full", "Es sind schon zu viele Verbindungen offen."))) }
    // iOS führt je Gerät nur eine Verbindung; unter neuer Kennung ist es vielleicht noch das alte
    if conns.contains(where: { $0.central?.peripheral === p }) { return r(.failure(Fail("failed", "Das Gerät ist schon verbunden."))) }
    let d = Dial(self, target)
    d.results.append(r); dials.append(d)
    if dials.count == 1 { d.attempt() }
  }
  func send(_ link: Int, _ data: Bytes, _ r: @escaping Answer<Void>) {
    guard let c = find(link) else { return r(.failure(Fail("closed", "Die Verbindung ist zu."))) }
    c.link.send(data) { e in r(e.map { .failure(Fail(c.link.isClosed ? "closed" : "refused", $0)) } ?? .success(())) }
  }
  func close(_ link: Int) { find(link)?.link.close("Die Verbindung wurde beendet.", polite: true) }

  private func find(_ number: Int) -> Conn? { conns.first { $0.announced && $0.number == number } }

  // MARK: Soll-Zustand herstellen

  private var round = 0
  func converge() {
    round += 1
    report()
    guard let id else { return }
    let mine = round
    later(Self.convergeEvery) { if mine == self.round { self.converge() } }
    guard isReady else { return down("Der Funk ist aus.") }
    if Radio.now() < quietUntil { return later(Int(quietUntil - Radio.now())) { if mine == self.round { self.converge() } } }
    guard visible else { return }
    host?.run(id)
    if !scanning {
      scanning = true
      // Ohne Dienstliste, denn iPhones werben die Kennung als UUID und Android sie als Service-Daten; mehrfach, weil Sichtungen altern
      central?.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: true])
    }
  }

  private func down(_ reason: String) {
    quiet()
    for d in dials { d.fail("stopped", reason) }
    let polite = isReady && !conns.isEmpty
    for c in conns { c.link.close(reason, polite: isReady) }
    seen.clear()
    guard let host, host.running else { return }
    if !polite { return host.stop() }
    if Radio.now() < quietUntil { return }
    quietUntil = Radio.now() + Int64(Self.farewell) + 150
    later(Self.farewell + 100) { host.stop() }
  }

  // MARK: Anwählen

  /// Ein Anwahlversuch mit Wiederholungen, immer nur einer zur Zeit.
  @MainActor final class Dial {
    let id: String
    var results: [Answer<Int>] = []
    private unowned let radio: Radio
    private var until: Int64 = 0 // die Frist läuft erst, wenn die Anwahl an der Reihe ist
    private var central: Central?, conn: Conn?, tries = 0, over = false
    init(_ radio: Radio, _ id: String) { self.radio = radio; self.id = id }

    func attempt() {
      if over { return }
      if until == 0 { until = Radio.now() + Int64(Radio.dialTime); later(Radio.dialTime) { self.fail("timeout", "Das Gerät antwortet nicht.") } }
      guard let p = radio.seen.device(id, Radio.now()) else { return fail("unseen", "Das Gerät ist nicht mehr in der Nähe.") } // vielleicht inzwischen unter neuer Adresse gesehen
      tries += 1
      central = Central(radio, p, self)
      central?.open()
    }
    /// GATT steht: begrüßen.
    func connected() {
      guard !over, let central else { return }
      let c = Conn(radio, out: true, id, central)
      conn = c; c.dial = self; c.central = central; central.link = c.link
      radio.add(c)
      c.link.start()
    }
    func up() { over = true; radio.dials.removeAll { $0 === self }; let n = conn!.number; central = nil; conn = nil; results.forEach { $0(.success(n)) }; next() }
    func lost(_ status: Int) {
      if over { return }
      central = nil; conn = nil
      if tries < 4, until - Radio.now() > 2_500 { later(Int.random(in: 300..<1_200)) { self.attempt() } } // Zufall, falls beide einander anwählen
      else { fail("failed", "Das Gerät ist nicht erreichbar (\(status)).") }
    }
    func fail(_ code: String, _ message: String) {
      if over { return }
      over = true
      let first = radio.dials.first === self
      radio.dials.removeAll { $0 === self }
      if let conn { conn.link.close(message, polite: true) } else { central?.close() }
      central = nil; conn = nil
      results.forEach { $0(.failure(Fail(code, message))) }
      if first { next() }
    }
    private func next() { if let d = radio.dials.first { later(100) { d.attempt() } } }
  }

  // MARK: Verbindungen

  fileprivate func add(_ c: Conn) {
    conns.append(c)
    if !ticking { ticking = true; later(500) { self.tick() } }
  }
  private func tick() {
    for c in conns { c.link.tick() }
    if !visible, !conns.isEmpty, events?.stalled == true { down("Die App ruht.") } // niemand liest mehr mit: lieber ehrlich auflegen
    ticking = !conns.isEmpty
    if ticking { later(conns.contains { $0.link.waiting } ? 500 : 1000) { self.tick() } }
  }

  /// Neue Begrüßung auf einem unbenutzten eingehenden Weg.
  func accept(_ peer: Host.Peer) -> Conn? {
    if id == nil || conns.filter({ !$0.link.out }).count >= Self.maxIn || conns.count >= Self.maxLinks { return nil }
    let c = Conn(self, out: false, nil, peer)
    c.peer = peer; peer.link = c.link
    add(c)
    return c
  }
  /// Schneller Weg wurde angenommen: Der Ausweis sagt, zu welcher Verbindung er gehört.
  func joined(_ pipe: Pipe, _ first: Bytes) {
    if let c = conns.first(where: { !$0.link.out && !$0.link.isFast && $0.link.joined(by: first) }) { c.adopt(pipe) } else { pipe.close() }
  }
  func gone(_ pipe: Pipe) { for c in conns where c.pipe === pipe { c.pipe = nil } }

  @MainActor final class Conn: @preconcurrency Link.Owner {
    let number: Int, id: String?
    private(set) var link: Link!
    var announced = false
    weak var dial: Dial?
    var central: Central?, peer: Host.Peer?
    fileprivate(set) var pipe: Pipe?
    private var pipeTries = 0
    private unowned let radio: Radio

    init(_ radio: Radio, out: Bool, _ id: String?, _ base: Transport) {
      self.radio = radio; self.id = id
      number = radio.nextLink; radio.nextLink += 1
      if radio.conns.isEmpty { radio.clock.resume() }
      let clock = radio.clock
      link = Link(out: out, nonce: (0..<8).map { _ in UInt8.random(in: 0...255) }, psm: radio.host?.psm ?? 0, base: base, owner: self) { clock.now() }
    }

    func adopt(_ p: Pipe) { pipe = p; p.link = link; link.attachFast(p) }

    func up() { announced = true; radio.events?.link(number, id, link.out); dial?.up() }
    func frame(_ data: Bytes) { radio.events?.data(number, data) }
    func load(_ heavy: Bool) {
      guard heavy, let central, pipe == nil, pipeTries < 2, link.peerPsm != 0 else { return }
      pipeTries += 1
      central.pipe(link.peerPsm) { [weak self] channel in
        guard let self, let channel, !self.link.isClosed, self.pipe == nil else { return }
        self.adopt(Pipe(self.radio, channel, join: self.link.join()))
      }
    }
    func closed(_ reason: String) {
      radio.conns.removeAll { $0 === self }
      peer?.conn = nil
      later(Radio.farewell) { self.pipe?.close(); self.central?.close() }
      if announced { radio.events?.closed(number, silent: link.silent) } else { dial?.lost(-1) }
    }
  }
}

extension Radio: @preconcurrency CBCentralManagerDelegate {
  func centralManagerDidUpdateState(_ central: CBCentralManager) { scanning = false; changed() }

  func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi: NSNumber) {
    guard scanning, let who = Radio.read(advertisementData), who != id, seen.hit(who, peripheral, Radio.now()) else { return }
    events?.seen(who, rssi.intValue == 127 ? nil : rssi.intValue) // 127 = unbekannt
  }
  /// Kennung aus den Service-Daten (Android) oder aus der Dienst-UUID (iPhone, Scan-Antwort von Android).
  private static func read(_ ad: [String: Any]) -> String? {
    if let d = (ad[CBAdvertisementDataServiceDataKey] as? [CBUUID: Data])?[service], d.count == 6 { return d.map { String(format: "%02x", $0) }.joined() }
    return (ad[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID])?.lazy.compactMap { Beacon.id($0.uuidString) }.first
  }

  private func active(_ p: CBPeripheral) -> Central? { p.delegate as? Central }
  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    if let c = active(peripheral) { c.connected() } else { central.cancelPeripheralConnection(peripheral) }
  }
  func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) { active(peripheral)?.lost(-3) }
  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) { active(peripheral)?.lost((error as NSError?)?.code ?? 0) }
}
