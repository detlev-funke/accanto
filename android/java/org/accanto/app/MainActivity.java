package org.accanto.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.FrameLayout;

/** The window: frame around the WebView, insets, keyboard, Back and answers to prompts. */
@SuppressWarnings("deprecation") // Android 10 does not know the new calls for insets yet
public final class MainActivity extends Activity {
  private FrameLayout frame;
  private Shell shell;
  private boolean started;

  @Override protected void attachBaseContext(Context base) { super.attachBaseContext(base); Memo.dress(this, base); }
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    shell = Shell.get(this);
    if (Memo.cover(this)) cover(true);
    frame = new FrameLayout(this);
    frame.setBackgroundColor(getColor(R.color.paper));
    frame.setOnApplyWindowInsetsListener((v, i) -> insets(i));
    setContentView(frame);
    if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
    else frame.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        | (getResources().getBoolean(R.bool.light) ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0));
    // On rotating, switching to dark or opening from “Recents” the same intent comes again: do not run it again
    boolean fresh = state == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0;
    if (fresh) follow(getIntent()); else shell.open(null);
    shell.attach(this);
  }

  /** Invite link, tapped notification or something shared. */
  private void follow(Intent i) {
    shell.open(i.getData() == null ? null : Shell.link(i.getData()));
    String path = i.getStringExtra(Notes.PATH);
    if (path != null && path.length() < 2000) { shell.forget(); shell.bridge.open(path); }
    Shared s = Shared.of(this, i);
    if (s != null) { shell.forget(); shell.bridge.open("share/" + s.id + (s.chat == null ? "" : "/" + s.chat)); }
  }

  /** With the app lock the overview of recent apps shows no picture of what is open. Before Android 13 that only works together with forbidding screenshots. */
  void cover(boolean on) {
    if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(!on);
    else if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
  }

  void show(WebView web) {
    if (web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
    web.setBackgroundColor(getColor(R.color.paper));
    frame.removeAllViews();
    frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
    web.requestFocus();
  }

  /** At the top and bottom the page draws under the bars; at the sides and above the keyboard the frame is inset. */
  private WindowInsets insets(WindowInsets i) {
    int left, top, right, bottom, keyboard;
    if (Build.VERSION.SDK_INT >= 30) {
      Insets bars = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
      left = bars.left; top = bars.top; right = bars.right; bottom = bars.bottom;
      keyboard = i.isVisible(WindowInsets.Type.ime()) ? i.getInsets(WindowInsets.Type.ime()).bottom : 0;
    } else {
      left = i.getSystemWindowInsetLeft(); top = i.getSystemWindowInsetTop(); right = i.getSystemWindowInsetRight();
      bottom = i.getStableInsetBottom(); keyboard = i.getSystemWindowInsetBottom() > bottom ? i.getSystemWindowInsetBottom() : 0;
    }
    frame.setPadding(left, 0, right, keyboard);
    float d = getResources().getDisplayMetrics().density;
    shell.insets(Math.round(top / d), keyboard > 0 ? 0 : Math.round(bottom / d));
    return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : i.consumeSystemWindowInsets().consumeDisplayCutout();
  }

  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); follow(i); }
  @Override protected void onStart() { super.onStart(); started = true; look(); }
  @Override protected void onStop() { super.onStop(); started = false; if (!isChangingConfigurations()) look(); }
  @Override protected void onUserLeaveHint() { super.onUserLeaveHint(); shell.small.leaving(this); }
  @Override public void onPictureInPictureModeChanged(boolean on, Configuration c) { super.onPictureInPictureModeChanged(on, c); look(); }
  /** In the small window (Small.java) someone sees the call, but not the chats. */
  private void look() { boolean small = isInPictureInPictureMode(); shell.look(started && !small, started && small); }
  @Override protected void onDestroy() { shell.detach(this); super.onDestroy(); }
  @Override public void onBackPressed() { shell.back(); }
  @Override protected void onActivityResult(int request, int result, Intent data) { shell.answer(result != RESULT_OK ? null : data == null ? new Intent() : data); }
  @Override public void onRequestPermissionsResult(int request, String[] rights, int[] results) { shell.answer(null); }
}
