package org.accanto.app;

import android.os.Handler;
import android.os.Looper;
import org.accanto.link.Budget;

/** Asks the page every minute whether it is still running. If it stood still in the background, nothing would arrive any more: then it is reloaded. Main thread. */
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
    shell.ask("1", x -> { answered = turn; if (missed > 0) Trail.note("Page", "answers again"); missed = 0; });
    main.postDelayed(() -> {
      if (answered == turn || !shell.isLoaded()) return;
      Trail.note("Page", "no answer, count " + ++missed + ", " + (shell.isVisible() ? "visible" : "in the background"));
      if (missed < 2 || shell.isVisible() || !restarts.take(android.os.SystemClock.elapsedRealtime())) return;
      missed = 0;
      shell.restart();
    }, ANSWER);
  }
}
