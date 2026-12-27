import UIKit
import WebKit

/// Das Dauerhafte der App: WebView, Brücke, Funk, Standort. Alles auf dem Haupt-Thread.
@MainActor final class Shell: NSObject {
  static let shared = Shell()
  static var version: String { ["CFBundleShortVersionString", "CFBundleVersion"].compactMap { Bundle.main.infoDictionary?[$0] as? String }.joined(separator: ".") }

  private(set) var radio: Radio!
  private(set) var place: Place!
  private(set) var dictation: Dictation!
  private(set) var bridge: Bridge!
  private(set) var web: WKWebView!
  private(set) var isVisible = false
  weak var window: UIViewController?
  private weak var scanner: Scanner?

  private override init() {
    super.init()
    bridge = Bridge(self)
    radio = Radio(events: bridge)
    place = Place(events: bridge)
    dictation = Dictation(events: bridge)
    keepOutOfBackup()
    web = build()
    web.load(URLRequest(url: WebFiles.start))
  }

  private func build() -> WKWebView {
    let c = WKWebViewConfiguration()
    c.setURLSchemeHandler(WebFiles(), forURLScheme: WebFiles.scheme)
    c.allowsInlineMediaPlayback = true
    c.mediaTypesRequiringUserActionForPlayback = []
    c.userContentController.add(bridge, name: Bridge.name)
    c.userContentController.addUserScript(WKUserScript(source: Bridge.script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    let w = WKWebView(frame: .zero, configuration: c)
    w.navigationDelegate = self; w.uiDelegate = self
    w.allowsBackForwardNavigationGestures = true
    w.allowsLinkPreview = false // eine Vorschau lüde fremde Seiten, ohne dass jemand darauf tippt
    w.scrollView.contentInsetAdjustmentBehavior = .never // die Ränder kennt die Seite selbst (env(safe-area-inset-*))
    w.scrollView.bounces = false
    w.isOpaque = false
    w.backgroundColor = UIColor(named: "Paper"); w.scrollView.backgroundColor = w.backgroundColor
    #if DEBUG
    if #available(iOS 16.4, *) { w.isInspectable = true }
    #endif
    return w
  }

  /// Kontakte und Verlauf liegen in der IndexedDB und sollen nicht in Sicherungen landen (wie allowBackup=false bei Android).
  private func keepOutOfBackup() {
    guard let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first else { return }
    var folder = library.appendingPathComponent("WebKit", isDirectory: true), values = URLResourceValues()
    values.isExcludedFromBackup = true
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try? folder.setResourceValues(values)
  }

  func visible(_ on: Bool) {
    if isVisible == on { return }
    isVisible = on
    radio.visible(on); place.visible(on); bridge.visible(on)
  }

  private func external(_ u: URL) { if ["http", "https", "mailto", "tel"].contains(u.scheme?.lowercased() ?? "") { UIApplication.shared.open(u) } }

  func share(_ text: String) { window?.present(UIActivityViewController(activityItems: [text], applicationActivities: nil), animated: true) }

  func scan(_ then: @escaping Answer<String?>) {
    guard let window, scanner == nil else { return then(.failure(Fail("failed", "Die Kamera lässt sich nicht öffnen."))) }
    let s = Scanner(then)
    scanner = s
    window.present(s, animated: true)
  }
  func endScan() { scanner?.end(.success(nil)) }
}

/// Was die WebView laden darf: unsere Dateien; Relays und Dateiserver gehen wie im Browser ins Netz, Links nach draußen öffnet Safari.
extension Shell: WKNavigationDelegate, WKUIDelegate {
  func webView(_ w: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
    guard let u = action.request.url, action.targetFrame?.isMainFrame != false else { return decisionHandler(.cancel) }
    if action.targetFrame != nil, WebFiles.ours(u) { return decisionHandler(WebFiles.page(u) ? .allow : .cancel) }
    decisionHandler(.cancel)
    external(u)
  }
  func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let u = action.request.url { external(u) }
    return nil
  }
  func webView(_ w: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { bridge.newPage() }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { UIApplication.shared.isIdleTimerDisabled = false; bridge.newPage(); w.load(URLRequest(url: WebFiles.start)) } // iOS beendet die Seite, wenn der Speicher knapp wird

  /// Mikrofon und Kamera: Nach der App selbst fragt iOS dann einmal; hier fiele sonst bei jeder Aufnahme und jedem Anruf eine zweite Frage an.
  func webView(_ w: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) {
    decisionHandler(frame.isMainFrame && WebFiles.ours(origin) ? .grant : .deny)
  }
}
