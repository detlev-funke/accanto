package org.accanto.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.util.Base64;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Die letzten Chats im Teilen-Menü und beim langen Druck aufs Symbol, nur wenn eingeschaltet. Android bewahrt Name und Bild dafür selbst auf; die id sagt nichts über den Kontakt. */
final class Chats {
  static final int MOST = 4;
  private static final String CHAT = "org.accanto.app.CHAT";
  static boolean valid(String id) { return id != null && id.matches("[0-9a-f]{16}"); }

  /** Eine leere Liste räumt alles weg. */
  static void show(Context c, JSONArray list) throws JSONException, Bridge.Fail {
    ShortcutManager m = c.getSystemService(ShortcutManager.class);
    if (m == null) return;
    List<ShortcutInfo> all = new ArrayList<>();
    for (int i = 0; i < Math.min(list.length(), MOST); i++) {
      JSONObject o = list.getJSONObject(i);
      String id = o.getString("id"), name = o.getString("name").trim();
      if (!valid(id) || name.isEmpty()) throw new Bridge.Fail("args", "Unbekannter Chat.");
      byte[] d = Base64.decode(o.getString("icon"), Base64.DEFAULT);
      Bitmap icon = BitmapFactory.decodeByteArray(d, 0, d.length);
      if (icon == null || icon.getWidth() > 512 || icon.getHeight() > 512) throw new Bridge.Fail("args", "Das Bild ist nicht lesbar.");
      Intent open = new Intent(c, MainActivity.class).setAction(Intent.ACTION_VIEW).putExtra(Notes.PATH, "to/" + id);
      all.add(new ShortcutInfo.Builder(c, id).setShortLabel(name.length() > 40 ? name.substring(0, 40) : name).setIcon(Icon.createWithAdaptiveBitmap(icon))
          .setIntent(open).setCategories(Set.of(CHAT)).setLongLived(true).setRank(i).build());
    }
    List<String> gone = new ArrayList<>();
    for (ShortcutInfo s : m.getDynamicShortcuts()) if (all.stream().noneMatch(x -> x.getId().equals(s.getId()))) gone.add(s.getId());
    if (all.isEmpty()) m.removeAllDynamicShortcuts(); else m.setDynamicShortcuts(all);
    if (Build.VERSION.SDK_INT >= 30 && !gone.isEmpty()) m.removeLongLivedShortcuts(gone);
  }
  private Chats() {}
}
