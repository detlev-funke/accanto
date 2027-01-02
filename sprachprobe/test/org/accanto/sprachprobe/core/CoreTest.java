package org.accanto.sprachprobe.core;

import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;

/** What can be checked without a phone.  CoreTest <library> <model> <pcm> runs the recogniser itself. */
final class CoreTest {
  interface Test { void run() throws Exception; }
  private static int bad;
  private static void test(String name, Test t) { try { t.run(); System.out.println("ok    " + name); } catch (Throwable e) { bad++; System.out.println("FEHL  " + name + ": " + e); } }
  private static void same(Object got, Object want) { if (!got.equals(want)) throw new AssertionError(got + " statt " + want); }
  private static void must(boolean x, String why) { if (!x) throw new AssertionError(why); }

  public static void main(String[] args) throws Exception {
    if (args.length == 3) { real(args); return; }
    test("Stücke: nichts geht verloren, geschnitten wird in der Pause", CoreTest::pieces);
    test("Abtastrate: Länge, Höhe und Lautstärke bleiben, zu hohe Töne verschwinden", CoreTest::rates);
    test("Laden: fortsetzen, neu anfangen, Prüfsumme, anhalten", CoreTest::fetch);
    test("Prozessor: nur was alle Kerne können", CoreTest::variants);
    test("Ergebnis: Grenzen, und der Text bleibt ohne Häkchen hier", CoreTest::result);
    System.exit(bad == 0 ? 0 : 1);
  }

  private static byte[] bytes(short[] s) { byte[] b = new byte[s.length * 2]; for (int i = 0; i < s.length; i++) { b[2 * i] = (byte) s[i]; b[2 * i + 1] = (byte) (s[i] >> 8); } return b; }
  private static void pieces() throws IOException {
    int r = Pieces.RATE; short[] all = new short[70 * r];
    for (int i = 0; i < all.length; i++) all[i] = (short) (i % 2 == 0 ? 9000 : -9000 - i % 7);
    for (int t : new int[]{25, 48}) Arrays.fill(all, t * r, t * r + r / 2, (short) 3);
    Pieces p = new Pieces(new ByteArrayInputStream(bytes(all)), 28); List<short[]> got = new ArrayList<>(); for (short[] x; (x = p.next()) != null; ) got.add(x);
    short[] back = new short[all.length]; int at = 0; for (short[] x : got) { System.arraycopy(x, 0, back, at, x.length); at += x.length; must(x.length <= 28 * r, "zu lang"); }
    must(at == all.length && Arrays.equals(all, back), "verändert"); same(got.size(), 3);
    must(got.get(0).length > 25 * r && got.get(0).length < 25.5 * r, "nicht in der Pause"); int second = got.get(0).length + got.get(1).length; must(second > 48 * r && second < 48.5 * r, "nicht in der Pause");
    must(new Pieces(new ByteArrayInputStream(new byte[0]), 28).next() == null, "leer");
    same(new Pieces(new ByteArrayInputStream(new byte[]{1, 0, 9}), 28).next().length, 1);
  }

  private static double level(short[] x, double hertz) { double a = 0, b = 0; int from = 1600, to = x.length - 1600; for (int i = from; i < to; i++) { double w = 2 * Math.PI * hertz * i / Pieces.RATE; a += x[i] * Math.cos(w); b += x[i] * Math.sin(w); } return 2 * Math.hypot(a, b) / (to - from); }
  private static short[] tone(int rate, double hertz) {
    Resampler r = new Resampler(rate); ByteArrayOutputStream out = new ByteArrayOutputStream(); short[] in = new short[1000];
    for (int at = 0; at < 2 * rate; at += in.length) { int n = Math.min(in.length, 2 * rate - at); for (int i = 0; i < n; i++) in[i] = (short) (10_000 * Math.sin(2 * Math.PI * hertz * (at + i) / rate)); out.writeBytes(bytes(r.add(in, n))); }
    out.writeBytes(bytes(r.end())); byte[] b = out.toByteArray(); short[] s = new short[b.length / 2]; for (int i = 0; i < s.length; i++) s[i] = (short) (b[2 * i] & 0xff | b[2 * i + 1] << 8); return s;
  }
  private static void rates() {
    for (int rate : new int[]{8000, 11_025, 16_000, 22_050, 24_000, 44_100, 48_000, 96_000}) {
      short[] low = tone(rate, 1000); must(Math.abs(low.length - 32_000) <= 2, rate + ": Länge " + low.length); must(Math.abs(level(low, 1000) - 10_000) < 100, rate + ": " + level(low, 1000));
      if (rate > 24_000) { short[] high = tone(rate, 10_000); int most = 0; for (int i = 1600; i < high.length - 1600; i++) most = Math.max(most, Math.abs(high[i])); must(most < 50, rate + ": zu hoher Ton bleibt, " + most); }
    }
  }

  private static void fetch() throws Exception {
    byte[] file = new byte[300_000]; for (int i = 0; i < file.length; i++) file[i] = (byte) (i * 31 >> 3);
    String sum = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(file)); List<String> asked = new ArrayList<>(); boolean[] ranges = {true}; int[] cut = {Integer.MAX_VALUE};
    HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    s.createContext("/weg", x -> { x.getResponseHeaders().add("Location", "/datei"); x.sendResponseHeaders(302, -1); x.close(); });
    s.createContext("/datei", x -> {
      String range = x.getRequestHeaders().getFirst("Range"); asked.add(String.valueOf(range)); int from = range == null || !ranges[0] ? 0 : Integer.parseInt(range.replaceAll("\\D", ""));
      if (from > 0) x.getResponseHeaders().add("Content-Range", "bytes " + from + "-" + (file.length - 1) + "/" + file.length);
      x.sendResponseHeaders(from > 0 ? 206 : 200, 0); int n = Math.min(cut[0], file.length - from); x.getResponseBody().write(file, from, n); x.close();
    });
    s.start(); Path dir = Files.createTempDirectory("probe"); File to = dir.resolve("modell").toFile(); String url = "http://127.0.0.1:" + s.getAddress().getPort() + "/weg";
    try {
      Fetch f = new Fetch(url, file.length, sum, to); long[] last = {0};
      must(!f.load(n -> last[0] = n, () -> last[0] > 100_000), "nicht angehalten"); long there = f.loaded(); must(there > 90_000 && there < file.length && !f.there(), "Stand " + there);
      must(f.load(n -> last[0] = n, () -> false) && f.there(), "nicht fertig"); same(asked, List.of("null", "bytes=" + there + "-")); must(Arrays.equals(Files.readAllBytes(to.toPath()), file), "verändert"); same(last[0], (long) file.length);
      f.load(n -> { }, () -> false); same(asked.size(), 2); f.delete(); same(f.loaded(), 0L);
      cut[0] = 50_000; try { f.load(n -> { }, () -> false); must(false, "zu kurz und trotzdem fertig"); } catch (IOException e) { same(f.loaded(), 50_000L); }
      cut[0] = Integer.MAX_VALUE; ranges[0] = false; must(f.load(n -> { }, () -> false), "Server ohne Fortsetzen"); must(Arrays.equals(Files.readAllBytes(to.toPath()), file), "doppelt"); f.delete();
      try { new Fetch(url, file.length, "00", to).load(n -> { }, () -> false); must(false, "falsche Prüfsumme"); } catch (Fetch.Wrong e) { same(f.loaded(), 0L); }
      try { new Fetch(url, 1000, sum, to).load(n -> { }, () -> false); must(false, "zu lang"); } catch (IOException e) { must(!to.exists(), "da"); }
    } finally { s.stop(0); f(dir); }
  }
  private static void f(Path dir) throws IOException { for (File x : dir.toFile().listFiles()) x.delete(); Files.delete(dir); }

  private static void variants() {
    String full = "Features\t: fp asimd fphp asimdhp asimddp bf16 i8mm", half = "Features\t: fp asimd fphp asimdhp asimddp", old = "Features\t: fp asimd crc32";
    same(Native.variant("processor : 0\n" + full + "\nprocessor : 1\n" + full), "_i8mm"); same(Native.variant(full + "\n" + half), "_dot"); same(Native.variant(half + "\n" + old), ""); same(Native.variant("leer"), "");
  }

  private static void result() {
    Result r = new Result(); r.soundMs = 60_000; r.hearMs = 20_000; r.peakMb = 900; r.openMs = 5000; r.warm = 1; r.text = "Geheimnis"; r.before = "Verraten"; same(r.total(), Result.Mark.GOOD);
    r.hearMs = 20_001; same(r.total(), Result.Mark.EDGE); r.hearMs = 41_000; same(r.total(), Result.Mark.BAD); r.hearMs = 1000; r.peakMb = 1101; same(r.total(), Result.Mark.BAD); r.peakMb = 800; r.warm = 3; same(r.total(), Result.Mark.BAD); r.warm = -1; same(r.total(), Result.Mark.GOOD);
    must(!r.share(false).contains("Geheimnis") && !r.share(false).contains("Verraten"), "Text verraten"); must(r.share(true).contains("Geheimnis") && r.share(true).contains("Verraten"), "Text fehlt");
    r.ended = "Arbeitsspeicher"; same(r.total(), Result.Mark.BAD); must(r.share(false).contains("Abgebrochen: Arbeitsspeicher"), "Abbruch fehlt"); same(Hearing.peak("VmPeak:\t 9 kB\nVmHWM:\t  691200 kB\n"), 675);
  }

  private static void real(String[] args) throws IOException {
    System.load(new File(args[0]).getAbsolutePath());
    Hearing h = Hearing.run(args[1], new File(args[2]), 4, p -> System.err.print(p + " % "));
    Result r = new Result(); r.soundMs = h.soundMs; r.openMs = h.openMs; r.hearMs = h.hearMs; r.text = h.text; r.peakMb = Hearing.peak(Files.readString(Path.of("/proc/self/status")));
    System.err.println(); System.out.println(String.join("\n", r.numbers()) + "\n" + h.text);
  }
}
