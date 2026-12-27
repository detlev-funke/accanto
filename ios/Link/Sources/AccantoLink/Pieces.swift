/// Schneidet eine lange Aufnahme in Stücke, die eine Erkennung am Stück schafft, möglichst in einer Sprechpause. 16 kHz mono.
struct Pieces {
  static let rate = 16_000, most = 55 * rate, search = 12 * rate, window = rate / 5 // Apple nennt eine Minute als Grenze
  private(set) var rest: [Int16] = []

  mutating func add(_ samples: [Int16]) { rest += samples }
  /// Das nächste Stück; nil, wenn dafür noch zu wenig da ist. `last`: Es kommt nichts mehr.
  mutating func next(last: Bool) -> [Int16]? {
    if rest.count <= Self.most { if !last || rest.isEmpty { return nil }; defer { rest = [] }; return rest }
    let cut = Self.quietest(rest[(Self.most - Self.search)..<Self.most])
    defer { rest.removeFirst(cut) }
    return Array(rest[..<cut])
  }
  /// Mitte des leisesten Fensters
  static func quietest(_ s: ArraySlice<Int16>) -> Int {
    var best = Int.max, at = s.endIndex
    for i in stride(from: s.startIndex, through: s.endIndex - window, by: window / 2) {
      let loud = s[i ..< i + window].reduce(0) { $0 + abs(Int($1)) }
      if loud < best { best = loud; at = i + window / 2 }
    }
    return at
  }
}

/// Setzt Zwischenergebnisse zusammen. Die Erkennung auf dem Gerät fängt nach einer Sprechpause manchmal von vorn an und vergisst, was vorher war.
struct Heard {
  private var done = "", before: [Substring] = [], now: [Substring] = [], ended = false
  var text: String { ([done] + (before + now).map(String.init)).filter { !$0.isEmpty }.joined(separator: " ") }

  /// - Parameter end: Die Erkennung hält den Satz für beendet.
  mutating func hear(_ text: String, end: Bool = false) {
    let new = text.split(whereSeparator: \.isWhitespace)
    if new.isEmpty { ended = ended || end; return }
    if !before.isEmpty, new.count >= before.count, Self.same(new, before, 3) { before = [] } // doch alles auf einmal
    else if !now.isEmpty, ended ? !Self.same(new, now, 1) || new.count < now.count : new.count * 2 <= now.count { before += now }
    now = new; ended = end
  }
  /// Das Stück ist fertig, das nächste beginnt von vorn.
  mutating func settle() { done = text; before = []; now = []; ended = false }
  /// Dasselbe Stück noch einmal
  mutating func again() { before = []; now = []; ended = false }

  private static func same(_ a: [Substring], _ b: [Substring], _ n: Int) -> Bool {
    func plain(_ x: [Substring]) -> [String] { x.prefix(n).map { $0.lowercased().filter(\.isLetter) } }
    return plain(a) == plain(b)
  }
}
