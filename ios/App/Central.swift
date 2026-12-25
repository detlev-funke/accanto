import CoreBluetooth

/// GATT als Anwählender: verbinden → Dienst suchen → Benachrichtigungen an → Pakete. Jeder Schritt mit Frist; die Paketgröße handelt iOS selbst aus.
@MainActor final class Central: NSObject, @preconcurrency Transport {
  private static let connectTime = 7_000, stepTime = 4_000

  let peripheral: CBPeripheral
  weak var link: Link? // sobald GATT steht
  var free = true, since: Int64 = 0
  let fast = false
  private unowned let radio: Radio
  private let dial: Radio.Dial
  private var channel: CBCharacteristic?, packet: Bytes?
  private var ready = false, over = false, searched = false, step = 0, retries = 0
  private var opened: ((CBL2CAPChannel?) -> Void)?

  init(_ radio: Radio, _ peripheral: CBPeripheral, _ dial: Radio.Dial) { self.radio = radio; self.peripheral = peripheral; self.dial = dial }

  var max: Int { min(peripheral.maximumWriteValueLength(for: .withoutResponse), 512) }

  func open() { peripheral.delegate = self; expect(Self.connectTime); radio.central?.connect(peripheral, options: nil) } // iOS selbst kennt hier keine Frist

  private func expect(_ ms: Int) {
    step += 1
    let mine = step
    if ms > 0 { later(ms) { if mine == self.step { self.lost(-2) } } }
  }

  func lost(_ status: Int) {
    if over { return }
    close()
    if let link { link.detach(self) } else { dial.lost(status) }
  }
  func close() {
    if over { return }
    over = true; expect(0)
    if peripheral.delegate === self { peripheral.delegate = nil }
    radio.central?.cancelPeripheralConnection(peripheral)
  }

  func connected() { if !over { expect(Self.stepTime); peripheral.discoverServices([Radio.service]) } }

  func pipe(_ psm: UInt16, _ then: @escaping (CBL2CAPChannel?) -> Void) { opened = then; peripheral.openL2CAPChannel(CBL2CAPPSM(psm)) }

  // MARK: Senden

  func send(_ p: Bytes) { packet = p; retries = 0; write() }
  private func write() {
    guard !over, let p = packet, let channel else { return }
    // Die Begrüßung mit Antwort: Ein Gerät, das uns nicht (mehr) will, lehnt sie sofort ab
    if p[0] == Link.HELLO { return peripheral.writeValue(Data(p), for: channel, type: .withResponse) }
    if peripheral.canSendWriteWithoutResponse {
      packet = nil
      peripheral.writeValue(Data(p), for: channel, type: .withoutResponse)
      link?.sent(self)
      return
    }
    // Verstopft: iOS meldet sich, wenn es weitergeht. Sicherheitshalber selbst nachsehen
    retries += 1
    let mine = retries
    later(100) { if mine == self.retries { self.write() } }
  }
}

extension Central: @preconcurrency CBPeripheralDelegate {
  func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
    if over || channel != nil { return }
    guard let s = p.services?.first(where: { $0.uuid == Radio.service }) else {
      if searched { return lost(-6) }
      searched = true
      return later(300) { if !self.over { p.discoverServices([Radio.service]) } }
    }
    p.discoverCharacteristics([Radio.channel], for: s)
  }
  func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    if over || channel != nil { return }
    guard let c = service.characteristics?.first(where: { $0.uuid == Radio.channel }) else { return lost(-6) }
    channel = c; expect(Self.stepTime)
    p.setNotifyValue(true, for: c)
  }
  func peripheral(_ p: CBPeripheral, didUpdateNotificationStateFor c: CBCharacteristic, error: Error?) {
    if over { return }
    if error != nil || !c.isNotifying { return lost(-7) }
    if ready { return }
    expect(0); ready = true
    dial.connected()
  }
  func peripheral(_ p: CBPeripheral, didWriteValueFor c: CBCharacteristic, error: Error?) {
    if over || packet == nil { return }
    if let error { return lost((error as NSError).code) }
    packet = nil
    link?.sent(self)
  }
  func peripheralIsReady(toSendWriteWithoutResponse p: CBPeripheral) { if packet?.first != Link.HELLO { write() } }
  func peripheral(_ p: CBPeripheral, didUpdateValueFor c: CBCharacteristic, error: Error?) { if !over, error == nil, let v = c.value { link?.receive(self, Bytes(v)) } }
  func peripheral(_ p: CBPeripheral, didModifyServices gone: [CBService]) { if gone.contains(where: { $0.uuid == Radio.service }) { lost(-8) } }
  func peripheral(_ p: CBPeripheral, didOpen channel: CBL2CAPChannel?, error: Error?) { let then = opened; opened = nil; then?(over ? nil : channel) }
}
