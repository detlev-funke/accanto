/// The ID as a service UUID: starts like our service, the last 6 bytes are the ID. iPhones cannot advertise service data,
/// only UUIDs; this way the ID is still in the main packet, unshortened.
enum Beacon {
  static let service = "0eeb99de-80d8-4787-9bca-eb828c5dd721"
  private static let head = service.prefix(24)

  static func valid(_ id: String) -> Bool { id.utf8.count == 12 && id.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) } }
  /// - Parameter id: 12 hex characters, lower case
  static func uuid(_ id: String) -> String { head + id }
  /// ID from an advertised UUID; nil if it is not ours (the service itself is not an ID either).
  static func id(_ uuid: String) -> String? {
    let u = uuid.lowercased(), id = String(u.dropFirst(24))
    return u != service && u.hasPrefix(head) && valid(id) ? id : nil
  }
}
