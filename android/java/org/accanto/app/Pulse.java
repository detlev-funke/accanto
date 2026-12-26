package org.accanto.app;

import android.os.Handler;
import android.os.Looper;
import org.accanto.link.Budget;

/** Fragt die Seite jede Minute, ob sie noch läuft. Steht sie im Hintergrund still, käme nichts mehr an: Dann wird sie neu geladen. Haupt-Thread. */
final class Pulse {
  private static final long EVERY = 60_000, ANSWER = 10_000;
  private final Shell shell;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final Budget restarts = new Budget(2, 30 * 60_000);
  private int asked, answered, missed;

  Pulse(Shell shell) { this.shell = shell; main.postDelayed(this::beat, EVERY); }

  private void beat() {
    main.postDelayed(this::beat, EVERY);
    if (!shell.isLoaded()) { missed = 0; return; }
    int turn = ++asked;
    shell.ask("1", x -> { answered = turn; if (missed > 0) Trail.note("Seite", "antwortet wieder"); missed = 0; });
    main.postDelayed(() -> {
      if (answered == turn || !shell.isLoaded()) return;
      Trail.note("Seite", "antwortet nicht, zum " + ++missed + ". Mal, " + (shell.isVisible() ? "sichtbar" : "im Hintergrund"));
      if (missed < 2 || shell.isVisible() || !restarts.take(android.os.SystemClock.elapsedRealtime())) return;
      missed = 0;
      shell.restart();
    }, ANSWER);
  }
}
