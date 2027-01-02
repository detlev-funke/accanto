import LocalAuthentication
import UIKit

/// The iPhone's own lock for the app lock (src/ui/lock.js): Face ID or Touch ID, and always the code as well. It only answers yes or no, no key depends on it.
@MainActor enum Unlock {
  private static let key = "verdeckt"
  /// Is there a code at all? Without one there can be no Face ID either.
  static var able: Bool { LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) }

  static func ask(_ title: String) async throws -> Bool {
    do { return try await LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: title) }
    catch let e as LAError where [LAError.Code.userCancel, .appCancel, .systemCancel].contains(e.code) { return false }
    catch { throw Fail("lock", "That didn’t work") }
  }

  /// With the app lock the overview of recent apps shows no picture of what is open: iOS takes it right after the app went to the background.
  static var cover: Bool {
    get { UserDefaults.standard.bool(forKey: key) }
    set { UserDefaults.standard.set(newValue, forKey: key) }
  }
  private static var sheet: UIView?
  static func hide(_ window: UIWindow?) {
    guard cover, sheet == nil, let window else { return }
    let v = UIView(frame: window.bounds)
    v.backgroundColor = UIColor(named: "Paper"); v.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    window.addSubview(v); sheet = v
  }
  /// The page slept in the meantime: it gets a moment to see that the time is up, so that nothing flashes by before its lock is there.
  static func show() {
    guard let v = sheet else { return }
    sheet = nil; DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { v.removeFromSuperview() }
  }
}
