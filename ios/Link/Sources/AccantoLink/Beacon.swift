/// Die Kennung als Dienst-UUID: vorn wie unser Dienst, die letzten 6 Byte sind die Kennung. iPhones können keine Service-Daten werben,
/// nur UUIDs; so steht die Kennung trotzdem ungekürzt im Hauptpaket.
enum Beacon {
  static let service = "0eeb99de-80d8-4787-9bca-eb828c5dd721"
  private static let head = service.prefix(24)

  static func valid(_ id: String) -> Bool { id.utf8.count == 12 && id.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) } }
  /// - Parameter id: 12 Hex-Zeichen, klein
  static func uuid(_ id: String) -> String { head + id }
  /// Kennung aus einer beworbenen UUID; nil, wenn sie nicht von uns ist (auch der Dienst selbst ist keine Kennung).
  static func id(_ uuid: String) -> String? {
    let u = uuid.lowercased(), id = String(u.dropFirst(24))
    return u != service && u.hasPrefix(head) && valid(id) ? id : nil
  }
}
