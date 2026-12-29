package org.accanto.app;

import android.Manifest;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.ConsoleMessage;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** What the page wants from the device: picking files, microphone, camera. */
final class Requests extends WebChromeClient {
  private final Shell shell;
  Requests(Shell shell) { this.shell = shell; }

  @Override public boolean onConsoleMessage(ConsoleMessage m) { return !shell.debug(); } // nothing from conversations into the system log

  @Override public void onPermissionRequest(PermissionRequest r) {
    List<String> resources = new ArrayList<>(), rights = new ArrayList<>();
    for (String x : r.getResources()) {
      String right = PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(x) ? Manifest.permission.RECORD_AUDIO : PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x) ? Manifest.permission.CAMERA : null;
      if (right != null) { resources.add(x); rights.add(right); }
    }
    if (!Assets.ours(r.getOrigin()) || resources.isEmpty()) { r.deny(); return; }
    shell.ask(rights.toArray(new String[0]), ok -> { if (ok) r.grant(resources.toArray(new String[0])); else r.deny(); });
  }

  @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
    Set<String> types = new LinkedHashSet<>();
    for (String group : p.getAcceptTypes()) for (String t : group.split(",")) {
      t = t.trim().toLowerCase(Locale.ROOT);
      if (t.startsWith(".")) t = MimeTypeMap.getSingleton().getMimeTypeFromExtension(t.substring(1));
      if (t != null && t.contains("/")) types.add(t);
    }
    if (p.isCaptureEnabled() && types.stream().allMatch(t -> t.startsWith("image/"))) { photo(done); return true; }
    Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(types.size() == 1 ? types.iterator().next() : "*/*")
        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
    if (types.size() > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
    boolean pictures = !types.isEmpty() && types.stream().allMatch(t -> t.startsWith("image/"));
    shell.launch(i, data -> {
      Uri[] all = picked(data);
      if (all == null || !pictures) { done.onReceiveValue(all); return; }
      new Thread(() -> { Uri[] kept = Picked.keep(shell.app, all); new Handler(Looper.getMainLooper()).post(() -> done.onReceiveValue(kept)); }).start();
    });
    return true;
  }
  /** Because the permission is in the manifest (QR codes), Android requires it for the external camera app too. */
  private void photo(ValueCallback<Uri[]> done) {
    shell.ask(new String[]{Manifest.permission.CAMERA}, ok -> {
      Uri target = ok ? Camera.target(shell.app) : null;
      if (target == null) { if (!ok) shell.bridge.noCamera(); done.onReceiveValue(null); return; }
      shell.launch(Camera.intent(target), data -> done.onReceiveValue(Camera.taken(shell.app, target, data != null) ? new Uri[]{target} : null));
    });
  }
  private static Uri[] picked(Intent data) {
    if (data == null) return null;
    Set<Uri> all = new LinkedHashSet<>();
    ClipData clip = data.getClipData();
    if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) all.add(clip.getItemAt(i).getUri());
    if (data.getData() != null) all.add(data.getData());
    all.removeIf(u -> u == null || !"content".equals(u.getScheme())); // file:// could point to our own data
    return all.isEmpty() ? null : all.toArray(new Uri[0]);
  }
}
