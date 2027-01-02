import NaturalLanguage
import UIKit
import WebKit

/// window.accantoNative.call(id, method, args) in, window.accantoEvent(json) out. Counterpart: src/platform/native.js
@MainActor final class Bridge: NSObject, WKScriptMessageHandler, Radio.Events, Place.Events, Dictation.Events, Earpiece.Events {
  static let name = "accanto"
  /// Runs before the page; `qr` tells it that the native shell can scan codes (Safari has no BarcodeDetector).
  static let script = "window.accantoNative = { call: (id, method, args) => webkit.messageHandlers.\(name).postMessage([id, method, args]), qr: true };"
  private static let maxWaiting = 200, maxFlight = 4 * 1024 * 1024, stalledAfter: Int64 = 15_000

  /// Reply to a call; belongs to exactly one loaded page.
  @MainActor struct Reply {
    fileprivate let bridge: Bridge, id: String, page: Int
    func ok(_ value: [String: Any]? = nil) { send(["t": "result", "id": id, "ok": true, "value": value ?? NSNull()]) }
    func fail(_ code: String, _ message: String) { send(["t": "result", "id": id, "ok": false, "error": message, "code": code]) }
    func fail(_ e: Error) { let f = e as? Fail ?? Fail("failed", "That didn’t work"); fail(f.code, f.message) }
    /// Wraps the result as {key: …}.
    func answer<T>(_ key: String, _ r: Result<T, Fail>) { switch r { case .success(let v): ok([key: v]); case .failure(let e): fail(e) } }
    func done(_ r: Result<Void, Fail>) { switch r { case .success: ok(); case .failure(let e): fail(e) } }
    private func send(_ o: [String: Any]) { if page == bridge.page { bridge.run(o) } }
  }

  private unowned let shell: Shell
  private var waiting: [[String: Any]] = []
  private var page = 0 // counts loaded pages: replies to an earlier one are dropped
  private var ready = false
  private var flight: [(size: Int, at: Int64)] = [] // handed over, but not yet accepted by the page

  init(_ shell: Shell) { self.shell = shell }

  // MARK: Events

  private func run(_ o: [String: Any]) {
    guard let web = shell.web, let json = try? JSONSerialization.data(withJSONObject: o), let text = String(data: json, encoding: .utf8) else { return }
    let mine = page
    flight.append((text.utf8.count, shell.radio.awake))
    web.callAsyncJavaScript("window.accantoEvent?.(e); return true", arguments: ["e": text], in: nil, in: .page) { [weak self] _ in
      if let self, mine == self.page, !self.flight.isEmpty { self.flight.removeFirst() }
    }
  }
  /// - Parameter keep: hold until the page is ready?
  private func emit(_ o: [String: Any], keep: Bool = false) {
    if ready { return run(o) }
    if !keep { return }
    if waiting.count >= Self.maxWaiting { waiting.removeFirst() }
    waiting.append(o)
  }
  func open(_ path: String) { emit(["t": "open", "path": path], keep: true) }
  func visible(_ on: Bool) { emit(["t": "visible", "on": on], keep: true) }
  func radio(_ state: String) { emit(["t": "radio", "state": state], keep: true) }
  // Connections belong to the page that opened them: a new one has no use for them
  func seen(_ id: String, _ rssi: Int?) { emit(["t": "seen", "id": id, "rssi": rssi ?? NSNull()]) }
  func link(_ link: Int, _ id: String?, _ out: Bool) { emit(["t": "link", "link": link, "id": id ?? NSNull(), "out": out]) }
  func data(_ link: Int, _ data: Bytes) {
    if flight.reduce(0, { $0 + $1.size }) > Self.maxFlight { return shell.radio.close(link) }
    emit(["t": "data", "link": link, "data": Data(data).base64EncodedString()])
  }
  func closed(_ link: Int, silent: Bool) { emit(["t": "closed", "link": link, "silent": silent]) }
  func place(_ lat: Double, _ lon: Double, _ acc: Double, _ at: Int64) { emit(["t": "place", "lat": lat, "lon": lon, "acc": acc, "at": at]) }
  func heading(_ deg: Double) { emit(["t": "heading", "deg": deg]) }
  func near(_ on: Bool) { emit(["t": "near", "on": on]) }
  func ear(_ job: String, played: Bool, at: Double) { emit(["t": "ear", "job": job, "played": played, "at": at]) }
  func speech(_ job: String, _ text: String?, _ at: Double?) { emit(["t": "speech", "job": job, "text": text ?? NSNull(), "at": at ?? NSNull()]) }
  func speechLoad(_ percent: Int) { emit(["t": "speechLoad", "percent": percent]) }

  var stalled: Bool { flight.first.map { shell.radio.awake - $0.at > Self.stalledAfter } ?? false }

  /// The page is being (re)loaded.
  func newPage() { page += 1; flight = []; shell.place.stop(); shell.dictation.stop(nil); shell.quietTongue(); shell.earpiece.off(); if ready { ready = false; shell.radio.stop() } }

  private func ready(_ r: Reply) {
    if ready { ready = false; shell.radio.stop() } // called twice: start over
    shell.radio.settled { state in
      if r.page != self.page { return }
      r.ok(["version": Shell.version, "sdk": ProcessInfo.processInfo.operatingSystemVersion.majorVersion, "radio": state])
      self.ready = true
      let w = self.waiting
      self.waiting = []
      w.forEach(self.run)
      self.visible(self.shell.isVisible)
    }
  }

  // MARK: Calls

  func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame, WebFiles.ours(message.frameInfo.securityOrigin), let call = message.body as? [String], call.count == 3 else { return }
    let r = Reply(bridge: self, id: call[0], page: page), method = call[1]
    guard let args = call[2].isEmpty ? [:] : (try? JSONSerialization.jsonObject(with: Data(call[2].utf8))) as? [String: Any] else { return r.fail(Self.broken(method)) }
    do { try run(method, Args(method, args), r) } catch { r.fail(error) }
  }
  private static func broken(_ method: String) -> Fail { Fail("args", "malformed call: \(method)") }

  @MainActor private struct Args {
    let method: String, all: [String: Any]
    init(_ method: String, _ all: [String: Any]) { self.method = method; self.all = all }
    func need<T>(_ key: String) throws -> T { if let v = all[key] as? T { return v }; throw Bridge.broken(method) }
    func text(_ key: String) -> String { all[key] as? String ?? "" }
    func data() throws -> Data { if let d = Data(base64Encoded: try need("data") as String, options: .ignoreUnknownCharacters) { return d }; throw Bridge.broken(method) }
    func radioId() throws -> String {
      let id = (try need("id") as String).lowercased()
      if !Beacon.valid(id) { throw Fail("args", "id must be 12 hex digits") }
      return id
    }
  }

  /// The keychain can block, so not on the main thread, but in order.
  private static let line = DispatchQueue(label: "accanto.schluessel")
  private func keys(_ r: Reply, _ work: @escaping @Sendable () throws -> [String: String]) {
    Self.line.async { let result = Result { try work() }; Task { @MainActor in switch result { case .success(let v): r.ok(v); case .failure(let e): r.fail(e) } } }
  }

  /// Which language is this? The iPhone finds out by itself.
  private static func language(_ text: String) -> [String: Any]? {
    let r = NLLanguageRecognizer(); r.processString(text)
    return r.languageHypotheses(withMaximum: 1).first.map { ["lang": $0.key.rawValue, "sure": $0.value] }
  }

  private var parts: [String: Data] = [:] // files currently arriving
  private func run(_ method: String, _ a: Args, _ r: Reply) throws {
    let radio: Radio = shell.radio
    switch method {
    case "ready": parts = [:]; ready(r)
    case "radio.permit": radio.permit { r.ok(["radio": $0, "blocked": $1]) }
    case "radio.start": r.ok(["radio": radio.start(try a.radioId())])
    case "radio.rotate": r.ok(["radio": try radio.rotate(try a.radioId())])
    case "radio.stop": radio.stop(); r.ok()
    case "radio.connect": radio.connect(try a.radioId()) { r.answer("link", $0) }
    case "radio.send":
      radio.send(try a.need("link"), Bytes(try a.data())) { switch $0 { case .success: r.ok(); case .failure(let e): r.fail(e) } }
    case "radio.close": radio.close(try a.need("link")); r.ok()
    case "place.start": shell.place.start(rough: a.all["rough"] as? Bool ?? false, pace: a.all["pace"] as? Int ?? 0) { switch $0 { case .success(let p): r.ok(["ok": p.ok, "blocked": p.blocked]); case .failure(let e): r.fail(e) } }
    case "place.stop": shell.place.stop(); r.ok()
    case "speech.info":
      let langs: [String] = try a.need("langs")
      Task { r.ok(await shell.dictation.info(langs)) }
    case "speech.load":
      let lang: String = try a.need("lang")
      Task { do { r.ok(["state": try await shell.dictation.load(lang)]) } catch { r.fail(error) } }
    case "speech.start": shell.dictation.start(try a.need("job"), try a.need("lang")) { r.answer("paced", $0) }
    case "speech.feed": try shell.dictation.feed(try a.need("job"), try a.data()) { r.done($0) }
    case "speech.end": try shell.dictation.end(try a.need("job")) { r.answer("text", $0) }
    case "speech.stop": shell.dictation.stop(try a.need("job")); r.ok()
    case "translate.info":
      let to: String = try a.need("to")
      if #available(iOS 18, *) { Task { r.ok(await shell.tongue.info(to)) } } else { r.ok() }
    case "translate.detect": r.ok(Self.language(try a.need("text")))
    case "translate.run":
      guard #available(iOS 18, *) else { throw Fail("failed", "not available on this device") }
      try shell.tongue.run(try a.need("job"), from: try a.need("from"), to: try a.need("to"), try a.need("texts")) { r.answer("texts", $0) }
    case "translate.stop": if #available(iOS 18, *) { shell.tongue.stop(try a.need("job")) }; r.ok()
    case "ear.watch": shell.earpiece.watch(try a.need("on")); r.ok()
    case "ear.start": try shell.earpiece.start(try a.need("job"), speed: a.all["speed"] as? Double ?? 1); r.ok()
    case "ear.feed": try shell.earpiece.feed(try a.need("job"), try a.data(), last: a.all["last"] as? Bool ?? false); r.ok()
    case "ear.stop": r.ok(["at": shell.earpiece.stop(try a.need("job"))])
    case "gallery.part": // Pictures come in pieces, otherwise the page would freeze for that long
      let job: String = try a.need("job"), all = (parts[job] ?? Data()) + (try a.data())
      if all.count > Gallery.maxRead { parts[job] = nil; throw Fail("size", "The file is too large.") }
      parts[job] = all; r.ok()
    case "gallery.save":
      guard let data = parts.removeValue(forKey: try a.need("job")) else { throw Fail("args", "nothing received of this file") }
      let name = a.text("name"), mime = a.text("mime")
      Task { do { r.ok(["uri": try await Gallery.save(name, mime, data)]) } catch { r.fail(error) } }
    case "copy.image":
      guard let data = parts.removeValue(forKey: try a.need("job")), let image = UIImage(data: data) else { throw Fail("args", "not a photo") }
      if a.text("mime") == "image/gif" { UIPasteboard.general.setData(data, forPasteboardType: "com.compuserve.gif") } else { UIPasteboard.general.image = image }
      r.ok()
    case "qr.scan": shell.scan { switch $0 { case .success(let text): r.ok(["text": text ?? NSNull()]); case .failure(let e): r.fail(e) } }
    case "qr.stop": shell.endScan(); r.ok()
    case "share": shell.share(try a.need("text")); r.ok()
    case "share.files":
      let list: [[String: Any]] = try a.need("files")
      let files = try list.map { x in
        guard let job = x["job"] as? String, let data = parts.removeValue(forKey: job) else { throw Fail("args", "nothing received of this file") }
        return (name: x["name"] as? String ?? "", data: data)
      }
      try shell.share(files, a.text("text")); r.ok()
    case "open.file":
      guard let data = parts.removeValue(forKey: try a.need("job")) else { throw Fail("args", "nothing received of this file") }
      try shell.show(a.text("name"), data); r.ok()
    case "settings": if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) }; r.ok()
    case "notify.permit": Task { let p = await Notes.permit(); r.ok(["granted": p.granted, "blocked": p.blocked]) }
    case "notify":
      let tag: String = try a.need("tag")
      Task { r.ok(["shown": await Notes.show(tag, a.text("title"), a.text("text"), a.text("path"), still: a.all["still"] as? Bool ?? false, silent: a.all["silent"] as? Bool ?? false)]) }
    case "call":
      let on: Bool = try a.need("on")
      if on { shell.earpiece.cut() }
      UIApplication.shared.isIdleTimerDisabled = on; r.ok()
    case "due.set":
      let list = (a.all["list"] as? [[String: Any]] ?? []).compactMap { x -> (at: Date, title: String, text: String, path: String)? in
        guard let at = x["at"] as? Double, let title = x["title"] as? String, let text = x["text"] as? String, let path = x["path"] as? String else { return nil }
        return (Date(timeIntervalSince1970: at / 1000), title, text, path)
      }
      Task { await Notes.later(list); r.ok(["exact": true]) }
    case "notify.clear": Notes.clear(a.text("tag")); r.ok()
    case "look":
      guard let look = Look(rawValue: try a.need("mode")) else { throw Fail("args", "unknown look") }
      Look.current = look; r.ok()
    case "symbol":
      // iOS shows a prompt on every switch, so only when something changes
      let id: String = try a.need("id"), name = id == "pflaume" ? nil : "AppIcon-\(id)", app = UIApplication.shared
      if app.alternateIconName == name || !app.supportsAlternateIcons { return r.ok() }
      Task { do { try await app.setAlternateIconName(name); r.ok() } catch { r.fail(error) } }
    case "lock.able": r.ok(["able": Unlock.able])
    case "lock.ask": let title: String = try a.need("title"); Task { do { r.ok(["ok": try await Unlock.ask(title)]) } catch { r.fail(error) } }
    case "lock.cover": Unlock.cover = try a.need("on"); r.ok()
    case "safe.seal": let text: String = try a.need("text"); keys(r) { ["sealed": try Safe.seal(text)] }
    case "safe.open": let sealed: String = try a.need("sealed"); keys(r) { ["text": try Safe.open(sealed)] }
    case "safe.forget": keys(r) { try Safe.forget(); return [:] }
    case "background": radio.keep = try a.need("on"); r.ok()
    default: throw Fail("unknown", "unknown call: \(method)")
    }
  }
}
