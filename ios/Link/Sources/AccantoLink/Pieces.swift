/// Cuts a long recording into pieces that a recognition can handle in one go, preferably at a pause in speech. 16 kHz mono.
struct Pieces {
  static let rate = 16_000, most = 55 * rate, search = 12 * rate, window = rate / 5 // Apple gives one minute as the limit
  private(set) var rest: [Int16] = []

  mutating func add(_ samples: [Int16]) { rest += samples }
  /// The next piece; nil if there is not enough for it yet. `last`: nothing more is coming.
  mutating func next(last: Bool) -> [Int16]? {
    if rest.count <= Self.most { if !last || rest.isEmpty { return nil }; defer { rest = [] }; return rest }
    let cut = Self.quietest(rest[(Self.most - Self.search)..<Self.most])
    defer { rest.removeFirst(cut) }
    return Array(rest[..<cut])
  }
  /// Middle of the quietest window
  static func quietest(_ s: ArraySlice<Int16>) -> Int {
    var best = Int.max, at = s.endIndex
    for i in stride(from: s.startIndex, through: s.endIndex - window, by: window / 2) {
      let loud = s[i ..< i + window].reduce(0) { $0 + abs(Int($1)) }
      if loud < best { best = loud; at = i + window / 2 }
    }
    return at
  }
}

/// Joins interim results. After a pause in speech, on-device recognition sometimes starts over and forgets what came before.
struct Heard {
  private var done = "", before: [Substring] = [], now: [Substring] = [], ended = false
  var text: String { ([done] + (before + now).map(String.init)).filter { !$0.isEmpty }.joined(separator: " ") }

  /// - Parameter end: the recognition considers the sentence finished.
  mutating func hear(_ text: String, end: Bool = false) {
    let new = text.split(whereSeparator: \.isWhitespace)
    if new.isEmpty { ended = ended || end; return }
    if !before.isEmpty, new.count >= before.count, Self.same(new, before, 3) { before = [] } // everything at once after all
    else if !now.isEmpty, ended ? !Self.same(new, now, 1) || new.count < now.count : new.count * 2 <= now.count { before += now }
    now = new; ended = end
  }
  /// The piece is finished, the next one starts from scratch.
  mutating func settle() { done = text; before = []; now = []; ended = false }
  /// The same piece once more
  mutating func again() { before = []; now = []; ended = false }

  private static func same(_ a: [Substring], _ b: [Substring], _ n: Int) -> Bool {
    func plain(_ x: [Substring]) -> [String] { x.prefix(n).map { $0.lowercased().filter(\.isLetter) } }
    return plain(a) == plain(b)
  }
}
