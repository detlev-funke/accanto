package org.accanto.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;
import java.util.List;

/** Farbe des Symbols auf dem Startbildschirm. Android kennt nur feste Bilder: Je Farbe steht ein Eintrag im Manifest, genau einer ist eingeschaltet. */
final class Symbol {
  static final List<String> ALL = List.of("pflaume", "nacht", "petrol", "wald", "terrakotta", "schwarz", "pink", "orange", "gelb", "tuerkis", "rose", "hell");

  /** Erst einschalten, dann ausschalten: So steht zu jeder Zeit mindestens eins auf dem Startbildschirm. */
  static void set(Context c, String id) {
    turn(c, id, true);
    for (String other : ALL) if (!other.equals(id)) turn(c, other, false);
  }

  private static void turn(Context c, String id, boolean on) {
    PackageManager p = c.getPackageManager();
    ComponentName name = new ComponentName(c, "org.accanto.app.symbol." + id);
    int now = p.getComponentEnabledSetting(name), want = on ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
    boolean is = now == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT ? id.equals(ALL.get(0)) : now == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    if (is != on) p.setComponentEnabledSetting(name, want, PackageManager.DONT_KILL_APP);
  }

  private Symbol() {}
}
