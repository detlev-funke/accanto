package org.accanto.sprachprobe.core;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** What came out of a run, what that means, and what may be passed on. The limits were set before the first measurement; they are explained in LIESMICH.md. */
public final class Result {
  public enum Mark { GOOD("passt"), EDGE("grenzwertig"), BAD("zu viel"); public final String word; Mark(String word) { this.word = word; } }
  public enum Winner { NEW("das neue Modell"), SAME("beide gleich gut"), OLD("die eingebaute Erkennung"); public final String word; Winner(String word) { this.word = word; } }
  public static final int TEMPO_GOOD = 20, TEMPO_EDGE = 40, MEMORY_GOOD = 900, MEMORY_EDGE = 1100, OPEN_GOOD = 5, OPEN_EDGE = 10, SHORTEST = 20; // seconds per minute, MB, seconds, seconds

  public String phone = "", chip = "", android = "", app = "", library = "", text = "", before = "";
  public int ramMb, freeMb, cores, threads, peakMb, warm = -1; // warm: PowerManager.THERMAL_STATUS_…
  public long soundMs, openMs, hearMs, beforeMs;
  public String ended; // null: went through, otherwise why not
  public Winner winner;

  /** Seconds of computing per minute of sound */
  public double tempo() { return soundMs == 0 ? 0 : hearMs * 60. / soundMs; }
  public boolean tooShort() { return soundMs < SHORTEST * 1000; }
  private static Mark mark(double x, int good, int edge) { return x <= good ? Mark.GOOD : x <= edge ? Mark.EDGE : Mark.BAD; }
  public Mark tempoMark() { return mark(tempo(), TEMPO_GOOD, TEMPO_EDGE); }
  public Mark memoryMark() { return mark(peakMb, MEMORY_GOOD, MEMORY_EDGE); }
  public Mark openMark() { return mark(openMs / 1000., OPEN_GOOD, OPEN_EDGE); }
  public Mark warmMark() { return mark(warm, 1, 2); }
  /** The worst one counts. */
  public Mark total() {
    if (ended != null) return Mark.BAD;
    Mark worst = Mark.GOOD;
    for (Mark m : List.of(tempoMark(), memoryMark(), openMark(), warmMark())) if (m.compareTo(worst) > 0) worst = m;
    return worst;
  }

  private static String number(double x) { return String.format(Locale.GERMANY, "%.1f", x); }
  private static String length(long ms) { long s = Math.round(ms / 1000.); return String.format(Locale.GERMANY, "%d:%02d", s / 60, s % 60); }
  private static String warmth(int w) { return w < 0 ? "unbekannt" : w == 0 ? "keine" : w == 1 ? "leicht" : w == 2 ? "mittel" : "stark"; }

  public List<String> numbers() {
    List<String> out = new ArrayList<>();
    out.add("Aufnahme: " + length(soundMs) + " min" + (tooShort() ? " (kurz, das Tempo ist ungenau)" : ""));
    if (ended != null) { out.add("Abgebrochen: " + ended); return out; }
    out.add("Rechenzeit je Minute Ton: " + number(tempo()) + " s – " + tempoMark().word);
    out.add("Höchster Speicherbedarf: " + peakMb + " MB – " + memoryMark().word);
    out.add("Modell öffnen: " + number(openMs / 1000.) + " s – " + openMark().word);
    out.add("Erwärmung: " + warmth(warm) + (warm < 0 ? "" : " – " + warmMark().word));
    if (beforeMs > 0) out.add("Eingebaute Erkennung: " + number(beforeMs * 60. / Math.max(1, soundMs)) + " s je Minute Ton");
    return out;
  }
  public List<String> device() {
    return List.of("Handy: " + phone, "Prozessor: " + chip + ", " + cores + " Kerne, " + threads + " benutzt, Fassung „" + (library.isEmpty() ? "einfach" : library.substring(1)) + "“",
        "Arbeitsspeicher: " + number(ramMb / 1024.) + " GB, davon frei " + number(freeMb / 1024.) + " GB", "Android " + android);
  }
  /** What is passed on: measurements. What was said only with `texts`. */
  public String share(boolean texts) {
    List<String> out = new ArrayList<>(); out.add("Sprachprobe " + app); out.addAll(device()); out.addAll(numbers());
    if (winner != null) out.add("Besserer Text: " + winner.word);
    out.add("Zusammen: " + total().word);
    if (texts) { out.add("\nNeues Modell:\n" + text); out.add("\nEingebaute Erkennung:\n" + before); }
    return String.join("\n", out);
  }
}
