package org.accanto.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.WebView;
import android.widget.FrameLayout;

/** Das Fenster: Rahmen um die WebView, Ränder, Tastatur, Zurück und Antworten auf Rückfragen. */
@SuppressWarnings("deprecation") // Android 10 kennt die neuen Aufrufe für Ränder noch nicht
public final class MainActivity extends Activity {
  private FrameLayout frame;
  private Shell shell;

  @Override protected void attachBaseContext(Context base) { super.attachBaseContext(base); Memo.dress(this, base); }
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    shell = Shell.get(this);
    frame = new FrameLayout(this);
    frame.setBackgroundColor(getColor(R.color.paper));
    frame.setOnApplyWindowInsetsListener((v, i) -> insets(i));
    setContentView(frame);
    if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
    else frame.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        | (getResources().getBoolean(R.bool.light) ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0));
    // Beim Drehen, Umschalten auf Dunkel oder Öffnen aus „Zuletzt verwendet“ kommt dieselbe Absicht noch einmal: nicht wieder ausführen
    boolean fresh = state == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0;
    if (fresh) follow(getIntent()); else shell.open(null);
    shell.attach(this);
  }

  /** Einladungslink, angetippte Benachrichtigung oder etwas Geteiltes. */
  private void follow(Intent i) {
    shell.open(i.getData() == null ? null : Shell.link(i.getData()));
    String path = i.getStringExtra(Notes.PATH);
    if (path != null && path.length() < 2000) { shell.forget(); shell.bridge.open(path); }
    Shared s = Shared.of(this, i);
    if (s != null) { shell.forget(); shell.bridge.open("share/" + s.id + (s.chat == null ? "" : "/" + s.chat)); }
  }

  void show(WebView web) {
    if (web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
    web.setBackgroundColor(getColor(R.color.paper));
    frame.removeAllViews();
    frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
    web.requestFocus();
  }

  /** Oben und unten zeichnet die Seite unter die Leisten; seitlich und über der Tastatur rückt der Rahmen ein. */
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
  @Override protected void onStart() { super.onStart(); shell.visible(true); }
  @Override protected void onStop() { super.onStop(); if (!isChangingConfigurations()) shell.visible(false); }
  @Override protected void onDestroy() { shell.detach(this); super.onDestroy(); }
  @Override public void onBackPressed() { shell.back(); }
  @Override protected void onActivityResult(int request, int result, Intent data) { shell.answer(result != RESULT_OK ? null : data == null ? new Intent() : data); }
  @Override public void onRequestPermissionsResult(int request, String[] rights, int[] results) { shell.answer(null); }
}
