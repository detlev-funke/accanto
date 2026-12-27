package org.accanto.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Log;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;

/**
 * Ausgesuchte Bilder, bis sie verschickt sind. Die Fotoauswahl von Android gibt Verweise heraus, die das WebView je nach Gerät nicht oder nur einmal lesen kann.
 * Deshalb liest die Hülle jedes Bild gleich und reicht eine Kopie im Zwischenspeicher weiter. Sie verschwindet nach einer Viertelstunde und bei jedem Start.
 * Nicht exportiert: Nur das WebView der eigenen App kommt daran.
 */
public final class Picked extends ContentProvider {
  private static final long KEEP = 900_000, LIMIT = 100_000_000;

  private static File dir(Context c) { return new File(c.getCacheDir(), "auswahl"); }
  static void tidy(Context c) { File[] old = dir(c).listFiles(); if (old != null) for (File f : old) drop(f); }
  private static void drop(File f) { if (!f.delete() && f.exists()) Log.w("Accanto", "Auswahl liegt noch da"); }

  /** Nicht auf dem Haupt-Thread. Was sich nicht kopieren lässt, geht mit dem ursprünglichen Verweis weiter. */
  static Uri[] keep(Context c, Uri[] all) {
    Uri[] out = new Uri[all.length];
    for (int i = 0; i < all.length; i++) out[i] = keep(c, all[i]);
    return out;
  }
  private static Uri keep(Context c, Uri from) {
    File to = new File(dir(c), UUID.randomUUID().toString());
    try {
      if (!to.getParentFile().isDirectory() && !to.getParentFile().mkdirs()) throw new IOException();
      try (InputStream in = c.getContentResolver().openInputStream(from); OutputStream os = new FileOutputStream(to)) {
        if (in == null) throw new FileNotFoundException();
        byte[] b = new byte[65_536]; long sum = 0;
        for (int n; (n = in.read(b)) > 0; ) { if ((sum += n) > LIMIT) throw new IOException(); os.write(b, 0, n); }
        if (sum == 0) throw new IOException();
      }
      new Handler(Looper.getMainLooper()).postDelayed(() -> drop(to), KEEP);
      String type = c.getContentResolver().getType(from), name = name(c, from);
      return new Uri.Builder().scheme("content").authority(c.getPackageName() + ".auswahl").appendPath(to.getName()).appendPath(name == null ? "Bild" : name)
          .appendQueryParameter("type", type == null ? "image/*" : type).build();
    } catch (IOException | RuntimeException e) {
      Log.w("Accanto", "Auswahl nicht lesbar: " + e.getClass().getSimpleName()); Trail.note("Auswahl", "nicht lesbar: " + e.getClass().getSimpleName());
      drop(to);
      return from;
    }
  }
  private static String name(Context c, Uri u) {
    try (Cursor q = c.getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) { return q != null && q.moveToFirst() ? q.getString(0) : null; } catch (RuntimeException e) { return null; }
  }

  /** Nur Namen, die wir selbst vergeben haben, keine Pfade. */
  private File only(Uri u) throws FileNotFoundException {
    Context c = getContext();
    if (c == null || u.getPathSegments().size() != 2) throw new FileNotFoundException();
    try { return new File(dir(c), UUID.fromString(u.getPathSegments().get(0)).toString()); } catch (IllegalArgumentException e) { throw new FileNotFoundException(); }
  }
  @Override public boolean onCreate() { return true; }
  @Override public String getType(Uri u) { return u.getQueryParameter("type"); }
  @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
    if (!"r".equals(mode)) throw new FileNotFoundException();
    return ParcelFileDescriptor.open(only(u), ParcelFileDescriptor.MODE_READ_ONLY);
  }
  @Override public Cursor query(Uri u, String[] columns, String where, String[] args, String order) {
    File f;
    try { f = only(u); } catch (FileNotFoundException e) { return null; }
    String[] names = columns != null ? columns : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED, DocumentsContract.Document.COLUMN_MIME_TYPE};
    Object[] row = new Object[names.length];
    for (int i = 0; i < names.length; i++) switch (names[i]) {
      case OpenableColumns.DISPLAY_NAME: row[i] = u.getLastPathSegment(); break;
      case OpenableColumns.SIZE: row[i] = f.length(); break;
      case DocumentsContract.Document.COLUMN_LAST_MODIFIED: row[i] = f.lastModified(); break;
      case DocumentsContract.Document.COLUMN_MIME_TYPE: row[i] = getType(u); break;
      default: row[i] = null;
    }
    MatrixCursor q = new MatrixCursor(names, 1); q.addRow(row);
    return q;
  }
  @Override public Uri insert(Uri u, ContentValues v) { throw new UnsupportedOperationException(); }
  @Override public int delete(Uri u, String where, String[] args) { throw new UnsupportedOperationException(); }
  @Override public int update(Uri u, ContentValues v, String where, String[] args) { throw new UnsupportedOperationException(); }
}
