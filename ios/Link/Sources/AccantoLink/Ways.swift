/// Which recognition turns a voice message into text on the iPhone. All of them run on the device itself.
/// fine: for conversation, from iOS 26 and not on every iPhone; plain: the one of dictation, as a pack that apps may download (from iOS 26); old: the same one through the interface before that, with the packs of the keyboard.
struct Ways: Equatable {
  enum Model: Equatable { case fine, plain }
  enum Pack: Equatable { case none, missing, loading, ready }
  var fine = Pack.none, plain = Pack.none, old = false

  /// Packs that are there, the best first. If one fails, the next has its turn, and the old one is always the last.
  var order: [Model] { (fine == .ready ? [.fine] : []) + (plain == .ready ? [.plain] : []) }
  /// What a tap on “Download language pack” brings; nil: nothing more than there is.
  var load: Model? { fine != .none ? (fine == .ready ? nil : .fine) : plain == .missing || plain == .loading ? .plain : nil }
  /// For the page: “ready”, “loading”, “missing”; nil: not this language. Without a pack, the old one goes on working.
  var state: String? {
    if old || !order.isEmpty { return "ready" }
    return load.map { ($0 == .fine ? fine : plain) == .loading ? "loading" : "missing" }
  }
  /// It works already, but there is something better to download.
  var better: Bool { state == "ready" && fine == .missing }

  /// The one of the known languages that fits the wish (both BCP 47): exactly, otherwise another region of it, preferably one that is there. Chinese is written differently elsewhere, so only exactly.
  static func match(_ wish: String, _ known: [String], there: [String] = []) -> String? {
    if known.contains(wish) { return wish }
    let base = wish.prefix { $0 != "-" }, near = known.filter { $0.prefix { $0 != "-" } == base }
    return base == "zh" ? nil : near.first(where: there.contains) ?? near.first
  }
}

/// Puts the phrases of the recognition together. Each comes once or several times, better every time, until it is final; the times (in seconds) tell which ones belong together.
struct Phrases {
  private var done = "", open: [(from: Double, to: Double, text: String)] = []
  var text: String { open.reduce(done) { Self.join($0, $1.text) } }

  mutating func hear(_ text: String, from: Double, to: Double, final: Bool) {
    if final {
      open.removeAll { $0.from < to } // the phrases are sent in order: nothing before it will change any more
      done = Self.join(done, text)
    } else {
      open.removeAll { $0.from < to && $0.to > from || $0.from == from }
      open.insert((from, to, text), at: open.firstIndex { $0.from > from } ?? open.endIndex)
    }
  }
  /// Some phrases bring their space along, others do not; Chinese, Japanese and Thai need none.
  static func join(_ a: String, _ b: String) -> String {
    guard let last = a.last, let first = b.first else { return a + b }
    let tight = last.isWhitespace || first.isWhitespace || ".,;:!?…)”’".contains(first) || Self.dense(last) || Self.dense(first)
    return a + (tight ? "" : " ") + b
  }
  private static func dense(_ c: Character) -> Bool { c.unicodeScalars.first.map { (0x0E00 ... 0x0E7F).contains($0.value) || (0x3000 ... 0x9FFF).contains($0.value) || (0xFF00 ... 0xFFEF).contains($0.value) } ?? false }
}
