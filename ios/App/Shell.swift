import UIKit
import WebKit

/// The lasting parts of the app: WebView, bridge, radio, location. Everything on the main thread.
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
    w.allowsLinkPreview = false // a preview would load external pages without anyone tapping them
    w.scrollView.contentInsetAdjustmentBehavior = .never // the page knows the insets itself (env(safe-area-inset-*))
    w.scrollView.bounces = false
    w.isOpaque = false
    w.backgroundColor = UIColor(named: "Paper"); w.scrollView.backgroundColor = w.backgroundColor
    #if DEBUG
    if #available(iOS 16.4, *) { w.isInspectable = true }
    #endif
    return w
  }

  /// Contacts and history are in IndexedDB and should not end up in backups (like allowBackup=false on Android).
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

  /// Files wait in the temporary folder until the share sheet closes.
  func share(_ files: [(name: String, data: Data)], _ text: String) throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    var items: [Any] = text.isEmpty ? [] : [text]
    do {
      for (i, f) in files.enumerated() {
        let own = folder.appendingPathComponent(String(i)), clean = String(f.name.map { "/\\:".contains($0) ? "_" : $0 }.drop { $0 == "." }.suffix(80))
        try FileManager.default.createDirectory(at: own, withIntermediateDirectories: true)
        let target = own.appendingPathComponent(clean.isEmpty ? "Accanto" : clean)
        try f.data.write(to: target); items.append(target)
      }
    } catch { try? FileManager.default.removeItem(at: folder); throw Fail("storage", "Couldn’t save that. Is there enough space left on your device?") }
    let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
    sheet.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: folder) }
    window?.present(sheet, animated: true)
  }
  func share(_ text: String) { window?.present(UIActivityViewController(activityItems: [text], applicationActivities: nil), animated: true) }

  func scan(_ then: @escaping Answer<String?>) {
    guard let window, scanner == nil else { return then(.failure(Fail("failed", "Couldn’t open the camera."))) }
    let s = Scanner(then)
    scanner = s
    window.present(s, animated: true)
  }
  func endScan() { scanner?.end(.success(nil)) }
}

/// What the WebView may load: our files; relays and file servers go to the network as in the browser, Safari opens links to the outside.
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
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { UIApplication.shared.isIdleTimerDisabled = false; bridge.newPage(); w.load(URLRequest(url: WebFiles.start)) } // iOS terminates the page when memory runs low

  /// Microphone and camera: iOS then asks once for the app itself; otherwise a second prompt would appear here for every recording and every call.
  func webView(_ w: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) {
    decisionHandler(frame.isMainFrame && WebFiles.ours(origin) ? .grant : .deny)
  }
}
