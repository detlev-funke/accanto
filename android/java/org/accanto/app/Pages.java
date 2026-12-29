package org.accanto.app;

import android.graphics.Bitmap;
import android.net.Uri;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** What the WebView may load: our files from the APK; relays and file servers go to the network as in the browser. */
final class Pages extends WebViewClient {
  private final Shell shell;
  Pages(Shell shell) { this.shell = shell; }

  @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { // on a WebView thread
    Uri u = r.getUrl();
    if (r.isForMainFrame()) shell.bridge.newPage(); // only on a real load, never on jumps within the page
    if (!r.isForMainFrame() && Assets.ours(u) && "/galerie".equals(u.getPath()) && "GET".equals(r.getMethod())) return Gallery.answer(shell.app, u.getQueryParameter("uri"));
    if (!r.isForMainFrame() && Assets.ours(u) && "/geteilt".equals(u.getPath()) && "GET".equals(r.getMethod())) return Shared.answer(shell.app, u.getQueryParameter("id"), u.getQueryParameter("n"));
    if (Assets.HOST.equalsIgnoreCase(u.getHost()) || r.isForMainFrame()) return Assets.answer(shell.app.getAssets(), r);
    return null;
  }
  @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
    if (!r.isForMainFrame()) return true;
    if (Assets.ours(r.getUrl())) return !Assets.page(r.getUrl());
    shell.external(r.getUrl());
    return true;
  }
  @Override public void onPageCommitVisible(WebView v, String url) { shell.applyInsets(); }
  @Override public void onPageStarted(WebView v, String url, Bitmap icon) { if (!Assets.page(Uri.parse(url))) v.stopLoading(); }
  @Override public void onPageFinished(WebView v, String url) { shell.loaded(); }
  @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { shell.crashed(v); return true; } // false would take the whole app down with it
}
