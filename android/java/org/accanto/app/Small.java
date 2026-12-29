package org.accanto.app;

import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.util.Rational;
import java.util.List;

/** Small window (picture in picture): a video call stays on top when someone switches to another app. The page says when ({@link #wish}); it draws the content itself. Main thread. */
final class Small {
  private static final double WIDEST = 2.39; // Android refuses anything wider or taller
  private static final int PATIENCE = 800;

  private final Shell shell;
  private boolean on, muted;
  private int wide = 3, high = 4;
  private String mic = "", end = "";

  Small(Shell shell) { this.shell = shell; }

  /** @param w,h aspect ratio of the picture; mic, end: labels of the buttons */
  void wish(MainActivity a, boolean on, int w, int h, boolean muted, String mic, String end) {
    this.on = on; this.muted = muted; this.mic = mic; this.end = end;
    if (w > 0 && h > 0) { wide = w; high = h; }
    tell(a);
    if (!on && a != null && a.isInPictureInPictureMode()) leave(a);
  }
  /** From Android 12 the system opens the window by itself when someone leaves the app. */
  void tell(MainActivity a) {
    if (a == null || !fits(a)) return;
    try { a.setPictureInPictureParams(params(a)); } catch (IllegalStateException | IllegalArgumentException e) { Log.w("Accanto", "Small window", e); }
  }
  /** Before that the app has to ask for it at the moment of leaving. */
  void leaving(MainActivity a) {
    if (!on || Build.VERSION.SDK_INT >= 31 || shell.asking() || !fits(a)) return;
    enter(a);
  }
  /** @return false if there is no small window right now, for example because it is turned off in Android's settings */
  boolean enter(MainActivity a) {
    if (!on || a == null || !fits(a)) return false;
    try { return a.enterPictureInPictureMode(params(a)); } catch (IllegalStateException | IllegalArgumentException e) { Log.w("Accanto", "Small window", e); return false; }
  }
  /** The call is over: the window goes away. If Android does not put it aside, the activity ends; the page lives on in the shell. */
  private void leave(MainActivity a) {
    a.moveTaskToBack(true);
    new Handler(Looper.getMainLooper()).postDelayed(() -> { if (!on && !a.isFinishing() && a.isInPictureInPictureMode()) a.finish(); }, PATIENCE);
  }

  private static boolean fits(Context c) { return c.getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE); }
  private PictureInPictureParams params(Context c) {
    double k = (double) wide / high;
    Rational shape = k > WIDEST ? new Rational(238, 100) : k < 1 / WIDEST ? new Rational(100, 238) : new Rational(wide, high);
    PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(shape)
        .setActions(!on ? List.of() : List.of(button(c, 1, "mic", muted ? R.drawable.ic_mic_off : R.drawable.ic_mic, mic), button(c, 2, "end", R.drawable.ic_hangup, end)));
    if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(on).setSeamlessResizeEnabled(false);
    return b.build();
  }
  private static RemoteAction button(Context c, int code, String key, int icon, String label) {
    Intent i = new Intent(c, Press.class).setData(Uri.fromParts("knopf", key, null));
    return new RemoteAction(Icon.createWithResource(c, icon), label, label, PendingIntent.getBroadcast(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
  }

  /** The buttons in the small window */
  public static final class Press extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) { if (i.getData() != null) Shell.get(c).bridge.press(i.getData().getSchemeSpecificPart()); }
  }
}
