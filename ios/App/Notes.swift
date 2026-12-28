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
  /// silent: Wer sie schickt, möchte nicht stören.
  static func show(_ tag: String, _ title: String, _ text: String, _ path: String, still: Bool, silent: Bool) async -> Bool {
    if ![.authorized, .provisional].contains(await center.notificationSettings().authorizationStatus) { return false }
    let c = UNMutableNotificationContent()
    c.title = title; c.body = text; c.threadIdentifier = tag; c.sound = still || silent ? nil : .default; c.userInfo = ["path": path]
    if silent { c.interruptionLevel = .passive }
    return (try? await center.add(UNNotificationRequest(identifier: tag, content: c, trigger: nil))) != nil // gleiches tag ersetzt
  }
  /// Geplantes: Im Hintergrund darf hier nichts laufen, deshalb erinnert iOS selbst daran, und die Seite verschickt es nach dem Öffnen. Ersetzt alle früheren.
  static func later(_ list: [(at: Date, title: String, text: String, path: String)]) async {
    let old = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(planned) }
    center.removePendingNotificationRequests(withIdentifiers: old)
    for (i, x) in list.prefix(30).enumerated() {
      let wait = x.at.timeIntervalSinceNow, c = UNMutableNotificationContent()
      if wait <= 0 { continue }
      c.title = x.title; c.body = x.text; c.sound = .default; c.userInfo = ["path": x.path]
      try? await center.add(UNNotificationRequest(identifier: "\(planned)\(i)", content: c, trigger: UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)))
    }
  }
  private static let planned = "geplant-"
  /// Ohne tag: alle.
  static func clear(_ tag: String) { if tag.isEmpty { center.removeAllDeliveredNotifications() } else { center.removeDeliveredNotifications(withIdentifiers: [tag]) } }
}

private final class Taps: NSObject, UNUserNotificationCenterDelegate {
  func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
    let path = response.notification.request.content.userInfo["path"] as? String
    DispatchQueue.main.async {
      MainActor.assumeIsolated { if let path, path.count < 2000 { Shell.shared.bridge.open(path) } }
      done()
    }
  }
}
