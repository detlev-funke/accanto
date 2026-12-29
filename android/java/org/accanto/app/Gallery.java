package org.accanto.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.WebResourceResponse;
import java.io.FileNotFoundException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;

/** Pictures and videos to Pictures/Accanto, everything else to Downloads/Accanto. For our own files this needs no permission from Android 10. */
final class Gallery {
  static final int MAX = 64 * 1024 * 1024;

  static String save(Context c, String name, String type, byte[] data) throws Bridge.Fail {
    String mime = type.matches("[\\w.+-]+/[\\w.+-]+.*") ? type : "application/octet-stream", volume = MediaStore.VOLUME_EXTERNAL_PRIMARY;
    boolean image = mime.startsWith("image/"), video = mime.startsWith("video/");
    Uri where = image ? MediaStore.Images.Media.getContentUri(volume) : video ? MediaStore.Video.Media.getContentUri(volume) : MediaStore.Downloads.getContentUri(volume);
    String clean = name.replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|]", "_").replaceAll("^\\.+", "");
    if (clean.length() > 120) clean = clean.substring(clean.length() - 120); // the extension counts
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
      throw new Bridge.Fail("storage", "Couldn’t save that. Is there enough space left on your device?");
    }
  }

  /** Content of a file we saved ourselves, so that the page loads it like any other; 404 if it is deleted or does not belong to us (any more). */
  static WebResourceResponse answer(Context c, String text) {
    Uri uri = Uri.parse(String.valueOf(text));
    if (!"content".equals(uri.getScheme()) || !MediaStore.AUTHORITY.equals(uri.getAuthority()) || uri.getQuery() != null
        || !String.valueOf(uri.getPath()).matches("/external(_primary)?/(images/media|video/media|downloads)/\\d+")) return Assets.missing();
    ContentResolver r = c.getContentResolver();
    try (Cursor q = r.query(uri, new String[]{MediaStore.MediaColumns.OWNER_PACKAGE_NAME, MediaStore.MediaColumns.SIZE}, null, null, null)) {
      if (q == null || !q.moveToFirst() || !c.getPackageName().equals(q.getString(0)) || q.getLong(1) > MAX) return Assets.missing();
      InputStream in = r.openInputStream(uri);
      return in == null ? Assets.missing() : new WebResourceResponse("application/octet-stream", null, 200, "OK", Map.of("Cache-Control", "no-store", "X-Content-Type-Options", "nosniff"), in);
    } catch (FileNotFoundException | RuntimeException e) { return Assets.missing(); }
  }
}
