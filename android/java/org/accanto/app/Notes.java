package org.accanto.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.os.Build;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;

/** Benachrichtigungen. */
final class Notes {
  static final String PATH = "org.accanto.path";
  private static final String MESSAGES = "nachrichten", BACKGROUND = "hintergrund", CALLS = "anrufe", SILENT = "lautlos";
  private static final int MESSAGE = 1;
  static final int SERVICE = 2;

  private static NotificationManager manager(Context c) {
    NotificationManager m = c.getSystemService(NotificationManager.class);
    if (m.getNotificationChannel(SILENT) == null) channels(c, m);
    return m;
  }
  private static void channels(Context c, NotificationManager m) {
    NotificationChannel a = new NotificationChannel(MESSAGES, Memo.word(c, "messages", "Nachrichten"), NotificationManager.IMPORTANCE_HIGH);
    NotificationChannel b = new NotificationChannel(BACKGROUND, Memo.word(c, "background", "Im Hintergrund erreichbar"), NotificationManager.IMPORTANCE_LOW);
    b.setShowBadge(false);
    NotificationChannel x = new NotificationChannel(CALLS, Memo.word(c, "calls", "Anrufe"), NotificationManager.IMPORTANCE_HIGH);
    x.setSound(Settings.System.DEFAULT_RINGTONE_URI, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
    x.enableVibration(true); x.setVibrationPattern(new long[]{0, 600, 400, 600, 1000});
    NotificationChannel s = new NotificationChannel(SILENT, Memo.word(c, "silent", "Lautlose Nachrichten"), NotificationManager.IMPORTANCE_LOW);
    m.createNotificationChannel(s); m.createNotificationChannel(a); m.createNotificationChannel(b); m.createNotificationChannel(x);
  }
  /** Gibt es die Kanäle schon, ändert Android nur ihren Namen. */
  static void renamed(Context c) { channels(c, c.getSystemService(NotificationManager.class)); }
  /** Weggewischt heißt weggewischt: Dann kommt sie erst wieder, wenn der Dienst neu startet. */
  static void refresh(Context c) {
    NotificationManager m = manager(c);
    for (StatusBarNotification n : m.getActiveNotifications()) if (n.getId() == SERVICE) { m.notify(SERVICE, background(c)); return; }
  }

  private static Notification.Builder builder(Context c, String channel, String tag, String path) {
    Intent open = new Intent(c, MainActivity.class).setIdentifier(tag).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    if (path != null) open.putExtra(PATH, path);
    return new Notification.Builder(c, channel).setSmallIcon(R.drawable.ic_note).setColor(c.getColor(R.color.brand)).setVisibility(Notification.VISIBILITY_PRIVATE)
        .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
  }

  /** still: Steht die Meldung schon da, ändert sich nur ihr Text, ohne Ton. silent: Wer sie schickt, möchte nicht stören. */
  static boolean show(Context c, String tag, String title, String text, String path, boolean still, boolean silent) {
    NotificationManager m = manager(c);
    if (!m.areNotificationsEnabled()) return false;
    m.notify(tag, MESSAGE, builder(c, silent ? SILENT : MESSAGES, tag, path).setContentTitle(title).setContentText(text)
        .setStyle(new Notification.BigTextStyle().bigText(text)).setCategory(Notification.CATEGORY_MESSAGE).setAutoCancel(true).setOnlyAlertOnce(still).build());
    return true;
  }
  /** Klingelt mit dem Rufton des Handys, bis jemand {@link #clear} ruft, höchstens so lange, wie eine Einladung gilt. */
  static boolean ring(Context c, String tag, String title, String text, String path) {
    NotificationManager m = manager(c);
    if (!m.areNotificationsEnabled()) return false;
    Notification n = builder(c, CALLS, tag, path).setContentTitle(title).setContentText(text).setCategory(Notification.CATEGORY_CALL).setOngoing(true).setTimeoutAfter(50_000).build();
    n.flags |= Notification.FLAG_INSISTENT;
    m.notify(tag, MESSAGE, n);
    return true;
  }
  /** Ohne tag: alle Nachrichten; die Dauer-Benachrichtigung des Dienstes bleibt. */
  static void clear(Context c, String tag) { if (tag.isEmpty()) manager(c).cancelAll(); else manager(c).cancel(tag, MESSAGE); }

  /** Ab Android 13 lässt sie sich wegwischen, der Dienst läuft weiter. Davor hält Android sie fest, dort führt ein Knopf zum Abschalten dieser Anzeige. */
  static Notification background(Context c) {
    manager(c);
    if (BackgroundService.isTalking()) return builder(c, BACKGROUND, "", null).setContentTitle(Memo.word(c, "talking", "Anruf läuft")).setOngoing(true).setCategory(Notification.CATEGORY_CALL).build();
    if (BackgroundService.isSharing()) return builder(c, BACKGROUND, "", null).setContentTitle(Memo.word(c, "sharing", "Du teilst deinen Standort")).setOngoing(true).setCategory(Notification.CATEGORY_SERVICE).build();
    Notification.Builder b = builder(c, BACKGROUND, "", null).setContentTitle(Memo.word(c, "title", "Accanto ist erreichbar")).setContentText(Memo.word(c, "text", "Nachrichten kommen auch im Hintergrund an."))
        .addAction(new Notification.Action.Builder(null, Memo.word(c, "stop", "Stopp"), PendingIntent.getService(c, 0, new Intent(c, BackgroundService.class).setAction(BackgroundService.STOP), PendingIntent.FLAG_IMMUTABLE)).build())
        .setCategory(Notification.CATEGORY_SERVICE);
    if (Build.VERSION.SDK_INT < 33) {
      Intent hide = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, BACKGROUND).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      b.addAction(new Notification.Action.Builder(null, Memo.word(c, "hide", "Ausblenden"), PendingIntent.getActivity(c, 1, hide, PendingIntent.FLAG_IMMUTABLE)).build());
    }
    return b.build();
  }
}
