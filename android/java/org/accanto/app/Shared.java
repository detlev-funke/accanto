package org.accanto.app;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Parcelable;
import android.provider.OpenableColumns;
import android.webkit.WebResourceResponse;
import java.io.FileNotFoundException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Was eine andere App über „Teilen“ hergibt. Kopiert wird nichts: Die Seite liest es über /geteilt, sobald jemand einen Chat ausgesucht hat. */
@SuppressWarnings("deprecation") // die typsicheren Aufrufe gibt es erst ab Android 13
final class Shared {
  static final int FILES = 30, TEXT = 30_000;
  static final long SIZE = 100_000_000;
  private static volatile Shared last;
  private static int count;

  final String id = String.valueOf(System.currentTimeMillis()) + count++;
  private final String text;
  private final List<Uri> files = new ArrayList<>();
  private final String type;
  final String chat; // im Teilen-Menü direkt ausgesucht, siehe Chats.java

  private Shared(Context c, Intent i) {
    CharSequence said = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
    String body = said == null ? "" : said.toString().trim(), title = String.valueOf(i.getStringExtra(Intent.EXTRA_SUBJECT) == null ? "" : i.getStringExtra(Intent.EXTRA_SUBJECT)).trim();
    String all = title.isEmpty() || body.contains(title) ? body : (title + "\n" + body).trim();
    text = all.length() > TEXT ? all.substring(0, TEXT) : all;
    type = i.getType();
    String to = i.getStringExtra(Intent.EXTRA_SHORTCUT_ID);
    chat = Chats.valid(to) ? to : null;
    if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) {
      List<Parcelable> list = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
      if (list != null) for (Object o : list) add(c, o);
    } else add(c, i.getParcelableExtra(Intent.EXTRA_STREAM));
  }
  /** Nur fremde Inhalte: Mit einem Verweis auf unsere eigenen Dateien ließe sich sonst das Protokoll verschicken. */
  private void add(Context c, Object o) {
    if (!(o instanceof Uri u) || files.size() >= FILES || !"content".equals(u.getScheme()) || u.getAuthority() == null) return;
    String from = u.getAuthority().substring(u.getAuthority().lastIndexOf('@') + 1).toLowerCase(java.util.Locale.ROOT);
    if (!from.startsWith(c.getPackageName())) files.add(u);
  }

  /** null, wenn die Absicht nichts zum Teilen enthält */
  static Shared of(Context c, Intent i) {
    if (!Intent.ACTION_SEND.equals(i.getAction()) && !Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) return null;
    try {
      Shared s = new Shared(c, i);
      return last = s;
    } catch (RuntimeException e) { Trail.note("Teilen", "unlesbar: " + e.getClass().getSimpleName()); return null; } // fremde Daten
  }

  static JSONObject list(Context c, String id) throws JSONException {
    Shared s = last;
    if (s == null || !s.id.equals(id)) return null;
    JSONArray files = new JSONArray();
    for (Uri u : s.files) {
      String name = "", mime = null; long size = -1;
      try (Cursor q = c.getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
        if (q != null && q.moveToFirst()) { name = q.getString(0); size = q.isNull(1) ? -1 : q.getLong(1); }
      } catch (RuntimeException e) { Trail.note("Teilen", "ohne Namen: " + e.getClass().getSimpleName()); }
      try { mime = c.getContentResolver().getType(u); } catch (RuntimeException e) { Trail.note("Teilen", "ohne Art: " + e.getClass().getSimpleName()); }
      if (mime == null) mime = s.type == null || s.type.contains("*") ? "" : s.type;
      files.put(new JSONObject().put("name", name == null ? "" : name).put("mime", mime).put("size", size));
    }
    return new JSONObject().put("text", s.text).put("files", files);
  }
  static void drop(String id) { Shared s = last; if (s != null && s.id.equals(id)) last = null; }

  static WebResourceResponse answer(Context c, String id, String n) {
    Shared s = last;
    if (s == null || !s.id.equals(id) || n == null || !n.matches("\\d{1,2}") || Integer.parseInt(n) >= s.files.size()) return Assets.missing();
    ContentResolver r = c.getContentResolver();
    try {
      InputStream in = r.openInputStream(s.files.get(Integer.parseInt(n)));
      return in == null ? Assets.missing() : new WebResourceResponse("application/octet-stream", null, 200, "OK", Map.of("Cache-Control", "no-store", "X-Content-Type-Options", "nosniff"), in);
    } catch (FileNotFoundException | RuntimeException e) { return Assets.missing(); }
  }
}
