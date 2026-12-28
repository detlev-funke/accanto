package org.accanto.app;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import javax.net.ssl.HttpsURLConnection;
import org.accanto.link.Release;

/**
 * Neue Fassungen von GitHub: nachsehen, laden, prüfen, Android übergeben. Ob installiert wird, fragt immer Android.
 * Angenommen wird nur eine neuere Fassung mit demselben Namen und demselben Signaturzertifikat; woher sie kam, ist dann gleich.
 * Alles außer {@link #confirm} abseits des Haupt-Threads.
 */
final class Update {
  static final class Fake extends Exception {}
  private static final String HOME = "https://github.com/detlev-funke/accanto/releases/";
  private static final long LIMIT = 100_000_000;
  private static final int WAIT = 20_000, STEP = 150;

  interface Progress { void at(double part); }
  private final Context app;
  Update(Context app) { this.app = app; }

  private File dir() { return new File(app.getCacheDir(), "update"); }
  private static HttpsURLConnection open(String url) throws IOException {
    HttpsURLConnection c = (HttpsURLConnection) new URL(url).openConnection();
    c.setConnectTimeout(WAIT); c.setReadTimeout(WAIT); c.setUseCaches(false);
    c.setRequestProperty("User-Agent", "Accanto"); // sonst nennt Android hier Handymodell und Version
    return c;
  }

  /** Die neueste Fassung, falls sie neuer ist als diese, sonst null. Die Adresse leitet auf die Seite des Releases weiter, mehr braucht es nicht. */
  String check() throws IOException, PackageManager.NameNotFoundException {
    HttpsURLConnection c = open(HOME + "latest");
    try {
      c.setInstanceFollowRedirects(false); c.setRequestMethod("HEAD");
      int code = c.getResponseCode();
      String v = code == 302 || code == 301 ? Release.at(c.getHeaderField("Location"), HOME) : null;
      if (v == null) throw new IOException("Antwort " + code);
      if (Release.code(v) > own()) return v;
      tidy(null); return null;
    } finally { c.disconnect(); }
  }

  /** Lädt und prüft. Was schon geprüft daliegt, wird nicht noch einmal geladen: Erlaubt jemand die Quelle, startet Android die App womöglich neu. */
  File load(String version, Progress progress) throws IOException, Fake, PackageManager.NameNotFoundException {
    long code = Release.code(version);
    if (code <= own()) throw new Fake();
    File done = new File(dir(), code + ".apk"), part = new File(dir(), code + ".teil");
    tidy(done);
    if (done.exists()) { if (genuine(done, code)) return done; drop(done); }
    if (!dir().isDirectory() && !dir().mkdirs()) throw new IOException("Kein Ordner");
    HttpsURLConnection c = open(HOME + "download/v" + version + "/accanto.apk");
    try {
      if (c.getResponseCode() != 200) throw new IOException("Antwort " + c.getResponseCode());
      long size = c.getContentLengthLong(), got = 0, told = 0;
      try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) {
        byte[] b = new byte[64 * 1024];
        for (int n; (n = in.read(b)) > 0; ) {
          if ((got += n) > LIMIT) throw new IOException("Zu groß");
          out.write(b, 0, n);
          if (size > 0 && SystemClock.elapsedRealtime() - told > STEP) { told = SystemClock.elapsedRealtime(); progress.at(Math.min(1, (double) got / size)); }
        }
      }
      if (size > 0 && got != size) throw new IOException("Unvollständig");
    } catch (IOException e) { drop(part); throw e; } finally { c.disconnect(); }
    if (!genuine(part, code)) { drop(part); throw new Fake(); }
    if (!part.renameTo(done)) { drop(part); throw new IOException("Umbenennen"); }
    return done;
  }

  /** Übergibt die Datei an Android; das meldet sich über {@link Answer} mit der Rückfrage. */
  @SuppressLint("UnspecifiedImmutableFlag")
  void install(File apk) throws IOException {
    PackageInstaller installer = app.getPackageManager().getPackageInstaller();
    for (PackageInstaller.SessionInfo old : installer.getMySessions()) try { installer.abandonSession(old.getSessionId()); } catch (SecurityException e) { Log.w("Accanto", "Alte Installation bleibt"); }
    PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    p.setAppPackageName(app.getPackageName()); p.setSize(apk.length());
    int id = installer.createSession(p);
    try (PackageInstaller.Session s = installer.openSession(id)) {
      try (InputStream in = new FileInputStream(apk); OutputStream out = s.openWrite("accanto", 0, apk.length())) {
        byte[] b = new byte[64 * 1024];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        s.fsync(out);
      }
      // Android trägt die Antwort in diesen Intent ein, deshalb veränderlich; er geht nur an die eigene, nicht exportierte Klasse
      int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
      s.commit(PendingIntent.getBroadcast(app, id, new Intent(app, Answer.class), flags).getIntentSender());
    }
  }

  /** Was Android zur Installation sagt */
  public static final class Answer extends BroadcastReceiver {
    @SuppressWarnings("deprecation") // die neue Form gibt es erst ab Android 13
    @Override public void onReceive(Context c, Intent i) {
      int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
      Shell shell = Shell.get(c);
      if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) { Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT); shell.bridge.update(ask != null && shell.start(ask) ? "asked" : "failed"); }
      else if (status != PackageInstaller.STATUS_SUCCESS) {
        Log.w("Accanto", "Update: Status " + status);
        shell.bridge.update(status == PackageInstaller.STATUS_FAILURE_ABORTED ? "aborted" : "failed");
      }
    }
  }

  // ---- Prüfen ----

  private long own() throws PackageManager.NameNotFoundException { return app.getPackageManager().getPackageInfo(app.getPackageName(), 0).getLongVersionCode(); }

  @SuppressWarnings("deprecation") // Android 10 liest die Signatur einer Datei nur mit GET_SIGNATURES
  private boolean genuine(File f, long code) throws PackageManager.NameNotFoundException {
    int how = PackageManager.GET_SIGNING_CERTIFICATES | PackageManager.GET_SIGNATURES;
    PackageManager pm = app.getPackageManager();
    PackageInfo there = pm.getPackageArchiveInfo(f.getPath(), how), here = pm.getPackageInfo(app.getPackageName(), how);
    return there != null && app.getPackageName().equals(there.packageName) && there.getLongVersionCode() == code && !signers(here).isEmpty() && signers(here).equals(signers(there));
  }
  @SuppressWarnings("deprecation")
  private static Set<Signature> signers(PackageInfo p) {
    Signature[] all = p.signingInfo != null ? p.signingInfo.getApkContentsSigners() : p.signatures;
    return all == null ? Set.of() : new HashSet<>(Arrays.asList(all));
  }
  /** @param keep diese Datei bleibt */
  private void tidy(File keep) { File[] old = dir().listFiles(); if (old != null) for (File f : old) if (!f.equals(keep)) drop(f); }
  private static void drop(File f) { if (!f.delete() && f.exists()) Log.w("Accanto", "Update liegt noch da"); }
}
