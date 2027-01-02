package org.accanto.sprachprobe.core;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.function.BooleanSupplier;
import java.util.function.LongConsumer;

/** Downloads one file whose size and checksum are known beforehand. What is already there stays, and the next attempt goes on from there. */
public final class Fetch {
  /** The file is not what it should be; it has been deleted. */
  public static final class Wrong extends IOException { private static final long serialVersionUID = 1; Wrong() { super("checksum"); } }

  private final String url, sha256; private final long size;
  private final File whole, part;
  public Fetch(String url, long size, String sha256, File whole) { this.url = url; this.size = size; this.sha256 = sha256; this.whole = whole; part = new File(whole.getPath() + ".teil"); }

  /** Only gets its name once the checksum was right. */
  public boolean there() { return whole.length() == size; }
  public long loaded() { return there() ? size : Math.min(size, part.length()); }
  public void delete() { whole.delete(); part.delete(); }

  /** @return false: stopped, will go on from here next time */
  public boolean load(LongConsumer progress, BooleanSupplier stopped) throws IOException {
    if (there()) return true;
    if (part.length() > size) part.delete();
    if (part.length() < size && !more(progress, stopped)) return false;
    if (!sum(part).equals(sha256)) { part.delete(); throw new Wrong(); }
    if (!part.renameTo(whole)) throw new IOException("rename");
    return true;
  }
  private boolean more(LongConsumer progress, BooleanSupplier stopped) throws IOException {
    long at = part.length();
    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
    c.setConnectTimeout(20_000); c.setReadTimeout(30_000); c.setRequestProperty("Accept-Encoding", "identity");
    if (at > 0) c.setRequestProperty("Range", "bytes=" + at + "-");
    try {
      int code = c.getResponseCode();
      boolean goesOn = code == 206 && String.valueOf(c.getHeaderField("Content-Range")).startsWith("bytes " + at + "-");
      if (!goesOn && code != 200) throw new IOException("HTTP " + code);
      if (!goesOn) at = 0; // the server starts over
      try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part, goesOn)) {
        byte[] b = new byte[1 << 16];
        for (int n; (n = in.read(b)) >= 0; progress.accept(at)) {
          if ((at += n) > size) throw new IOException("too long");
          out.write(b, 0, n);
          if (stopped.getAsBoolean()) return false;
        }
      }
      if (at < size) throw new IOException("connection ended");
      return true;
    } finally { c.disconnect(); }
  }
  private static String sum(File f) throws IOException {
    try (InputStream in = new FileInputStream(f)) {
      MessageDigest d = MessageDigest.getInstance("SHA-256"); byte[] b = new byte[1 << 16];
      for (int n; (n = in.read(b)) >= 0; ) d.update(b, 0, n);
      StringBuilder out = new StringBuilder();
      for (byte x : d.digest()) out.append(String.format("%02x", x));
      return out.toString();
    } catch (NoSuchAlgorithmException e) { throw new IOException(e); }
  }
}
