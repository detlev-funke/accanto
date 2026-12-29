typealias Bytes = [UInt8]
/// A clock in milliseconds that never jumps back.
typealias Clock = () -> Int64

/// A path on which packets travel (GATT or L2CAP). Only ever accepts one packet at a time.
protocol Transport: AnyObject {
  /// Belongs to the connection; true and 0 at the start.
  var free: Bool { get set }
  var since: Int64 { get set }
  /// Largest packet in bytes.
  var max: Int { get }
  /// Fast path with a large send window?
  var fast: Bool { get }
  /// Sends a packet; after that, `Link.sent` or `Link.detach` must follow exactly once.
  func send(_ packet: Bytes)
  /// The connection no longer uses this path.
  func drop()
}
extension Transport { func drop() {} }
