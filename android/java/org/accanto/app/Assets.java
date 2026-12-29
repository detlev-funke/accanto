package org.accanto.app;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Map;

/** Serves the web app from the APK. Our host never goes to the network. */
final class Assets {
  static final String HOST = "accanto.localhost", START = "https://" + HOST + "/index.html";
  private static final Map<String, String> TYPES = Map.of("html", "text/html", "js", "text/javascript", "css", "text/css", "json", "application/json",
      "webmanifest", "application/manifest+json", "svg", "image/svg+xml", "png", "image/png", "woff2", "font/woff2");

  static boolean ours(Uri u) { return "https".equals(u.getScheme()) && HOST.equals(u.getEncodedAuthority()); }
  static boolean page(Uri u) { return ours(u) && ("/".equals(u.getPath()) || "/index.html".equals(u.getPath())); }

  static WebResourceResponse answer(AssetManager assets, WebResourceRequest request) {
    Uri u = request.getUrl();
    String path = page(u) ? "index.html" : String.valueOf(u.getPath()).replaceFirst("^/", ""), type = TYPES.get(path.substring(path.lastIndexOf('.') + 1));
    if (ours(u) && type != null && "GET".equals(request.getMethod()) && !path.contains("..")) try {
      return new WebResourceResponse(type, "image/png".equals(type) || "font/woff2".equals(type) ? null : "utf-8", 200, "OK",
          Map.of("Cache-Control", "no-cache", "X-Content-Type-Options", "nosniff"), assets.open("web/" + path));
    } catch (IOException missing) { /* 404 */ }
    return missing();
  }
  static WebResourceResponse missing() { return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Map.of(), new ByteArrayInputStream(new byte[0])); }
}
