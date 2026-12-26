import UserNotifications

/// Benachrichtigungen, die die Seite selbst auslöst. Push gibt es nicht: Dafür bräuchte es einen Server, der weiß, wer wem schreibt.
@MainActor enum Notes {
  private static let taps = Taps()
  private static var center: UNUserNotificationCenter { .current() }

  static func begin() { center.delegate = taps }

  /// blocked: schon früher abgelehnt, iOS fragt nicht noch einmal.
  static func permit() async -> (granted: Bool, blocked: Bool) {
    if await center.notificationSettings().authorizationStatus == .denied { return (false, true) }
    return ((try? await center.requestAuthorization(options: [.alert, .sound])) ?? false, false)
  }
  /// still: Dieselbe Meldung zählt nur weiter, ohne Ton.
  static func show(_ tag: String, _ title: String, _ text: String, _ path: String, still: Bool) async -> Bool {
    if ![.authorized, .provisional].contains(await center.notificationSettings().authorizationStatus) { return false }
    let c = UNMutableNotificationContent()
    c.title = title; c.body = text; c.threadIdentifier = tag; c.sound = still ? nil : .default; c.userInfo = ["path": path]
    return (try? await center.add(UNNotificationRequest(identifier: tag, content: c, trigger: nil))) != nil // gleiches tag ersetzt
  }
  /// Ohne tag: alle.
  static func clear(_ tag: String) { if tag.isEmpty { center.removeAllDeliveredNotifications() } else { center.removeDeliveredNotifications(withIdentifiers: [tag]) } }
}

private final class Taps: NSObject, UNUserNotificationCenterDelegate {
  func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
    let path = response.notification.request.content.userInfo["path"] as? String ?? ""
    DispatchQueue.main.async {
      MainActor.assumeIsolated { if !path.isEmpty, path.count < 2000 { Shell.shared.bridge.open(path) } }
      done()
    }
  }
}
