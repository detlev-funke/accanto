import AVFoundation
import Speech

/// Voice messages to text with the recognition that came with iOS 26. According to Apple it always runs on the iPhone itself and therefore needs no permission either.
/// The packs belong to the system: it downloads them from Apple, shares them between apps and keeps them up to date. Here they are only ever downloaded in load().
/// developer.apple.com/documentation/speech/speechanalyzer
@available(iOS 26, *) @MainActor enum Scribe {
  private static let silent = 12 // times 5 seconds without a word, then something is stuck. The first time, iOS loads the model, which takes a while
  nonisolated fileprivate static let broken = Fail("failed", "That didn’t work")
  private static let missing = Fail("lang", "language pack missing")
  private static func tag(_ l: Locale) -> String { l.identifier(.bcp47) }

  // MARK: What is possible?

  private static func known(_ m: Ways.Model) async -> (all: [Locale], there: [String]) {
    switch m {
    case .fine: return SpeechTranscriber.isAvailable ? (await SpeechTranscriber.supportedLocales, await SpeechTranscriber.installedLocales.map(tag)) : ([], [])
    case .plain: return (await DictationTranscriber.supportedLocales, await DictationTranscriber.installedLocales.map(tag))
    }
  }
  private static func module(_ m: Ways.Model, _ l: Locale) -> any SpeechModule { m == .fine ? fine(l) : plain(l) }
  private static func fine(_ l: Locale) -> SpeechTranscriber { SpeechTranscriber(locale: l, transcriptionOptions: [], reportingOptions: [.volatileResults], attributeOptions: []) }
  private static func plain(_ l: Locale) -> DictationTranscriber { DictationTranscriber(locale: l, contentHints: [], transcriptionOptions: [.punctuation], reportingOptions: [.volatileResults], attributeOptions: []) }

  /// - Parameter old: languages that work without any of this
  static func ways(_ wishes: [String], old: Set<String>) async -> [String: Ways] {
    let fine = await known(.fine), plain = await known(.plain), held = Set(await AssetInventory.reservedLocales.map(tag))
    func pack(_ m: Ways.Model, _ wish: String, _ k: (all: [Locale], there: [String])) async -> Ways.Pack {
      guard let id = Ways.match(wish, k.all.map(tag), there: k.there), let l = k.all.first(where: { tag($0) == id }) else { return .none }
      if k.there.contains(id) { return .ready }
      if !held.contains(id) { return .missing } // never asked for
      return await AssetInventory.status(forModules: [module(m, l)]) == .downloading ? .loading : .missing
    }
    var out: [String: Ways] = [:]
    for w in wishes { out[w] = Ways(fine: await pack(.fine, w, fine), plain: await pack(.plain, w, plain), old: old.contains(w)) }
    return out
  }
  private static func locale(_ m: Ways.Model, _ lang: String) async -> Locale? {
    let k = await known(m), id = Ways.match(lang, k.all.map(tag), there: k.there)
    return k.all.first { tag($0) == id }
  }
  /// Only reserved languages may be used, and only so many at once: the first one makes room, its pack can be fetched again.
  private static func hold(_ l: Locale) async throws {
    let held = await AssetInventory.reservedLocales
    if held.contains(where: { tag($0) == tag(l) }) { return }
    if held.count >= AssetInventory.maximumReservedLocales, let first = held.first { await AssetInventory.release(reservedLocale: first) }
    try await AssetInventory.reserve(locale: l)
  }

  /// Downloads a pack, after a tap. → “ready” or “later”: iOS goes on by itself when there is a network again
  static func load(_ lang: String, _ told: @escaping @MainActor (Int) -> Void) async throws -> String {
    guard let model = await ways([lang], old: [])[lang]?.load else { return "ready" }
    guard let l = await locale(model, lang) else { throw missing }
    let wanted = module(model, l)
    try await hold(l)
    guard let request = try await AssetInventory.assetInstallationRequest(supporting: [wanted]) else { return "ready" }
    let watch = Task { while !Task.isCancelled { told(Int(request.progress.fractionCompleted * 100)); try? await Task.sleep(nanoseconds: 500_000_000) } }
    defer { watch.cancel() }
    var problem: Error = missing
    do { try await request.downloadAndInstall() } catch { problem = error }
    switch await AssetInventory.status(forModules: [wanted]) {
    case .installed: return "ready"
    case .downloading: return "later"
    default: throw problem
    }
  }

  // MARK: Recognising

  @MainActor private final class Notes {
    private var phrases = Phrases(), quiet = 0
    private(set) var stuck = false
    private let length: Double, tell: @MainActor (String, Double) -> Void
    var text: String { phrases.text }
    init(_ length: Double, _ tell: @escaping @MainActor (String, Double) -> Void) { self.length = length; self.tell = tell }
    func hear(_ text: AttributedString, _ range: CMTimeRange, _ final: Bool) {
      phrases.hear(String(text.characters), from: range.start.seconds, to: range.end.seconds, final: final); quiet = 0
      tell(phrases.text, min(1, max(0, range.end.seconds / length)))
    }
    /// Counts instead of looking at the clock: while iOS suspends the app, no time passes.
    func waited() -> Bool { quiet += 1; stuck = quiet > Scribe.silent; return stuck }
  }

  /// - Parameter pcm: the whole recording, 16 bit, 16 kHz, mono
  /// - Parameter tell: everything understood so far, and how far it got (0…1)
  static func hear(_ pcm: [Data], _ model: Ways.Model, _ lang: String, _ tell: @escaping @MainActor (String, Double) -> Void) async throws -> String {
    guard let l = await locale(model, lang) else { throw missing }
    try? await hold(l) // if that fails, the analysis says so
    let notes = Notes(Double(pcm.reduce(0) { $0 + $1.count }) / 2 / Double(Pieces.rate), tell), module: any SpeechModule, reading: Task<Void, Error>
    switch model {
    case .fine: let m = fine(l); module = m; reading = Task { for try await r in m.results { notes.hear(r.text, r.range, r.isFinal) } }
    case .plain: let m = plain(l); module = m; reading = Task { for try await r in m.results { notes.hear(r.text, r.range, r.isFinal) } }
    }
    defer { reading.cancel() }
    guard await AssetInventory.status(forModules: [module]) == .installed, let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [module]) else { throw missing }
    let analyzer = SpeechAnalyzer(modules: [module])
    let watch = Task { while !Task.isCancelled { try await Task.sleep(nanoseconds: 5_000_000_000); if notes.waited() { return await analyzer.cancelAndFinishNow() } } } // everything waiting for it then ends
    defer { watch.cancel() }
    try await withTaskCancellationHandler {
      if let end = try await analyzer.analyzeSequence(Sound(pcm: pcm, format: format)) { try await analyzer.finalizeAndFinish(through: end) } else { await analyzer.cancelAndFinishNow() }
    } onCancel: { Task { await analyzer.cancelAndFinishNow() } }
    try Task.checkCancellation()
    try await reading.value
    if notes.stuck { throw broken } // rather nothing than a text with a gap
    return notes.text
  }

  /// The recording in the format the recognition asks for; it does not convert anything itself.
  private struct Sound: AsyncSequence, @unchecked Sendable {
    typealias Element = AnalyzerInput
    let pcm: [Data], format: AVAudioFormat
    func makeAsyncIterator() -> Iterator { Iterator(pcm: pcm, format: format) }

    struct Iterator: AsyncIteratorProtocol {
      private let pcm: [Data], format: AVAudioFormat, ours: AVAudioFormat, converter: AVAudioConverter?
      private var at = 0
      init(pcm: [Data], format: AVAudioFormat) {
        ours = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Double(Pieces.rate), channels: 1, interleaved: true)!
        self.pcm = pcm; self.format = format
        converter = format == ours ? nil : AVAudioConverter(from: ours, to: format)
      }
      mutating func next() async throws -> AnalyzerInput? {
        while !Task.isCancelled, at < pcm.count {
          defer { at += 1 }
          guard let b = buffer(pcm[at]), let out = format == ours ? b : convert(b, last: at == pcm.count - 1) else { throw Scribe.broken } // no gap
          if out.frameLength > 0 { return AnalyzerInput(buffer: out) }
        }
        return nil
      }
      private func buffer(_ d: Data) -> AVAudioPCMBuffer? {
        let frames = AVAudioFrameCount(d.count / 2)
        guard let b = AVAudioPCMBuffer(pcmFormat: ours, frameCapacity: Swift.max(1, frames)), let out = b.int16ChannelData else { return nil }
        b.frameLength = frames
        d.withUnsafeBytes { if let from = $0.baseAddress { UnsafeMutableRawPointer(out[0]).copyMemory(from: from, byteCount: Int(frames) * 2) } }
        return b
      }
      private func convert(_ b: AVAudioPCMBuffer, last: Bool) -> AVAudioPCMBuffer? {
        let room = AVAudioFrameCount(Double(b.frameLength) * format.sampleRate / ours.sampleRate) + 4096
        guard let converter, let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: room) else { return nil }
        nonisolated(unsafe) var given = false
        var problem: NSError?
        let state = converter.convert(to: out, error: &problem) { _, status in
          if given { status.pointee = last ? .endOfStream : .noDataNow; return nil }
          given = true; status.pointee = .haveData; return b
        }
        return state == .error ? nil : out
      }
    }
  }
}
