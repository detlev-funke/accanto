import SwiftUI
import Translation
import UIKit

/// Messages into one's own language, with the translation of iOS. According to Apple it always runs on the iPhone itself. Before iOS 18 apps cannot use it.
@available(iOS 18, *) @MainActor final class Tongue {
  /// iOS hands out a translator only to a SwiftUI view, and only that one may ask whether a language should be downloaded. So there is one that nobody sees.
  @MainActor private final class Order: ObservableObject {
    @Published var pair: TranslationSession.Configuration?
    var work: (@MainActor (TranslationSession) async -> Void)?
  }
  private struct Booth: View {
    @ObservedObject var order: Order
    var body: some View { Color.clear.translationTask(order.pair) { session in await order.work?(session) } }
  }

  private unowned let shell: Shell
  private let order = Order()
  private var booth: UIViewController?
  private var job: String?, then: Answer<[String]>? // the one running now

  init(_ shell: Shell) { self.shell = shell }

  /// The languages that can be translated into `to`; nil if there are none.
  func info(_ to: String) async -> [String: Any]? {
    let known = LanguageAvailability(), target = Locale.Language(identifier: to)
    var langs: [[String: String]] = []
    for l in await known.supportedLanguages {
      switch await known.status(from: l, to: target) {
      case .installed: langs.append(["id": l.minimalIdentifier, "state": "ready"])
      case .supported: langs.append(["id": l.minimalIdentifier, "state": "missing"])
      default: break
      }
    }
    return langs.isEmpty ? nil : ["load": "here", "langs": langs]
  }

  /// If a language is missing, iOS asks whether it may download it.
  func run(_ id: String, from: String, to: String, _ texts: [String], _ then: @escaping Answer<[String]>) throws {
    stop(nil); try open()
    job = id; self.then = then
    let source = Locale.Language(identifier: from), target = Locale.Language(identifier: to)
    order.work = { [weak self] session in
      let result: Result<[String], Fail>
      do { result = .success(try await session.translations(from: texts.map { TranslationSession.Request(sourceText: $0) }).map(\.targetText)) }
      catch { result = .failure(await LanguageAvailability().status(from: source, to: target) == .installed ? Fail("failed", "That didn’t work") : Fail("lang", "language pack missing")) }
      self?.end(id, result)
    }
    // The same pair once more counts as new only after invalidate()
    if order.pair?.source == source, order.pair?.target == target { order.pair?.invalidate() } else { order.pair = .init(source: source, target: target) }
  }
  /// - Parameter id: nil: whatever is running right now
  func stop(_ id: String?) { if let now = job, id == nil || id == now { end(now, .failure(Fail("stopped", "cancelled"))) } }

  private func end(_ id: String, _ result: Result<[String], Fail>) {
    guard job == id else { return }
    let t = then
    job = nil; then = nil; order.work = nil; t?(result)
  }
  private func open() throws {
    guard let window = shell.window else { throw Fail("failed", "That didn’t work") }
    if booth?.parent === window { return }
    let b = UIHostingController(rootView: Booth(order: order))
    b.view.frame = CGRect(x: 0, y: 0, width: 1, height: 1); b.view.backgroundColor = .clear
    b.view.isUserInteractionEnabled = false; b.view.accessibilityElementsHidden = true
    window.addChild(b); window.view.insertSubview(b.view, at: 0); b.didMove(toParent: window)
    booth = b
  }
}
