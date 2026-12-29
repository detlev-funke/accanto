import AVFoundation
import Speech

/// Sprachnachrichten in Text, mit der Erkennung von iOS, und nur dort, wo sie auf dem iPhone selbst läuft. Ohne diese Zusage geht der Ton gar nicht erst hinaus.
@MainActor final class Dictation {
  @MainActor protocol Events: AnyObject { func speech(_ job: String, _ text: String) }
  private static let silent = 30.0, waiting = 2 * Pieces.most

  private weak var events: Events?
  private var wanted: String? // Auftrag, der gerade laufen soll
  private var run: Run?

  init(events: Events) { self.events = events }

  private static func recognizer(_ lang: String) -> SFSpeechRecognizer? {
    guard let r = SFSpeechRecognizer(locale: Locale(identifier: lang)), r.supportsOnDeviceRecognition else { return nil }
    return r
  }
  /// Die Sprachen, die dieses iPhone ohne Netz versteht; leer, wenn es das gar nicht kann.
  func info(_ wishes: [String]) -> [String] {
    let known = Set(SFSpeechRecognizer.supportedLocales().map { $0.identifier.replacingOccurrences(of: "_", with: "-") })
    return wishes.filter { known.contains($0) && Self.recognizer($0) != nil }
  }

  /// Fragt beim ersten Mal nach dem Recht. Währenddessen kann der Auftrag schon wieder abgesagt sein.
  func start(_ job: String, _ lang: String, _ then: @escaping Answer<Void>) {
    stop(nil); wanted = job
    SFSpeechRecognizer.requestAuthorization { @Sendable status in // auf irgendeinem Thread
      Task { @MainActor in self.begin(job, lang, status == .authorized, then) }
    }
  }
  private func begin(_ job: String, _ lang: String, _ allowed: Bool, _ then: Answer<Void>) {
    if wanted != job { return then(.failure(Self.stopped)) }
    if !allowed { return then(.failure(Fail("denied", "Accanto can’t use speech recognition right now. Allow it in your phone’s settings."))) }
    guard let r = Self.recognizer(lang) else { return then(.failure(Fail("lang", "language pack missing"))) }
    run = Run(r) { [weak self] in self?.events?.speech(job, $0) }
    then(.success(()))
  }
  private static let stopped = Fail("stopped", "cancelled")
  private func known(_ job: String) throws -> Run { if let run, wanted == job { return run }; throw Self.stopped }
  /// Bestätigt erst, wenn wieder Platz ist.
  func feed(_ job: String, _ pcm: Data, _ then: @escaping Answer<Void>) throws { try known(job).feed(pcm, then) }
  func end(_ job: String, _ then: @escaping Answer<String>) throws { try known(job).end(then) }
  /// - Parameter job: nil: was auch immer gerade läuft
  func stop(_ job: String?) {
    if job != nil, job != wanted { return }
    wanted = nil; run?.fail(Self.stopped); run = nil
  }

  /// Eine Aufnahme, Stück für Stück.
  @MainActor private final class Run {
    private let recognizer: SFSpeechRecognizer, tell: (String) -> Void
    private var pieces = Pieces(), heard = Heard(), last = false, over: Fail?
    private var piece: [Int16] = [], tries = 0, turn = 0 // turn: Rückrufe früherer Aufgaben verfallen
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
    /// iOS meldet sich manchmal gar nicht.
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
      task = recognizer.recognitionTask(with: request) { @Sendable [weak self] result, error in // auf der Haupt-Warteschlange, siehe SFSpeechRecognizer.queue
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
    /// Einmal darf ein Stück schiefgehen: Im Hintergrund hält iOS die App an und beendet die Erkennung.
    private func broken(_ e: Fail) {
      if e.code == "lang" || tries > 0 { return fail(e) }
      tries += 1; heard.again(); listen()
    }
  }

  /// nil: In diesem Stück war nur nichts zu hören. Die Nummern stehen nicht in Apples Dokumentation; was unbekannt ist, gilt als gescheitert.
  nonisolated private static func reason(_ e: NSError) -> Fail? {
    switch (e.domain, e.code) {
    case ("kAFAssistantErrorDomain", 1110): return nil
    case ("kLSRErrorDomain", 102), ("kLSRErrorDomain", 201): return Fail("lang", "language pack missing") // 201: Diktierfunktion aus
    default: return Fail("failed", "That didn’t work")
    }
  }
}
