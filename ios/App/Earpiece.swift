import AVFoundation
import UIKit

/// Voice messages at the ear: while the page plays one, this watches whether the iPhone is held to the ear (iOS then darkens the screen itself), and plays the sound through the earpiece.
@MainActor final class Earpiece {
  @MainActor protocol Events: AnyObject { func near(_ on: Bool); func ear(_ job: String, played: Bool, at: Double) }
  private static let rate = 16_000.0 // 16 bit, mono

  private weak var events: Events?
  private var wanted = false, visible = true, near = false
  private var play: Play?

  init(events: Events) {
    self.events = events
    let center = NotificationCenter.default
    center.addObserver(forName: UIDevice.proximityStateDidChangeNotification, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.changed() } }
    center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.cut() } }
    center.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { if self?.play?.running == false { self?.cut() } } }
  }

  /// Something is playing or no longer.
  func watch(_ on: Bool) { wanted = on; follow() }
  func visible(_ on: Bool) { visible = on; follow() }
  /// When the page ends.
  func off() { _ = stop(nil); wanted = false; follow() }
  /// A call or another app needs the sound now.
  func cut() { if let p = play { let at = end(); events?.ear(p.job, played: false, at: at) } }

  private func follow() {
    let on = wanted && (visible || play != nil), device = UIDevice.current
    if device.isProximityMonitoringEnabled == on { return }
    near = false; device.isProximityMonitoringEnabled = on
  }
  private func changed() {
    let now = UIDevice.current.proximityState
    if now == near || !wanted { return }
    if now, !Self.aloud { return }
    near = now; events?.near(now)
  }
  /// Not with headphones: the sound is at the ear already.
  private static var aloud: Bool { AVAudioSession.sharedInstance().currentRoute.outputs.allSatisfy { [.builtInSpeaker, .builtInReceiver].contains($0.portType) } }

  func start(_ job: String, speed: Double) throws {
    _ = stop(nil)
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playAndRecord, mode: .default, options: []) // without options this means the earpiece
      try session.setActive(true)
      play = try Play(job, speed: Float(min(max(speed, 0.5), 3)), rate: Self.rate)
    } catch { restore(); throw Fail("busy", "sound is in use") }
  }
  func feed(_ job: String, _ pcm: Data, last: Bool) throws {
    guard let play, play.job == job else { throw Fail("stopped", "cancelled") }
    play.add(pcm)
    if last { play.finish { [weak self] in
      guard let self, self.play?.job == job else { return }
      let at = self.end(); self.events?.ear(job, played: true, at: at)
    } }
  }
  /// - Parameter job: nil: whatever is running
  /// - Returns: how many seconds of the sound were heard, −1 if this one is no longer playing
  func stop(_ job: String?) -> Double {
    guard let play, job == nil || play.job == job else { return -1 }
    return end()
  }
  private func end() -> Double {
    guard let p = play else { return -1 }
    play = nil
    let at = p.quit()
    restore(); follow()
    return at
  }
  /// WebKit sets up the session again for its own sound.
  private func restore() {
    let session = AVAudioSession.sharedInstance()
    try? session.setActive(false, options: .notifyOthersOnDeactivation)
    try? session.setCategory(.playback)
  }

  @MainActor private final class Play {
    let job: String
    private let engine = AVAudioEngine(), node = AVAudioPlayerNode(), tempo = AVAudioUnitTimePitch(), format: AVAudioFormat
    private var heard = 0.0
    var running: Bool { engine.isRunning }

    init(_ job: String, speed: Float, rate: Double) throws {
      self.job = job
      format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false)!
      tempo.rate = speed
      engine.attach(node); engine.attach(tempo)
      engine.connect(node, to: tempo, format: format); engine.connect(tempo, to: engine.mainMixerNode, format: format)
      try engine.start()
      node.play()
    }
    private func buffer(_ count: Int) -> AVAudioPCMBuffer? {
      guard count > 0, let b = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count)) else { return nil }
      b.frameLength = b.frameCapacity
      return b
    }
    func add(_ pcm: Data) {
      guard let b = buffer(pcm.count / 2), let out = b.floatChannelData else { return }
      pcm.withUnsafeBytes { raw in for i in 0 ..< raw.count / 2 { out[0][i] = Float(Int16(littleEndian: raw.loadUnaligned(fromByteOffset: i * 2, as: Int16.self))) / 32768 } }
      node.scheduleBuffer(b, completionHandler: nil)
    }
    /// A little silence at the end reports when everything before it was heard.
    func finish(_ then: @escaping @MainActor @Sendable () -> Void) {
      guard let b = buffer(Int(format.sampleRate / 20)), let out = b.floatChannelData else { return then() }
      for i in 0 ..< Int(b.frameLength) { out[0][i] = 0 }
      node.scheduleBuffer(b, completionCallbackType: .dataPlayedBack) { @Sendable _ in Task { @MainActor in then() } }
    }
    func quit() -> Double {
      if let t = node.lastRenderTime, t.isSampleTimeValid, let p = node.playerTime(forNodeTime: t) { heard = max(0, Double(p.sampleTime) / p.sampleRate) }
      node.stop(); engine.stop()
      return heard
    }
  }
}
