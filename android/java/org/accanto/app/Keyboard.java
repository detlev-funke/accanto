package org.accanto.app;

import android.content.ClipDescription;
import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputConnectionWrapper;
import android.view.inputmethod.InputContentInfo;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/** GIFs and pictures that someone picks in the keyboard. On its own the WebView only accepts text. */
final class Keyboard extends InputConnectionWrapper {
  private static final String[] TYPES = {"image/gif", "image/webp", "image/png", "image/jpeg"};
  private static final int MAX = 25 * 1024 * 1024;
  private final Context context;
  private final Bridge bridge;

  private Keyboard(InputConnection c, Context context, Bridge bridge) { super(c, true); this.context = context; this.bridge = bridge; }

  static InputConnection wrap(InputConnection c, EditorInfo info, Context context, Bridge bridge) {
    if (c == null) return null;
    info.contentMimeTypes = TYPES;
    return new Keyboard(c, context, bridge);
  }

  @Override public boolean commitContent(InputContentInfo content, int flags, Bundle opts) {
    String mime = type(content.getDescription());
    if (mime == null) return false;
    boolean ask = (flags & InputConnection.INPUT_CONTENT_GRANT_READ_URI_PERMISSION) != 0;
    if (ask) try { content.requestPermission(); } catch (RuntimeException e) { return false; }
    new Thread(() -> {
      try { bridge.content(mime, read(content.getContentUri())); }
      catch (Exception | OutOfMemoryError e) { Trail.note("Keyboard", "picture not readable: " + e.getClass().getSimpleName()); bridge.content(mime, null); }
      finally { if (ask) content.releasePermission(); }
    }, "tastatur").start();
    return true;
  }

  private static String type(ClipDescription d) { for (String t : TYPES) if (d.hasMimeType(t)) return t; return null; }

  private String read(Uri uri) throws Exception {
    try (InputStream in = context.getContentResolver().openInputStream(uri)) {
      if (in == null) throw new java.io.IOException("empty");
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] part = new byte[64 * 1024];
      for (int n; (n = in.read(part)) > 0; ) { out.write(part, 0, n); if (out.size() > MAX) throw new java.io.IOException("too large"); }
      return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }
  }
}
