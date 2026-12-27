import CoreLocation
import UIKit

/// Standort und Blickrichtung, nur solange die Seite sie will. Ist die App nicht zu sehen, geht es nur mit Takt weiter (Live-Standort).
@MainActor final class Place: NSObject {
  @MainActor protocol Events: AnyObject {
    func place(_ lat: Double, _ lon: Double, _ acc: Double, _ at: Int64)
    func heading(_ deg: Double)
  }
  private static let maxAge = 10.0, roughAge = 1800.0

  private weak var events: Events?
  private let manager = CLLocationManager()
  private var track = Track()
  private var wanted = false, visible = false, running = false, rough = false
  private var pace = 0 // Sekunden, 0 = nur bei sichtbarer App
  private var told: Int64 = 0 // iOS kennt keinen Takt, deshalb lassen wir im Hintergrund aus, was zu früh kommt
  private var asked: [Answer<(ok: Bool, blocked: Bool)>] = []

  init(events: Events) {
    self.events = events
    super.init()
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyBest
    manager.activityType = .fitness // zu Fuß
    manager.pausesLocationUpdatesAutomatically = false
    manager.headingFilter = 1
  }

  /// Fragt beim ersten Mal nach dem Recht. blocked: schon früher abgelehnt, iOS fragt nicht noch einmal.
  /// Fehlt das Recht oder ist der Standort aus, geht es los, sobald sich das ändert.
  /// rough: Der ungefähre Ort genügt, ohne GPS und Kompass.
  /// pace: in diesem Takt auch weiter, wenn die App nicht zu sehen ist. iOS zeigt das oben am Bildschirm an.
  func start(rough: Bool, pace: Int, _ then: @escaping Answer<(ok: Bool, blocked: Bool)>) {
    wanted = true; self.rough = rough; self.pace = rough ? 0 : max(0, min(pace, 3600))
    manager.desiredAccuracy = rough ? kCLLocationAccuracyThreeKilometers : kCLLocationAccuracyBest
    Task {
      let on = await Task.detached { CLLocationManager.locationServicesEnabled() }.value // kann dauern, deshalb nebenher
      if !on { return then(.failure(Fail("off", "Der Standort ist ausgeschaltet. Schalte ihn in den Einstellungen unter „Datenschutz & Sicherheit“ ein."))) }
      if self.manager.authorizationStatus == .notDetermined { self.asked.append(then); return self.manager.requestWhenInUseAuthorization() }
      self.begin(then, fresh: false)
    }
  }
  private var permitted: Bool { [.authorizedWhenInUse, .authorizedAlways].contains(manager.authorizationStatus) }
  private func begin(_ then: Answer<(ok: Bool, blocked: Bool)>, fresh: Bool) {
    if permitted, wanted { // sonst inzwischen beendet
      pause(); resume()
      // Mit „ungefährem“ Standort findet man niemanden: für dieses Mal um den genauen bitten
      if !rough, manager.accuracyAuthorization == .reducedAccuracy { manager.requestTemporaryFullAccuracyAuthorization(withPurposeKey: "Freunde") }
    }
    then(.success((permitted, !permitted && !fresh)))
  }
  func stop() { wanted = false; pause() }
  func visible(_ on: Bool) {
    visible = on
    if !on, pace > 0, running { manager.stopUpdatingHeading(); return } // Im Hintergrund lässt iOS die Ortung nur weiterlaufen, nicht neu beginnen
    pause(); resume()
  }

  private func resume() {
    if !wanted || !visible || running || !permitted { return }
    running = true; track = Track()
    manager.allowsBackgroundLocationUpdates = pace > 0; manager.showsBackgroundLocationIndicator = pace > 0
    manager.startUpdatingLocation()
    if !rough, CLLocationManager.headingAvailable() { manager.startUpdatingHeading() }
  }
  private func pause() {
    if !running { return }
    running = false
    manager.stopUpdatingLocation(); manager.stopUpdatingHeading()
  }

  /// Der Kompass soll zur Oberkante des Bildes passen. Gerät und Bild zählen die Seiten andersherum.
  func turned(_ o: UIInterfaceOrientation) {
    let map: [UIInterfaceOrientation: CLDeviceOrientation] = [.portrait: .portrait, .portraitUpsideDown: .portraitUpsideDown, .landscapeLeft: .landscapeRight, .landscapeRight: .landscapeLeft]
    if let d = map[o], manager.headingOrientation != d { manager.headingOrientation = d }
  }
}

extension Place: @preconcurrency CLLocationManagerDelegate {
  func locationManagerDidChangeAuthorization(_ m: CLLocationManager) { // kommt auch gleich nach dem Anlegen
    if m.authorizationStatus == .notDetermined { return }
    let a = asked
    asked = []
    a.forEach { begin($0, fresh: true) }
    if permitted { resume() } else { pause() }
  }
  func locationManager(_ m: CLLocationManager, didUpdateLocations all: [CLLocation]) {
    guard running, let l = all.last, l.horizontalAccuracy >= 0, -l.timestamp.timeIntervalSinceNow < (rough ? Self.roughAge : Self.maxAge) else { return } // Altes aus dem Speicher
    let acc = max(1, l.horizontalAccuracy)
    if !visible, Radio.now() - told < Int64(pace) * 1000 - 500 { return }
    if track.fix(l.coordinate.latitude, l.coordinate.longitude, acc, Radio.now()) { told = Radio.now(); events?.place(l.coordinate.latitude, l.coordinate.longitude, acc, Int64(l.timestamp.timeIntervalSince1970 * 1000)) }
  }
  func locationManager(_ m: CLLocationManager, didUpdateHeading h: CLHeading) {
    guard running, h.headingAccuracy >= 0, let deg = track.turn(h.trueHeading >= 0 ? h.trueHeading : h.magneticHeading, Radio.now()) else { return }
    events?.heading(deg)
  }
  func locationManager(_ m: CLLocationManager, didFailWithError error: Error) {} // „gerade kein Standort“; iOS versucht es weiter
}
