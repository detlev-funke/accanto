import AVFoundation
import Speech

/// Voice messages to text, using the iOS recognition, and only where it runs on the iPhone itself. Without that guarantee the audio is not sent out at all.
/// From iOS 26 there is a better one (Scribe) as soon as its language pack is there; until then, and if it fails, the one from before (Run).
@MainActor final class Dictation {
  @MainActor protocol Events: AnyObject { func speech(_ job: String, _ text: String?, _ at: Double?); func speechLoad(_ percent: Int) }
  @MainActor private protocol Ear: AnyObject {
    func feed(_ pcm: Data, _ then: @escaping Answer<Void>)
    func end(_ then: @escaping Answer<String>)
    func fail(_ e: Fail)
  }
  private static let silent = 30.0, waiting = 2 * Pieces.most

  private weak var events: Events?
  private var wanted: String? // job that should be running now
  private var run: Ear?

  init(events: Events) { self.events = events }

  private static func recognizer(_ lang: String) -> SFSpeechRecognizer? {
    guard let r = SFSpeechRecognizer(locale: Locale(identifier: lang)), r.supportsOnDeviceRecognition else { return nil }
    return r
  }
  /// The languages this iPhone understands without a network; nil if it cannot do that at all.
  func info(_ wishes: [String]) async -> [String: Any]? {
    let known = Set(SFSpeechRecognizer.supportedLocales().map { $0.identifier.replacingOccurrences(of: "_", with: "-") }), old = Set(wishes.filter { known.contains($0) && Self.recognizer($0) != nil })
    var ways = Dictionary(uniqueKeysWithValues: old.map { ($0, Ways(old: true)) })
    if #available(iOS 26, *) { ways = await Scribe.ways(wishes, old: old) }
    let langs = wishes.compactMap { id -> [String: Any]? in ways[id].flatMap { w in w.state.map { ["id": id, "state": $0, "better": w.better, "load": w.load != nil] } } }
    return langs.isEmpty ? nil : ["load": ways.values.contains { $0.fine != .none || $0.plain != .none }, "langs": langs]
  }
  /// Downloads a language pack. → “ready” or “later”
  func load(_ lang: String) async throws -> String {
    guard #available(iOS 26, *) else { throw Fail("failed", "not available on this device") }
    do { return try await Scribe.load(lang) { [weak self] in self?.events?.speechLoad($0) } } catch { print("Language pack: \(error)"); throw Fail("failed", "Couldn’t download the language pack.") }
  }

  /// → will it say itself how far it is? The job may already have been cancelled again in the meantime.
  func start(_ job: String, _ lang: String, _ then: @escaping Answer<Bool>) {
    stop(nil); wanted = job
    guard #available(iOS 26, *) else { return before(job, lang) { then($0.map { _ in false }) } }
    Task {
      let order = await Scribe.ways([lang], old: [])[lang]?.order ?? []
      if wanted != job { return then(.failure(Self.stopped)) }
      if order.isEmpty { return before(job, lang) { then($0.map { _ in false }) } }
      run = Take(lang, order, before: { [weak self] in self?.again(job, lang, $0) }) { [weak self] in self?.events?.speech(job, $0, $1) }
      then(.success(true))
    }
  }
  /// The recognition from before iOS 26. Asks for permission the first time.
  private func before(_ job: String, _ lang: String, _ then: @escaping Answer<Void>) {
    SFSpeechRecognizer.requestAuthorization { @Sendable status in // on any thread
      Task { @MainActor in self.begin(job, lang, status == .authorized, then) }
    }
  }
  private func begin(_ job: String, _ lang: String, _ allowed: Bool, _ then: Answer<Void>) {
    if wanted != job { return then(.failure(Self.stopped)) }
    if !allowed { return then(.failure(Fail("denied", "Accanto can’t use speech recognition right now. Allow it in your phone’s settings."))) }
    guard let r = Self.recognizer(lang) else { return then(.failure(Fail("lang", "language pack missing"))) }
    run = Run(r) { [weak self] in self?.events?.speech(job, $0, nil) }
    then(.success(()))
  }
  /// For a Take that got nowhere. nil: there is no other one for this language
  private func again(_ job: String, _ lang: String, _ then: @escaping (Result<Ear, Fail>?) -> Void) {
    if wanted != job { return then(.failure(Self.stopped)) }
    if Self.recognizer(lang) == nil { return then(nil) }
    before(job, lang) { [weak self] r in then(r.flatMap { self?.run.map { .success($0) } ?? .failure(Self.stopped) }) }
  }
  private static let stopped = Fail("stopped", "cancelled")
  private func known(_ job: String) throws -> Ear { if let run, wanted == job { return run }; throw Self.stopped }
  /// Confirms only once there is room again.
  func feed(_ job: String, _ pcm: Data, _ then: @escaping Answer<Void>) throws { try known(job).feed(pcm, then) }
  func end(_ job: String, _ then: @escaping Answer<String>) throws { try known(job).end(then) }
  /// - Parameter job: nil: whatever is running right now
  func stop(_ job: String?) {
    if job != nil, job != wanted { return }
    wanted = nil; run?.fail(Self.stopped); run = nil
  }

  /// One recording for Scribe. It gets everything at once and may fail once (in the background iOS ends the recognition), then the next one has its turn.
  @available(iOS 26, *) @MainActor private final class Take: Ear {
    private let lang: String, order: [Ways.Model], before: (@escaping (Result<Ear, Fail>?) -> Void) -> Void, tell: (String?, Double) -> Void
    private var sound: [Data] = [], over: Fail?, work: Task<Void, Never>?, done: Answer<String>?

    init(_ lang: String, _ order: [Ways.Model], before: @escaping (@escaping (Result<Ear, Fail>?) -> Void) -> Void, _ tell: @escaping (String?, Double) -> Void) { self.lang = lang; self.order = order; self.before = before; self.tell = tell }

    func feed(_ pcm: Data, _ then: @escaping Answer<Void>) {
      if let over { return then(.failure(over)) }
      sound.append(pcm); then(.success(()))
    }
    func end(_ then: @escaping Answer<String>) {
      if let over { return then(.failure(over)) }
      done = then; work = Task { await go() }
    }
    func fail(_ e: Fail) { finish(.failure(e)) }
    private func finish(_ r: Result<String, Fail>) {
      if over != nil { return }
      over = Dictation.stopped; work?.cancel(); work = nil; sound = []
      let d = done
      done = nil; d?(r)
    }

    private func go() async {
      var why = Fail("failed", "That didn’t work")
      for model in order {
        for _ in 0 ..< 2 {
          do { return finish(.success(try await Scribe.hear(sound, model, lang) { [weak self] in if self?.over == nil { self?.tell($0, $1) } })) } catch {
            if over != nil { return }
            print("As text: \(error)"); if let f = error as? Fail { why = f }
          }
          if why.code == "lang" { break }
        }
      }
      before { [self] r in
        switch r {
        case .success(let ear)?: over = Dictation.stopped; pour(sound[...], ear)
        case .failure(let e)?: finish(.failure(e))
        case nil: finish(.failure(why))
        }
      }
    }
    /// Everything once more for the other one; from here on it is the one that can be stopped.
    private func pour(_ rest: ArraySlice<Data>, _ ear: Ear) {
      guard let first = rest.first else { let d = done; done = nil; if let d { ear.end(d) }; return }
      ear.feed(first) { [self] r in
        switch r {
        case .success: tell(nil, Double(rest.startIndex + 1) / Double(rest.endIndex)); pour(rest.dropFirst(), ear)
        case .failure(let e): let d = done; done = nil; d?(.failure(e))
        }
      }
    }
  }

  /// One recording, piece by piece.
  @MainActor private final class Run: Ear {
    private let recognizer: SFSpeechRecognizer, tell: (String) -> Void
    private var pieces = Pieces(), heard = Heard(), last = false, over: Fail?
    private var piece: [Int16] = [], tries = 0, turn = 0 // turn: callbacks of earlier tasks are dropped
    private var task: SFSpeechRecognitionTask?, timer: Timer?
    private var fed: Answer<Void>?, done: Answer<String>?

    init(_ r: SFSpeechRecognizer, _ tell: @escaping (String) -> Void) { recognizer = r; self.tell = tell }

    func feed(_ pcm: Data, _ then: @escaping Answer<Void>) {
      if let over { return then(.failure(over)) }
      pieces.add(pcm.withUnsafeBytes { raw in (0 ..< raw.count / 2).map { Int16(littleEndian: raw.loadUnaligned(fromByteOffset: $0 * 2, as: Int16.self)) } })
      fed = then; next()
    }
    func end(_ then: @escaping Answer<String>) {
      if let over { return then(.failure(over)) }
      last = true; done = then; next()
    }
    func fail(_ e: Fail) {
      if over != nil { return }
      over = e; quiet()
      let f = fed, d = done
      fed = nil; done = nil; f?(.failure(e)); d?(.failure(e))
    }

    private func next() {
      if task == nil {
        if let p = pieces.next(last: last) { piece = p; tries = 0; listen() }
        else if last { let d = done; done = nil; over = Dictation.stopped; quiet(); d?(.success(heard.text)); return }
      }
      if pieces.rest.count < Dictation.waiting { let f = fed; fed = nil; f?(.success(())) }
    }
    private func quiet() { turn += 1; timer?.invalidate(); task?.cancel(); task = nil }
    /// Sometimes iOS does not respond at all.
    private func watch() {
      timer?.invalidate()
      timer = Timer.scheduledTimer(withTimeInterval: Dictation.silent, repeats: false) { [weak self] _ in MainActor.assumeIsolated { self?.broken(Fail("failed", "That didn’t work")) } }
    }

    private func listen() {
      let request = SFSpeechAudioBufferRecognitionRequest()
      request.requiresOnDeviceRecognition = true
      request.shouldReportPartialResults = true; request.addsPunctuation = true; request.taskHint = .dictation
      quiet(); watch()
      let mine = turn
      task = recognizer.recognitionTask(with: request) { @Sendable [weak self] result, error in // on the main queue, see SFSpeechRecognizer.queue
        let text = result?.bestTranscription.formattedString, end = result?.speechRecognitionMetadata != nil, final = result?.isFinal == true
        let fail = error.map { Dictation.reason($0 as NSError) }
        MainActor.assumeIsolated {
          guard let self, self.turn == mine else { return }
          if let text { self.heard.hear(text, end: end); self.watch(); self.tell(self.heard.text) }
          if final { return self.finished() }
          if let fail { if let e = fail { self.broken(e) } else { self.finished() } }
        }
      }
      let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: Double(Pieces.rate), channels: 1, interleaved: false)!
      for at in stride(from: 0, to: piece.count, by: Pieces.rate) {
        let part = piece[at ..< min(at + Pieces.rate, piece.count)]
        guard let b = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(part.count)), let out = b.floatChannelData else { continue }
        b.frameLength = b.frameCapacity
        for (i, s) in part.enumerated() { out[0][i] = Float(s) / 32768 }
        request.append(b)
      }
      request.endAudio()
    }
    private func finished() { heard.settle(); quiet(); next() }
    /// A piece may fail once: in the background iOS suspends the app and ends the recognition.
    private func broken(_ e: Fail) {
      if e.code == "lang" || tries > 0 { return fail(e) }
      tries += 1; heard.again(); listen()
    }
  }

  /// nil: there was just nothing to hear in this piece. The numbers are not in Apple's documentation; anything unknown counts as failed.
  nonisolated private static func reason(_ e: NSError) -> Fail? {
    switch (e.domain, e.code) {
    case ("kAFAssistantErrorDomain", 1110): return nil
    case ("kLSRErrorDomain", 102), ("kLSRErrorDomain", 201): return Fail("lang", "language pack missing") // 201: dictation is off
    default: return Fail("failed", "That didn’t work")
    }
  }
}
