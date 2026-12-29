import WebKit

/// Serves the web app from the app bundle under its own scheme. WebKit treats such pages as a secure context, which enables
/// microphone, crypto.subtle, navigator.locks and persistent IndexedDB. Our address never goes to the network.
@MainActor final class WebFiles: NSObject, WKURLSchemeHandler {
  // The host name must not be “localhost”: the page takes that for the development server
  static let scheme = "accanto", host = "accanto.localhost", start = URL(string: "\(scheme)://\(host)/index.html")!
  private static let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "json": "application/json; charset=utf-8",
    "webmanifest": "application/manifest+json; charset=utf-8", "svg": "image/svg+xml", "png": "image/png", "woff2": "font/woff2"]

  static func ours(_ u: URL) -> Bool { u.scheme == scheme && u.host == host && u.port == nil }
  static func ours(_ o: WKSecurityOrigin) -> Bool { o.protocol == scheme && o.host == host }
  static func page(_ u: URL) -> Bool { ours(u) && ["", "/", "/index.html"].contains(u.path) }

  private var open = Set<ObjectIdentifier>() // Pictures the page is still waiting for. Answering a cancelled request would crash the app

  func webView(_ web: WKWebView, start task: WKURLSchemeTask) {
    let url = task.request.url ?? Self.start
    guard Self.ours(url), url.path == "/galerie", task.request.httpMethod == "GET" else { return file(url, task) }
    let uri = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "uri" }?.value ?? "", key = ObjectIdentifier(task as AnyObject)
    open.insert(key)
    Task {
      let found = try? await Gallery.read(uri)
      if open.remove(key) != nil { answer(task, url, found?.data, "application/octet-stream", "no-store") }
    }
  }
  func webView(_ web: WKWebView, stop task: WKURLSchemeTask) { open.remove(ObjectIdentifier(task as AnyObject)) }

  private func file(_ url: URL, _ task: WKURLSchemeTask) { // answers at once and in full
    let path = Self.page(url) ? "index.html" : String(url.path.drop { $0 == "/" })
    let type = Self.types[(path as NSString).pathExtension]
    let body = Self.ours(url) && type != nil && task.request.httpMethod == "GET" && !path.contains("..")
      ? Bundle.main.resourceURL.flatMap { try? Data(contentsOf: $0.appendingPathComponent("web").appendingPathComponent(path)) } : nil
    answer(task, url, body, type ?? "", "no-cache")
  }
  private func answer(_ task: WKURLSchemeTask, _ url: URL, _ body: Data?, _ type: String, _ cache: String) {
    let head = ["Content-Type": body == nil ? "text/plain" : type, "Content-Length": String(body?.count ?? 0), "Cache-Control": cache, "X-Content-Type-Options": "nosniff"]
    guard let response = HTTPURLResponse(url: url, statusCode: body == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: head) else { return task.didFailWithError(URLError(.badURL)) }
    task.didReceive(response)
    task.didReceive(body ?? Data())
    task.didFinish()
  }
}
