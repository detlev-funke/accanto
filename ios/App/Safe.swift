import CryptoKit
import Foundation
import Security

/// Seals the page's account key with a key from the keychain. Counterpart: src/core/sealed.js
/// The keychain entry stays on this device, even with backups, and is readable after the first unlock since power-on.
enum Safe {
  private static let version: UInt8 = 1
  private static var entry: [String: Any] { [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "org.accanto.app", kSecAttrAccount as String: "konto"] }
  private static let busy = Fail("busy", "Your phone’s keystore is not answering. This usually passes quickly."), gone = Fail("gone", "keystore no longer knows the key")

  /// nil: there is none. Everything else may be temporary and throws.
  private static func key() throws -> SymmetricKey? {
    var q = entry, found: CFTypeRef?
    q[kSecReturnData as String] = true
    switch SecItemCopyMatching(q as CFDictionary, &found) {
    case errSecSuccess: if let d = found as? Data, d.count == 32 { return SymmetricKey(data: d) }; throw busy
    case errSecItemNotFound: return nil
    default: throw busy
    }
  }
  private static func make() throws -> SymmetricKey {
    let k = SymmetricKey(size: .bits256)
    var q = entry
    q[kSecValueData as String] = k.withUnsafeBytes { Data($0) }
    q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    guard SecItemAdd(q as CFDictionary, nil) == errSecSuccess else { throw busy }
    return k
  }

  static func seal(_ text: String) throws -> String {
    let head = Data([version])
    guard let box = try AES.GCM.seal(Data(text.utf8), using: try key() ?? make(), authenticating: head).combined else { throw busy }
    return (head + box).base64EncodedString()
  }
  /// code “gone”: this key no longer exists.
  static func open(_ sealed: String) throws -> String {
    guard let d = Data(base64Encoded: sealed), d.first == version, let k = try key() else { throw gone }
    guard let box = try? AES.GCM.SealedBox(combined: d.dropFirst()), let text = try? AES.GCM.open(box, using: k, authenticating: Data([version])) else { throw gone }
    return String(decoding: text, as: UTF8.self)
  }
  static func forget() throws { let s = SecItemDelete(entry as CFDictionary); if s != errSecSuccess && s != errSecItemNotFound { throw busy } }
}
