package org.accanto.app;

import android.content.ClipData;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/**
 * Gibt beim Teilen genau eine Datei heraus: die Abschrift des Ablaufprotokolls ({@link Trail#copy}). Nur lesend, nur an die App, die der Nutzer im Teilen-Menü wählt
 * (nicht exportiert, Erlaubnis je Absicht), und nur in Testfassungen.
 */
public final class LogFile extends ContentProvider {
  private static final String NAME = "accanto-protokoll.txt";

  static File file(Context c) { return new File(c.getCacheDir(), NAME); }
  private static Uri uri(Context c) { return Uri.parse("content://" + c.getPackageName() + ".protokoll/" + NAME); }
  static Intent share(Context c) {
    Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri(c)).putExtra(Intent.EXTRA_SUBJECT, NAME).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    i.setClipData(ClipData.newRawUri(NAME, uri(c))); // erst damit gilt die Erlaubnis auch durch das Teilen-Menü hindurch
    return Intent.createChooser(i, null);
  }

  private File only(Uri u) throws FileNotFoundException {
    Context c = getContext();
    if (c == null || (c.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0 || !uri(c).equals(u)) throw new FileNotFoundException();
    return file(c);
  }
  @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
    File f = only(u);
    if (!"r".equals(mode)) throw new FileNotFoundException();
    return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
  }
  @Override public Cursor query(Uri u, String[] columns, String where, String[] args, String order) {
    File f;
    try { f = only(u); } catch (FileNotFoundException e) { return null; }
    String[] names = columns == null ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : columns;
    Object[] row = new Object[names.length];
    for (int i = 0; i < names.length; i++) row[i] = OpenableColumns.DISPLAY_NAME.equals(names[i]) ? NAME : OpenableColumns.SIZE.equals(names[i]) ? (Object) f.length() : null;
    MatrixCursor c = new MatrixCursor(names, 1); c.addRow(row); return c;
  }
  @Override public String getType(Uri u) { return "text/plain"; }
  @Override public boolean onCreate() { return true; }
  @Override public Uri insert(Uri u, ContentValues v) { throw new UnsupportedOperationException(); }
  @Override public int delete(Uri u, String where, String[] args) { throw new UnsupportedOperationException(); }
  @Override public int update(Uri u, ContentValues v, String where, String[] args) { throw new UnsupportedOperationException(); }
}
