package org.accanto.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;

/** Benachrichtigungen. */
final class Notes {
  static final String PATH = "org.accanto.path";
  private static final String MESSAGES = "nachrichten", BACKGROUND = "hintergrund";
  private static final int MESSAGE = 1;
  static final int SERVICE = 2;

  private static NotificationManager manager(Context c) {
    NotificationManager m = c.getSystemService(NotificationManager.class);
    if (m.getNotificationChannel(MESSAGES) == null) {
      NotificationChannel a = new NotificationChannel(MESSAGES, "Nachrichten", NotificationManager.IMPORTANCE_HIGH);
      NotificationChannel b = new NotificationChannel(BACKGROUND, "Im Hintergrund erreichbar", NotificationManager.IMPORTANCE_LOW);
      b.setShowBadge(false);
      m.createNotificationChannel(a); m.createNotificationChannel(b);
    }
    return m;
  }

  private static Notification.Builder builder(Context c, String channel, String tag, String path) {
    Intent open = new Intent(c, MainActivity.class).setIdentifier(tag).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    if (path != null) open.putExtra(PATH, path);
    return new Notification.Builder(c, channel).setSmallIcon(R.drawable.ic_note).setColor(c.getColor(R.color.brand)).setVisibility(Notification.VISIBILITY_PRIVATE)
        .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
  }

  /** still: Steht die Meldung schon da, ändert sich nur ihr Text, ohne Ton. */
  static boolean show(Context c, String tag, String title, String text, String path, boolean still) {
    NotificationManager m = manager(c);
    if (!m.areNotificationsEnabled()) return false;
    m.notify(tag, MESSAGE, builder(c, MESSAGES, tag, path).setContentTitle(title).setContentText(text)
        .setStyle(new Notification.BigTextStyle().bigText(text)).setCategory(Notification.CATEGORY_MESSAGE).setAutoCancel(true).setOnlyAlertOnce(still).build());
    return true;
  }
  /** Ohne tag: alle Nachrichten; die Dauer-Benachrichtigung des Dienstes bleibt. */
  static void clear(Context c, String tag) { if (tag.isEmpty()) manager(c).cancelAll(); else manager(c).cancel(tag, MESSAGE); }

  static Notification background(Context c) {
    manager(c);
    return builder(c, BACKGROUND, "", null).setContentTitle("Accanto ist erreichbar").setContentText("Nachrichten kommen auch im Hintergrund an.")
        .setOngoing(true).setCategory(Notification.CATEGORY_SERVICE).build();
  }
}
