typealias Bytes = [UInt8]
/// Eine Uhr in Millisekunden, die nie zurückspringt.
typealias Clock = () -> Int64

/// Ein Weg, auf dem Pakete reisen (GATT oder L2CAP). Nimmt immer nur ein Paket zur Zeit an.
protocol Transport: AnyObject {
  /// Gehört der Verbindung; am Anfang true und 0.
  var free: Bool { get set }
  var since: Int64 { get set }
  /// Größtes Paket in Byte.
  var max: Int { get }
  /// Schneller Weg mit großem Sendefenster?
  var fast: Bool { get }
  /// Schickt ein Paket; danach muss genau einmal `Link.sent` oder `Link.detach` folgen.
  func send(_ packet: Bytes)
  /// Die Verbindung nutzt diesen Weg nicht mehr.
  func drop()
}
extension Transport { func drop() {} }
