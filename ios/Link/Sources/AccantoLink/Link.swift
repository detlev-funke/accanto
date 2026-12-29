/// A connection: turns losable packets into an ordered, acknowledged stream of frames.
/// Knows no CoreBluetooth and no threads: all calls come from the same thread. Speaks the same as android/java/org/accanto/link/Link.java;
/// android/test/funkformat.txt pins this down byte for byte.
///
/// The stream consists of frames [length:4][data]. DATA packets carry their position in the stream, so loss, duplication,
/// reordering, truncation and a change of path in the middle of a frame are harmless: the receiver acknowledges up to where
/// it has everything without gaps, the sender resumes from there.
final class Link {
  static let maxFrame = 256 * 1024, maxWaiting: Int64 = 4 * 1024 * 1024, maxFrames = 256, minPacket = 20
  static let HELLO: UInt8 = 1, DATA: UInt8 = 2, ACK: UInt8 = 3, NAK: UInt8 = 4, PING: UInt8 = 5, PONG: UInt8 = 6, WANT: UInt8 = 7, BYE: UInt8 = 8, JOIN: UInt8 = 9, SLOW: UInt8 = 10
  static let version: UInt8 = 1, dataHead = 5, heavyAt: Int64 = 8 * 1024, framesPerSecond = 1000
  static let window: Int64 = 8 * 1024, fastWindow: Int64 = 64 * 1024 // in flight unacknowledged; the receiver acknowledges every quarter
  static let pingAfter: Int64 = 8_000, deadAfter: Int64 = 25_000, helloEvery: Int64 = 2_000, resendAfter: Int64 = 1_500

  /// Without any acknowledgement: how long the fast path still counts as alive, and how long the base path. Radio can go silent in one direction without notice.
  static let fastStall: Int64 = 2_000, stall: Int64 = 3_500 // enough for two retries
  static let probeTime: Int64 = 1_500

  protocol Owner: AnyObject {
    func up()
    func frame(_ data: Bytes)
    /// Exactly once, even if `up` never came.
    func closed(_ reason: String)
    /// A lot to send (true) or everything acknowledged (false).
    func load(_ heavy: Bool)
  }
  /// nil = arrived completely
  typealias Done = (_ error: String?) -> Void

  private struct Out {
    let data: Bytes, start: Int64, done: Done
    var end: Int64 { start + 4 + Int64(data.count) }
  }

  let out: Bool
  private weak var owner: Owner?
  private let clock: Clock
  private let hello: Bytes
  private var peerHello: Bytes?
  private let base: Transport
  private var fast: Transport?
  private(set) var isUp = false, isClosed = false
  /// Ended because no answer came any more: the other side does not know about it.
  private(set) var silent = false
  private var pumping = false, bye = false, heavy = false

  // Sending: una ≤ next ≤ end, sent = furthest position ever sent. Not private, so that the tests can check the overflow.
  private var queue: [Out] = []
  var una: Int64 = 0, next: Int64 = 0, sent: Int64 = 0, end: Int64 = 0
  private var progressAt: Int64 = 0, movedAt: Int64 = 0
  // Receiving
  var got: Int64 = 0
  private var head: Bytes = [], need = -1, body: Bytes = []
  private var unacked = 0, frames = 0, nakFor: Int64 = -1, nakAt: Int64 = 0, frameSecond: Int64 = 0

  private var heardAt: Int64, pingAt: Int64 = 0, helloAt: Int64, probeUntil: Int64 = 0
  private var helloDue: Bool, ackDue = false, nakDue = false, pingDue = false, pongDue = false, wantDue = false, slowDue = false

  /// - Parameters:
  ///   - nonce: 8 random bytes
  ///   - psm: L2CAP channel on which we accept, 0 = none
  init(out: Bool, nonce: Bytes, psm: UInt16, base: Transport, owner: Owner, clock: @escaping Clock) {
    precondition(nonce.count == 8, "nonce needs 8 bytes")
    self.out = out; self.base = base; self.owner = owner; self.clock = clock
    hello = [Link.HELLO, Link.version] + nonce + [UInt8(psm >> 8), UInt8(psm & 255)]
    heardAt = clock(); helloAt = heardAt
    helloDue = out
  }

  /// Starts the greeting (only needed on the dialling side).
  func start() { pump() }

  var isFast: Bool { fast != nil }
  var idle: Bool { queue.isEmpty }
  /// Waiting for an answer: call `tick` more often then.
  var waiting: Bool { !isUp || !queue.isEmpty || probeUntil > 0 }
  var peerPsm: UInt16 { peerHello.map { UInt16($0[10]) << 8 | UInt16($0[11]) } ?? 0 }

  /// First packet on the fast path: proves which connection it belongs to.
  func join() -> Bytes { [Link.JOIN] + (peerHello?[2..<10] ?? []) }
  func joined(by p: Bytes) -> Bool { isUp && p.count == 9 && p[0] == Link.JOIN && p[1...] == hello[2..<10] }
  /// The same greeting again? Otherwise the other side has started over.
  func greeted(by p: Bytes) -> Bool { peerHello == nil || peerHello! == Bytes(p.prefix(12)) }

  // MARK: Sending

  func send(_ data: Bytes, _ done: @escaping Done) {
    if isClosed { return done("connection closed") }
    if data.isEmpty || data.count > Link.maxFrame { return done("frame is empty or too large") }
    if queue.count >= Link.maxFrames || end - una + Int64(data.count) > Link.maxWaiting { return done("too many frames waiting") }
    let o = Out(data: data, start: end, done: done)
    if queue.isEmpty { movedAt = clock() }
    queue.append(o); end = o.end
    if !heavy, end - una >= Link.heavyAt { heavy = true; if !out, fast == nil { wantDue = true }; owner?.load(true) }
    pump()
  }

  /// The network has changed: some phones then go silent in one direction without anyone reporting it. If nobody answers within `probeTime`, it is over.
  func probe() {
    if !isUp || isClosed || probeUntil > 0 { return }
    probeUntil = clock() + Link.probeTime; pingDue = true
    pump()
  }

  /// The path is free for the next packet.
  func sent(_ t: Transport) { t.free = true; pump() }

  /// Only large items take the fast path. Everything else stays on the base path, because the fast one can be dead unnoticed.
  private var rushing: Bool { heavy && fast != nil }

  private func pump() {
    if pumping { return }
    pumping = true
    defer { pumping = false }
    while true {
      var way = base, p = base.free ? control() : nil
      if p == nil {
        if rushing, let fast { way = fast }
        if way.free { p = data(way) }
      }
      guard let p else { return }
      way.free = false; way.since = clock()
      way.send(p)
    }
  }

  private func control() -> Bytes? {
    if bye { bye = false; return [Link.BYE] }
    if isClosed { return nil }
    if helloDue { helloDue = false; helloAt = clock(); return hello }
    if !isUp { return nil }
    if slowDue { slowDue = false; return [Link.SLOW] }
    if nakDue || ackDue { let type = nakDue ? Link.NAK : Link.ACK; nakDue = false; ackDue = false; unacked = 0; return Link.numbered(type, got) }
    if pongDue { pongDue = false; return [Link.PONG] }
    if pingDue { pingDue = false; return [Link.PING] }
    if wantDue { wantDue = false; return [Link.WANT] }
    return nil
  }

  private func data(_ t: Transport) -> Bytes? {
    if !isUp || isClosed { return nil }
    let n = Int(min(min(end, una + (t.fast ? Link.fastWindow : Link.window)) - next, Int64(max(t.max, Link.minPacket) - Link.dataHead)))
    if n <= 0 { return nil }
    if next == una { progressAt = clock() }
    var p = Link.numbered(Link.DATA, next)
    let size = Link.dataHead + n
    p.reserveCapacity(size)
    for o in queue where next >= o.start && next < o.end {
      while p.count < size, next < o.start + 4 { p.append(UInt8(truncatingIfNeeded: o.data.count >> (24 - 8 * Int(next - o.start)))); next += 1 }
      if p.count == size { break }
      let from = Int(next - o.start - 4), len = min(size - p.count, o.data.count - from)
      p += o.data[from ..< from + len]
      next += Int64(len)
      if p.count == size { break }
    }
    sent = max(sent, next)
    return p
  }

  private static func numbered(_ type: UInt8, _ pos: Int64) -> Bytes { [type] + [24, 16, 8, 0].map { UInt8(truncatingIfNeeded: pos >> $0) } }

  /// Full position from its lower 32 bits, calculated from a nearby known position.
  private static func near(_ base: Int64, _ p: Bytes) -> Int64 {
    let low = p[1...4].reduce(UInt32(0)) { $0 << 8 | UInt32($1) }
    return base + Int64(Int32(bitPattern: low &- UInt32(truncatingIfNeeded: base)))
  }

  // MARK: Receiving

  func receive(_ t: Transport, _ p: Bytes) {
    guard !isClosed, let type = p.first else { return }
    let now = clock()
    heardAt = now
    switch type {
    case Link.HELLO: greet(p)
    case Link.BYE: return close("other side hung up", polite: false)
    case Link.PING: pongDue = true
    case Link.PONG: probeUntil = 0
    case Link.WANT: if isUp, out { owner?.load(true) }
    case Link.SLOW: if isUp, fast != nil { slow(tell: false) }
    case Link.DATA: if isUp, p.count > Link.dataHead { data(t, p, now) }
    case Link.ACK, Link.NAK: if isUp, p.count >= Link.dataHead { acked(Link.near(una, p), gap: type == Link.NAK, now) }
    default: break // anything unknown comes from newer versions
    }
    if !isClosed { pump() }
  }

  private func greet(_ p: Bytes) {
    if p.count < 12 || Int8(bitPattern: p[1]) < 1 { return close("other side speaks another version", polite: true) }
    if !greeted(by: p) { return close("other side started over", polite: false) }
    if !out { helloDue = true }
    if isUp { return }
    peerHello = Bytes(p.prefix(12))
    isUp = true; movedAt = clock()
    if !out { pump() } // greet back first, then data
    owner?.up()
  }

  private func data(_ t: Transport, _ p: Bytes, _ now: Int64) {
    let pos = Link.near(got, p), len = p.count - Link.dataHead
    if pos > got { // gap: report once, again only after a while
      if nakFor != got || now - nakAt > 1500 { nakFor = got; nakAt = now; nakDue = true }
      return
    }
    if got - pos >= Int64(len) { ackDue = true; return } // already here: our acknowledgement was probably lost
    let skip = Int(got - pos)
    unacked += len - skip
    got += Int64(len - skip)
    if unacked >= Int(t.fast ? Link.fastWindow : Link.window) / 4 { ackDue = true }
    feed(p, Link.dataHead + skip, now)
  }

  private func feed(_ p: Bytes, _ from: Int, _ now: Int64) {
    var i = from
    while i < p.count, !isClosed {
      if need < 0 {
        head.append(p[i]); i += 1
        if head.count < 4 { continue }
        need = head.reduce(0) { $0 << 8 | Int($1) } // 64 bits, so never negative
        head.removeAll(keepingCapacity: true)
        if need < 1 || need > Link.maxFrame { return close("other side sends invalid frames", polite: true) }
        body = [] // memory only grows with what really arrives
        continue
      }
      let n = min(p.count - i, need - body.count)
      body += p[i ..< i + n]
      i += n
      if body.count < need { continue }
      let whole = body
      body = []; need = -1; ackDue = true
      if now - frameSecond >= 1000 { frameSecond = now; frames = 0 }
      frames += 1
      if frames > Link.framesPerSecond { return close("other side sends too many frames", polite: true) }
      owner?.frame(whole)
    }
  }

  private func acked(_ pos: Int64, gap: Bool, _ now: Int64) {
    if pos < una || pos > sent { return } // outdated or made up
    if pos > una { una = pos; progressAt = now; movedAt = now; probeUntil = 0; next = max(next, una) }
    if gap { next = una }
    while let o = queue.first, o.end <= una { queue.removeFirst(); o.done(nil) }
    if heavy, queue.isEmpty, !isClosed { heavy = false; owner?.load(false) }
  }

  // MARK: Paths and time

  /// Fast path is up: from now on large items go over it.
  func attachFast(_ t: Transport) { if isClosed { return }; fast = t; movedAt = clock(); pump() }

  /// A path is gone. The fast one is replaceable, the base path is not.
  func detach(_ t: Transport) {
    if isClosed { return }
    if t === fast { slow(tell: true) } else if t === base { close("connection was lost", polite: false) }
  }

  /// Back to the base path.
  /// - Parameter tell: let the other side know, it may not notice otherwise
  private func slow(tell: Bool) {
    let old = fast
    fast = nil; next = una; movedAt = clock(); slowDue = tell
    old?.drop()
    pump()
  }

  /// Call about every second, every half second while `waiting` is true.
  func tick() {
    if isClosed { return }
    let now = clock()
    if now - heardAt > Link.deadAfter { return fade("other side no longer answers") }
    if probeUntil > 0, now >= probeUntil { return fade("connection has gone silent") }
    if let f = fast, (!f.free && now - f.since >= Link.fastStall) || (rushing && now - movedAt >= Link.fastStall) { return slow(tell: true) }
    if !base.free, now - base.since >= Link.stall { silent = true; return detach(base) }
    if isUp, !rushing, !queue.isEmpty, now - movedAt >= Link.stall { return fade("nothing arrives any more") }
    if unacked > 0 { ackDue = true } // acknowledge partial data too, so that progress is visible over there
    if !isUp { if out, now - helloAt >= Link.helloEvery { helloDue = true } } else {
      if now - heardAt >= Link.pingAfter, now - pingAt >= Link.pingAfter / 2 { pingAt = now; pingDue = true }
      if next > una, now - progressAt >= Link.resendAfter { next = una; progressAt = now }
    }
    pump()
  }

  private func fade(_ reason: String) { silent = true; close(reason, polite: true) }

  /// - Parameter polite: still let the other side know; the path stays open a moment for that
  func close(_ reason: String, polite: Bool) {
    if isClosed { return }
    isClosed = true; body = []
    while !queue.isEmpty { queue.removeFirst().done(reason) }
    if polite { bye = true; pump() }
    owner?.closed(reason)
  }
}
