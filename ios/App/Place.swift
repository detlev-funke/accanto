import CoreLocation
import UIKit

/// Location and heading, only while the page wants them. If the app is not visible, it only continues with a pace (live location).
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
  private var pace = 0 // seconds, 0 = only while the app is visible
  private var told: Int64 = 0 // iOS has no pace setting, so in the background we skip what comes too early
  private var asked: [Answer<(ok: Bool, blocked: Bool)>] = []

  init(events: Events) {
    self.events = events
    super.init()
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyBest
    manager.activityType = .fitness // on foot
    manager.pausesLocationUpdatesAutomatically = false
    manager.headingFilter = 1
  }

  /// Asks for permission the first time. blocked: already denied earlier, iOS does not ask again.
  /// If permission is missing or location is off, it starts as soon as that changes.
  /// rough: the approximate place is enough, without GPS and compass.
  /// pace: continue at this pace even when the app is not visible. iOS indicates this at the top of the screen.
  func start(rough: Bool, pace: Int, _ then: @escaping Answer<(ok: Bool, blocked: Bool)>) {
    wanted = true; self.rough = rough; self.pace = rough ? 0 : max(0, min(pace, 3600))
    manager.desiredAccuracy = rough ? kCLLocationAccuracyThreeKilometers : kCLLocationAccuracyBest
    Task {
      let on = await Task.detached { CLLocationManager.locationServicesEnabled() }.value // can take a while, so on the side
      if !on { return then(.failure(Fail("off", "Your location is turned off. Turn it on in your device settings."))) }
      if self.manager.authorizationStatus == .notDetermined { self.asked.append(then); return self.manager.requestWhenInUseAuthorization() }
      self.begin(then, fresh: false)
    }
  }
  private var permitted: Bool { [.authorizedWhenInUse, .authorizedAlways].contains(manager.authorizationStatus) }
  private func begin(_ then: Answer<(ok: Bool, blocked: Bool)>, fresh: Bool) {
    if permitted, wanted { // otherwise ended in the meantime
      pause(); resume()
      // An “approximate” location does not help to find anyone: ask for the precise one, just this time
      if !rough, manager.accuracyAuthorization == .reducedAccuracy { manager.requestTemporaryFullAccuracyAuthorization(withPurposeKey: "Freunde") }
    }
    then(.success((permitted, !permitted && !fresh)))
  }
  func stop() { wanted = false; pause() }
  func visible(_ on: Bool) {
    visible = on
    if !on, pace > 0, running { manager.stopUpdatingHeading(); return } // In the background iOS only lets location updates continue, not start anew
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

  /// The compass should match the top edge of the picture. Device and picture count the sides in opposite directions.
  func turned(_ o: UIInterfaceOrientation) {
    let map: [UIInterfaceOrientation: CLDeviceOrientation] = [.portrait: .portrait, .portraitUpsideDown: .portraitUpsideDown, .landscapeLeft: .landscapeRight, .landscapeRight: .landscapeLeft]
    if let d = map[o], manager.headingOrientation != d { manager.headingOrientation = d }
  }
}

extension Place: @preconcurrency CLLocationManagerDelegate {
  func locationManagerDidChangeAuthorization(_ m: CLLocationManager) { // also comes right after creation
    if m.authorizationStatus == .notDetermined { return }
    let a = asked
    asked = []
    a.forEach { begin($0, fresh: true) }
    if permitted { resume() } else { pause() }
  }
  func locationManager(_ m: CLLocationManager, didUpdateLocations all: [CLLocation]) {
    guard running, let l = all.last, l.horizontalAccuracy >= 0, -l.timestamp.timeIntervalSinceNow < (rough ? Self.roughAge : Self.maxAge) else { return } // old data from the cache
    let acc = max(1, l.horizontalAccuracy)
    if !visible, Radio.now() - told < Int64(pace) * 1000 - 500 { return }
    if track.fix(l.coordinate.latitude, l.coordinate.longitude, acc, Radio.now()) { told = Radio.now(); events?.place(l.coordinate.latitude, l.coordinate.longitude, acc, Int64(l.timestamp.timeIntervalSince1970 * 1000)) }
  }
  func locationManager(_ m: CLLocationManager, didUpdateHeading h: CLHeading) {
    guard running, h.headingAccuracy >= 0, let deg = track.turn(h.trueHeading >= 0 ? h.trueHeading : h.magneticHeading, Radio.now()) else { return }
    events?.heading(deg)
  }
  func locationManager(_ m: CLLocationManager, didFailWithError error: Error) {} // “no location right now”; iOS keeps trying
}
