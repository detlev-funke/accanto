import CoreBluetooth

/// GATT as the dialled side: one service with one channel (write in, notify back), plus advertising and accepting L2CAP.
@MainActor final class Host: NSObject {
  private static let maxPeers = 16, maxUnknown = 4, joinWithin = 5_000

  private unowned let radio: Radio
  private(set) var manager: CBPeripheralManager!
  private var channel: CBMutableCharacteristic?
  private var peers: [UUID: Peer] = [:]
  private var up = false, advertised: String?, since: Int64 = 0
  private var unknown: [Pipe] = [] // accepted, but still without a pass
  private(set) var psm: UInt16 = 0

  init(_ radio: Radio) {
    self.radio = radio
    super.init()
    manager = CBPeripheralManager(delegate: self, queue: nil, options: [CBPeripheralManagerOptionShowPowerAlertKey: false])
  }

  var running: Bool { channel != nil }

  /// Offer the service and advertise with this ID.
  func run(_ id: String) {
    if channel == nil {
      let c = CBMutableCharacteristic(type: Radio.channel, properties: [.write, .writeWithoutResponse, .notify], value: nil, permissions: [.writeable]), s = CBMutableService(type: Radio.service, primary: true)
      s.characteristics = [c]
      channel = c
      manager.add(s)
      manager.publishL2CAPChannel(withEncryption: false)
    }
    if !up || advertised == id && (manager.isAdvertising || Radio.now() - since < 9_000) { return }
    quiet()
    advertised = id; since = Radio.now()
    // Only the UUID with the ID, 18 of 28 bytes, no name. The ID as a name would be unreliable: iOS shortens it in the scan response
    manager.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [CBUUID(string: Beacon.uuid(id))]])
  }
  func quiet() { if advertised != nil { manager.stopAdvertising() }; advertised = nil }
  func stop() {
    if manager.state == .poweredOn { quiet(); manager.removeAllServices(); if psm != 0 { manager.unpublishL2CAPChannel(psm) } }
    lost()
  }
  /// Bluetooth was off: iOS has forgotten everything.
  func lost() {
    channel = nil; up = false; psm = 0; advertised = nil
    for p in Array(peers.values) { p.end() }
    for p in unknown { p.close() }
  }

  /// A remote device; as a path separate from the connection, because a new greeting can come over the same radio contact.
  @MainActor final class Peer: @preconcurrency Transport {
    var free = true, since: Int64 = 0
    let fast = false
    var conn: Radio.Conn?
    weak var link: Link? // the last one, even if it has already said goodbye
    private unowned let host: Host
    fileprivate var device: CBCentral
    private var packet: Bytes?
    init(_ host: Host, _ device: CBCentral) { self.host = host; self.device = device }

    var max: Int { min(device.maximumUpdateValueLength, 512) }
    func send(_ p: Bytes) { packet = p; flush() }
    /// If the iOS queue is full, `peripheralManagerIsReady` carries on.
    func flush() {
      guard let p = packet, let channel = host.channel, host.manager.updateValue(Data(p), for: channel, onSubscribedCentrals: [device]) else { return }
      packet = nil
      link?.sent(self)
    }
    func receive(_ p: Bytes) {
      let hello = p.count >= 12 && p[0] == Link.HELLO
      if hello, let c = conn, !c.link.greeted(by: p) { c.link.close("other side started over", polite: false) } // the fresh greeting counts
      if hello, conn == nil { packet = nil; free = true; conn = host.radio.accept(self) }
      if let conn { conn.link.receive(self, p) } else if !p.isEmpty, p[0] != Link.BYE, packet == nil { send([Link.BYE]) } // otherwise it keeps sending into the void
    }
    func end() { if host.peers[device.identifier] === self { host.peers[device.identifier] = nil }; conn?.link.detach(self) }
  }

  func remove(_ p: Pipe) { unknown.removeAll { $0 === p } }
}

extension Host: @preconcurrency CBPeripheralManagerDelegate {
  func peripheralManagerDidUpdateState(_ m: CBPeripheralManager) { radio.changed() }
  func peripheralManager(_ m: CBPeripheralManager, didAdd service: CBService, error: Error?) {
    if error == nil { up = running } else { channel = nil } // otherwise converge tries again in 10 s
    if up { radio.converge() }
  }
  func peripheralManagerDidStartAdvertising(_ m: CBPeripheralManager, error: Error?) { if error != nil { advertised = nil } }
  func peripheralManager(_ m: CBPeripheralManager, didPublishL2CAPChannel psm: CBL2CAPPSM, error: Error?) { if error == nil, running { self.psm = psm } } // otherwise just GATT

  func peripheralManager(_ m: CBPeripheralManager, central: CBCentral, didSubscribeTo c: CBCharacteristic) {
    if let p = peers[central.identifier] { p.device = central } else if peers.count < Self.maxPeers { peers[central.identifier] = Peer(self, central) }
  }
  func peripheralManager(_ m: CBPeripheralManager, central: CBCentral, didUnsubscribeFrom c: CBCharacteristic) { peers[central.identifier]?.end() } // also when it is simply gone
  func peripheralManagerIsReady(toUpdateSubscribers m: CBPeripheralManager) { for p in Array(peers.values) { p.flush() } }

  func peripheralManager(_ m: CBPeripheralManager, didReceiveRead request: CBATTRequest) { m.respond(to: request, withResult: .readNotPermitted) }
  func peripheralManager(_ m: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
    guard let first = requests.first else { return }
    let ok = requests.allSatisfy { $0.offset == 0 && $0.value != nil && $0.characteristic.uuid == Radio.channel && peers[$0.central.identifier] != nil }
    m.respond(to: first, withResult: ok ? .success : .writeNotPermitted) // one response covers all
    if ok { for r in requests { peers[r.central.identifier]?.receive(Bytes(r.value!)) } }
  }

  func peripheralManager(_ m: CBPeripheralManager, didOpen channel: CBL2CAPChannel?, error: Error?) {
    guard let channel, running, unknown.count < Self.maxUnknown else { return }
    let p = Pipe(radio, channel, host: self)
    unknown.append(p)
    later(Self.joinWithin) { if p.link == nil { p.close() } }
  }
}
