package org.accanto.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import java.io.FileNotFoundException;
import java.io.InputStream;
import java.io.OutputStream;
import org.json.JSONObject;

/** Bilder und Videos nach Bilder/Accanto, alles andere nach Downloads/Accanto. Für eigene Dateien braucht das ab Android 10 kein Recht. */
final class Gallery {
  private static final int MAX_READ = 64 * 1024 * 1024;

  static String save(Context c, String name, String type, byte[] data) throws Bridge.Fail {
    String mime = type.matches("[\\w.+-]+/[\\w.+-]+.*") ? type : "application/octet-stream", volume = MediaStore.VOLUME_EXTERNAL_PRIMARY;
    boolean image = mime.startsWith("image/"), video = mime.startsWith("video/");
    Uri where = image ? MediaStore.Images.Media.getContentUri(volume) : video ? MediaStore.Video.Media.getContentUri(volume) : MediaStore.Downloads.getContentUri(volume);
    String clean = name.replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|]", "_").replaceAll("^\\.+", "");
    if (clean.length() > 120) clean = clean.substring(clean.length() - 120); // die Endung zählt
    ContentValues v = new ContentValues();
    v.put(MediaStore.MediaColumns.DISPLAY_NAME, clean.isEmpty() ? "Accanto" : clean);
    v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
    v.put(MediaStore.MediaColumns.RELATIVE_PATH, (image || video ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS) + "/Accanto");
    v.put(MediaStore.MediaColumns.IS_PENDING, 1);
    ContentResolver r = c.getContentResolver();
    Uri uri = null;
    try {
      uri = r.insert(where, v);
      if (uri == null) throw new FileNotFoundException();
      try (OutputStream out = r.openOutputStream(uri)) { out.write(data); }
      v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING, 0);
      r.update(uri, v, null, null);
      return uri.toString();
    } catch (Exception e) {
      if (uri != null) r.delete(uri, null, null);
      throw new Bridge.Fail("storage", "Die Datei ließ sich nicht speichern. Ist noch Platz frei?");
    }
  }

  /** Inhalt einer selbst gespeicherten Datei; null, wenn sie gelöscht ist oder uns nicht (mehr) gehört. */
  static JSONObject read(Context c, String text) throws Exception {
    Uri uri = Uri.parse(text);
    if (!"content".equals(uri.getScheme()) || !MediaStore.AUTHORITY.equals(uri.getAuthority()) || uri.getQuery() != null
        || !String.valueOf(uri.getPath()).matches("/external(_primary)?/(images/media|video/media|downloads)/\\d+")) throw new Bridge.Fail("args", "Das ist keine Datei aus der Galerie.");
    ContentResolver r = c.getContentResolver();
    try (Cursor q = r.query(uri, new String[]{MediaStore.MediaColumns.OWNER_PACKAGE_NAME, MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.MIME_TYPE}, null, null, null)) {
      if (q == null || !q.moveToFirst() || !c.getPackageName().equals(q.getString(0))) return null;
      if (q.getLong(1) > MAX_READ) throw new Bridge.Fail("size", "Die Datei ist zu groß.");
      String mime = q.getString(2);
      try (InputStream in = r.openInputStream(uri)) {
        return in == null ? null : Bridge.json("data", Base64.encodeToString(all(in), Base64.NO_WRAP), "mime", mime == null ? "application/octet-stream" : mime);
      }
    } catch (FileNotFoundException | SecurityException e) { return null; }
  }
  private static byte[] all(InputStream in) throws java.io.IOException { // readAllBytes gibt es erst ab Android 13
    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
    byte[] b = new byte[65536];
    for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
    return out.toByteArray();
  }
}
