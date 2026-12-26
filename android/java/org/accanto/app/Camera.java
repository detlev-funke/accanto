package org.accanto.app;

import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Fotos aus der Kamera-App des Handys. Sie schreibt gleich in die Galerie (Bilder/Accanto), in der App liegt nie eine Kopie.
 * Bis feststeht, ob das Foto verschickt wird, merkt sich die App seinen Ort; wird es verworfen, verschwindet es wieder.
 */
final class Camera {
  private static final String OPEN = "offen";
  private static SharedPreferences notes(Context c) { return c.getSharedPreferences("kamera", Context.MODE_PRIVATE); }

  /** Leerer Eintrag, den die Kamera füllt. Nicht IS_PENDING: Daran dürfte nur die eigene App schreiben. Null, wenn es nicht geht. */
  static Uri target(Context c) {
    ContentValues v = new ContentValues();
    v.put(MediaStore.MediaColumns.DISPLAY_NAME, "Accanto " + new SimpleDateFormat("yyyy-MM-dd HH.mm.ss", Locale.ROOT).format(new Date()) + ".jpg");
    v.put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg");
    v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Accanto");
    try {
      Uri uri = c.getContentResolver().insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
      if (uri != null) notes(c).edit().putString(OPEN, uri.toString()).apply();
      return uri;
    } catch (RuntimeException e) { return null; } // kein Speicher eingebunden
  }
  static Intent intent(Uri target) {
    Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, target).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
    i.setClipData(ClipData.newRawUri("", target)); // nur so gilt die Freigabe auch für EXTRA_OUTPUT
    return i;
  }
  /** Zurück aus der Kamera: Ist wirklich ein Foto da? Sonst den leeren Eintrag wegräumen. */
  static boolean taken(Context c, Uri target, boolean ok) {
    if (ok && !empty(c, target)) return true;
    drop(c, target);
    return false;
  }
  /** Verschickt oder verworfen. Liefert beim Behalten den Verweis. */
  static String settle(Context c, boolean keep) {
    String open = notes(c).getString(OPEN, null);
    if (open == null) return null;
    if (keep) notes(c).edit().remove(OPEN).apply(); else drop(c, Uri.parse(open));
    return keep ? open : null;
  }
  /** Nach dem Neustart: Endete die App, während die Kamera offen war, bleibt ein fertiges Foto, ein leerer Eintrag nicht. */
  static void tidy(Context c) {
    new Thread(() -> {
      String open = notes(c).getString(OPEN, null);
      if (open == null) return;
      if (empty(c, Uri.parse(open))) drop(c, Uri.parse(open)); else notes(c).edit().remove(OPEN).apply();
    }).start();
  }

  private static boolean empty(Context c, Uri uri) {
    try (AssetFileDescriptor f = c.getContentResolver().openAssetFileDescriptor(uri, "r")) { return f == null || f.getLength() == 0; } catch (Exception e) { return true; }
  }
  private static void drop(Context c, Uri uri) {
    try { c.getContentResolver().delete(uri, null, null); } catch (RuntimeException ignored) { /* schon weg */ }
    notes(c).edit().remove(OPEN).apply();
  }
}
