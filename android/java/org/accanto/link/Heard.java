package org.accanto.link;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** Puts together interim results of the speech recognition. Some start over after a pause in speech and forget what came before. Like Heard in Pieces.swift. */
public final class Heard {
  private String done = "";
  private List<String> before = List.of(), now = List.of();
  private boolean ended;

  public String text() {
    List<String> all = new ArrayList<>();
    if (!done.isEmpty()) all.add(done);
    all.addAll(before); all.addAll(now);
    return String.join(" ", all);
  }
  /** @param end The recogniser considers the sentence finished. */
  public void hear(String text, boolean end) {
    List<String> next = text.isBlank() ? List.of() : List.of(text.trim().split("\\s+"));
    if (next.isEmpty()) { ended |= end; return; }
    if (!before.isEmpty() && next.size() >= before.size() && same(next, before, 3)) before = List.of(); // everything at once after all
    else if (!now.isEmpty() && (ended ? !same(next, now, 1) || next.size() < now.size() : next.size() * 2 <= now.size())) { List<String> both = new ArrayList<>(before); both.addAll(now); before = both; }
    now = next; ended = end;
  }
  /** This segment is finished, the next one starts from scratch. */
  public void settle() { done = text(); before = now = Collections.emptyList(); ended = false; }

  private static boolean same(List<String> a, List<String> b, int n) { return plain(a, n).equals(plain(b, n)); }
  private static List<String> plain(List<String> x, int n) {
    List<String> out = new ArrayList<>();
    for (String s : x.subList(0, Math.min(n, x.size()))) out.add(s.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}]", ""));
    return out;
  }
}
