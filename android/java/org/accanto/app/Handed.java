package org.accanto.app;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Files for other apps: a copied photo and whatever is shared. Android only hands over an address, so the file itself waits in the cache: kopie/ID/name or teilen/ID/name.
 * On the clipboard there is only ever the last one; everything is gone after a day at the latest.
 * Not exported; Android lets the app that pastes or was chosen read exactly these addresses.
 */
public final class Handed extends ContentProvider {
  private static final long DAY = 24 * 60 * 60 * 1000L;
  private static final String COPY = "kopie", SHARE = "teilen";

  private static File dir(Context c, String kind) { return new File(new File(c.getCacheDir(), "hinaus"), kind); }

  private static Uri put(Context c, String kind, String id, String name, byte[] data) throws Bridge.Fail {
    String clean = name.replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|]", "_").replaceAll("^\\.+", "");
    if (clean.length() > 80) clean = clean.substring(clean.length() - 80); // the extension counts
    if (clean.isEmpty()) clean = "Accanto";
    File dir = new File(dir(c, kind), id), file = new File(dir, clean);
    for (int i = 2; file.exists(); i++) file = new File(dir, i + " " + clean);
    if (!dir.isDirectory() && !dir.mkdirs()) throw new Bridge.Fail("storage", "Couldn’t save that. Is there enough space left on your device?");
    try (FileOutputStream out = new FileOutputStream(file)) { out.write(data); }
    catch (IOException e) { clear(dir); throw new Bridge.Fail("storage", "Couldn’t save that. Is there enough space left on your device?"); }
    return new Uri.Builder().scheme("content").authority(c.getPackageName() + ".hinaus").appendPath(kind).appendPath(id).appendPath(file.getName()).build();
  }
  private static void clear(File dir) { File[] all = dir.listFiles(); if (all != null) for (File f : all) f.delete(); dir.delete(); }
  private static void clear(File kind, String except, long age) {
    File[] all = kind.listFiles();
    if (all != null) for (File d : all) if (!d.getName().equals(except) && Math.abs(System.currentTimeMillis() - d.lastModified()) >= age) clear(d);
  }
  /** What nobody will fetch any more */
  static synchronized void tidy(Context c) { clear(dir(c, COPY), "", DAY); clear(dir(c, SHARE), "", DAY); }

  static synchronized void copy(Context c, String mime, byte[] data) throws Bridge.Fail {
    if (!mime.matches("image/(jpeg|png|webp|gif|avif|heic|heif|bmp)")) throw new Bridge.Fail("args", "not a photo");
    String id = UUID.randomUUID().toString(); Uri uri = put(c, COPY, id, "Accanto." + mime.substring(6), data);
    c.getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newUri(c.getContentResolver(), "Accanto", uri));
    clear(dir(c, COPY), id, 0);
  }

  static final class Item { final String name, mime; final byte[] data; Item(String name, String mime, byte[] data) { this.name = name; this.mime = mime; this.data = data; } }

  /** The system's share menu, without Accanto itself: for that there is forwarding. */
  static synchronized Intent share(Context c, List<Item> items, String text) throws Bridge.Fail {
    String id = UUID.randomUUID().toString(), type = null; ArrayList<Uri> all = new ArrayList<>(); ClipData clip = null;
    for (Item x : items) {
      Uri uri = put(c, SHARE, id, x.name, x.data); String mime = x.mime.matches("[\\w.+-]+/[\\w.+-]+") ? x.mime : "application/octet-stream";
      all.add(uri); if (clip == null) clip = ClipData.newRawUri("Accanto", uri); else clip.addItem(new ClipData.Item(uri));
      type = type == null || type.equals(mime) ? mime : type.split("/")[0].equals(mime.split("/")[0]) ? mime.split("/")[0] + "/*" : "*/*";
    }
    Intent i = new Intent(all.size() > 1 ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND).setType(type == null ? "text/plain" : type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    if (all.size() > 1) i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, all); else if (all.size() == 1) i.putExtra(Intent.EXTRA_STREAM, all.get(0));
    if (clip != null) i.setClipData(clip); // only with this does the permission carry through the share menu
    if (!text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
    return Intent.createChooser(i, null).putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[]{new ComponentName(c, MainActivity.class)});
  }

  /** For the app that shows this kind of file. Never for apps: Accanto may ask Android to install its own updates, and a file from a chat must not get there. */
  static synchronized Intent view(Context c, Item x) throws Bridge.Fail {
    String end = x.name.substring(x.name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT), known = x.name.contains(".") ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(end) : null;
    String mime = known != null ? known : x.mime.matches("[\\w.+-]+/[\\w.+-]+") ? x.mime : "application/octet-stream";
    if (end.matches("apk[a-z]?|xapk|aab") || mime.contains("android.package")) throw new Bridge.Fail("args", "no apps");
    return new Intent(Intent.ACTION_VIEW).setDataAndType(put(c, SHARE, UUID.randomUUID().toString(), x.name, x.data), mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
  }

  private File only(Uri u) throws FileNotFoundException {
    Context c = getContext(); List<String> p = u.getPathSegments();
    if (c == null || p.size() != 3 || !p.get(0).equals(COPY) && !p.get(0).equals(SHARE) || !p.get(1).matches("[0-9a-f-]{36}") || p.get(2).contains("/") || p.get(2).startsWith(".")) throw new FileNotFoundException();
    File f = new File(new File(dir(c, p.get(0)), p.get(1)), p.get(2));
    if (!f.isFile()) throw new FileNotFoundException();
    return f;
  }
  @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
    if (!"r".equals(mode)) throw new FileNotFoundException();
    return ParcelFileDescriptor.open(only(u), ParcelFileDescriptor.MODE_READ_ONLY);
  }
  @Override public Cursor query(Uri u, String[] columns, String where, String[] args, String order) {
    File f;
    try { f = only(u); } catch (FileNotFoundException e) { return null; }
    String[] names = columns == null ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : columns;
    Object[] row = new Object[names.length];
    for (int i = 0; i < names.length; i++) row[i] = OpenableColumns.DISPLAY_NAME.equals(names[i]) ? f.getName() : OpenableColumns.SIZE.equals(names[i]) ? (Object) f.length() : null;
    MatrixCursor c = new MatrixCursor(names, 1); c.addRow(row); return c;
  }
  @Override public String getType(Uri u) {
    try {
      String name = only(u).getName(), end = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
      String mime = COPY.equals(u.getPathSegments().get(0)) ? "image/" + end : MimeTypeMap.getSingleton().getMimeTypeFromExtension(end);
      return mime == null ? "application/octet-stream" : mime;
    } catch (FileNotFoundException e) { return null; }
  }
  @Override public boolean onCreate() { return true; }
  @Override public Uri insert(Uri u, ContentValues v) { throw new UnsupportedOperationException(); }
  @Override public int delete(Uri u, String where, String[] args) { throw new UnsupportedOperationException(); }
  @Override public int update(Uri u, ContentValues v, String where, String[] args) { throw new UnsupportedOperationException(); }
}
