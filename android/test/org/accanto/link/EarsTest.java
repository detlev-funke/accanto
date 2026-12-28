package org.accanto.link;

import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

/** Mithören an einem echten Relay (dev/server.mjs). Aufruf durch test/mithoeren.test.mjs: Zeilen hinein, Zeilen heraus. */
public final class EarsTest {
  public static void main(String[] args) throws Exception {
    Ear.forbidden = Thread.currentThread(); // wie der Hauptthread unter Android
    AtomicInteger news = new AtomicInteger();
    Ears ears = new Ears(List.of(args[0].split(",")), List.of(args[1]), args[2], new Ears.Owner() {
      @Override public void ready(int live) { say("bereit " + live); }
      @Override public void news() { say("neu " + news.incrementAndGet()); }
      @Override public void slow() { say("abgleich"); }
    }, () -> System.currentTimeMillis() / 1000);
    ears.start();
    java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(System.in));
    for (String line; (line = in.readLine()) != null; ) switch (line) {
      case "netz": ears.again(); break;
      case "sparsam": ears.thrifty(1); break;
      case "zwei": ears.thrifty(2); break;
      case "runde": ears.round(); break;
      case "alle": ears.thrifty(0); break;
      case "ping": ears.ping(0); break;
      case "genug": ears.enough(); break;
      default: ears.close(); say("zu"); return;
    }
  }
  private static synchronized void say(String s) { System.out.println(s); System.out.flush(); }
}
