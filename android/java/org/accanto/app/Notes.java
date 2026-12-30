package org.accanto.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;

/** Notifications. */
final class Notes {
  static final String PATH = "org.accanto.path";
  private static final String BACKGROUND = "hintergrund", CALLS = "anrufe", SILENT = "lautlos";
  private static final String STILL = "nachrichten"; // for messages up to version 0.2.0.209, without vibration
  private static final int MESSAGE = 1;
  static final int SERVICE = 2;

  private static NotificationManager manager(Context c) {
    NotificationManager m = c.getSystemService(NotificationManager.class);
    if (m.getNotificationChannel(Memo.channel(c)) == null) channels(c, m);
    return m;
  }
  private static void channels(Context c, NotificationManager m) {
    String id = Memo.channel(c); NotificationChannel a = m.getNotificationChannel(id);
    if (a == null) { messages(c, m, id, m.getNotificationChannel(STILL), true); m.deleteNotificationChannel(STILL); }
    else { a.setName(Memo.word(c, "messages", "Messages")); m.createNotificationChannel(a); }
    NotificationChannel b = new NotificationChannel(BACKGROUND, Memo.word(c, "background", "Reachable in the background"), NotificationManager.IMPORTANCE_LOW);
    b.setShowBadge(false);
    NotificationChannel x = new NotificationChannel(CALLS, Memo.word(c, "calls", "Calls"), NotificationManager.IMPORTANCE_HIGH);
    x.setSound(Settings.System.DEFAULT_RINGTONE_URI, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
    x.enableVibration(true); x.setVibrationPattern(new long[]{0, 600, 400, 600, 1000});
    NotificationChannel s = new NotificationChannel(SILENT, Memo.word(c, "silent", "Silent messages"), NotificationManager.IMPORTANCE_LOW);
    m.createNotificationChannel(s); m.createNotificationChannel(b); m.createNotificationChannel(x);
  }
  /** Whether a channel vibrates is fixed once it exists, only the user can still change it in Android. So a change means a new channel; what someone has set on the old one stays. */
  private static void messages(Context c, NotificationManager m, String id, NotificationChannel old, boolean vibrate) {
    NotificationChannel a = new NotificationChannel(id, Memo.word(c, "messages", "Messages"), old == null ? NotificationManager.IMPORTANCE_HIGH : old.getImportance());
    if (old != null) {
      a.setSound(old.getSound(), old.getAudioAttributes()); a.setShowBadge(old.canShowBadge()); a.setLockscreenVisibility(old.getLockscreenVisibility()); a.enableLights(old.shouldShowLights());
      if (old.getVibrationPattern() != null) a.setVibrationPattern(old.getVibrationPattern());
    }
    a.enableVibration(vibrate); // last, because a pattern would decide about it too
    m.createNotificationChannel(a);
  }
  static boolean vibrates(Context c) { return manager(c).getNotificationChannel(Memo.channel(c)).shouldVibrate(); }
  static void vibrate(Context c, boolean on) {
    NotificationManager m = manager(c); String was = Memo.channel(c); NotificationChannel old = m.getNotificationChannel(was);
    if (old.shouldVibrate() == on) return;
    String id = Memo.nextChannel(c); // never one from before: Android would bring that back with its old settings
    messages(c, m, id, old, on); m.deleteNotificationChannel(was);
  }
  /** If the channels already exist, Android only changes their name. */
  static void renamed(Context c) { channels(c, c.getSystemService(NotificationManager.class)); }
  /** Swiped away means swiped away: it then only returns when the service restarts. */
  static void refresh(Context c) {
    NotificationManager m = manager(c);
    for (StatusBarNotification n : m.getActiveNotifications()) if (n.getId() == SERVICE) { m.notify(SERVICE, background(c)); return; }
  }

  private static Notification.Builder builder(Context c, String channel, String tag, String path) {
    Intent open = new Intent(c, MainActivity.class).setIdentifier(tag).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    if (path != null) open.putExtra(PATH, path);
    return new Notification.Builder(c, channel).setSmallIcon(channel.equals(BACKGROUND) ? R.drawable.ic_note : R.drawable.ic_new).setColor(c.getColor(R.color.brand)).setVisibility(Notification.VISIBILITY_PRIVATE)
        .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
  }

  /** still: if the notification is already there, only its text changes, without sound. silent: whoever sends it does not want to disturb. game: only invites and moves, no message. */
  static boolean show(Context c, String tag, String title, String text, String path, boolean still, boolean silent, boolean game) {
    NotificationManager m = manager(c);
    if (!m.areNotificationsEnabled()) return false;
    m.notify(tag, MESSAGE, builder(c, silent ? SILENT : Memo.channel(c), tag, path).setSmallIcon(game ? R.drawable.ic_game : R.drawable.ic_new).setContentTitle(title).setContentText(text)
        .setStyle(new Notification.BigTextStyle().bigText(text)).setCategory(Notification.CATEGORY_MESSAGE).setAutoCancel(true).setOnlyAlertOnce(still).build());
    return true;
  }
  /** Rings with the phone's ringtone until someone calls {@link #clear}, at most for as long as an invite is valid. */
  static boolean ring(Context c, String tag, String title, String text, String path) {
    NotificationManager m = manager(c);
    if (!m.areNotificationsEnabled()) return false;
    Notification n = builder(c, CALLS, tag, path).setContentTitle(title).setContentText(text).setCategory(Notification.CATEGORY_CALL).setOngoing(true).setTimeoutAfter(50_000).build();
    n.flags |= Notification.FLAG_INSISTENT;
    m.notify(tag, MESSAGE, n);
    return true;
  }
  /** Neither switched off altogether nor only the one for messages */
  static boolean allowed(Context c) {
    NotificationManager m = manager(c);
    return m.areNotificationsEnabled() && m.getNotificationChannel(Memo.channel(c)).getImportance() != NotificationManager.IMPORTANCE_NONE;
  }
  /** Without tag: all messages; the service's ongoing notification stays. */
  static void clear(Context c, String tag) { if (tag.isEmpty()) manager(c).cancelAll(); else manager(c).cancel(tag, MESSAGE); }

  /** From Android 13 it can be swiped away until the service restarts. “Hide” leads to switching this notification off for good. The service keeps running either way. */
  static Notification background(Context c) {
    manager(c);
    if (BackgroundService.isTalking()) return builder(c, BACKGROUND, "", null).setContentTitle(Memo.word(c, "talking", "Call in progress")).setOngoing(true).setCategory(Notification.CATEGORY_CALL).build();
    if (BackgroundService.isSharing()) return builder(c, BACKGROUND, "", null).setContentTitle(Memo.word(c, "sharing", "You’re sharing your location")).setOngoing(true).setCategory(Notification.CATEGORY_SERVICE).build();
    Notification.Builder b = builder(c, BACKGROUND, "", null).setContentTitle(Memo.word(c, "title", "Accanto is reachable")).setContentText(Memo.word(c, "text", "Messages arrive in the background too."))
        .addAction(new Notification.Action.Builder(null, Memo.word(c, "stop", "Turn off"), PendingIntent.getService(c, 0, new Intent(c, BackgroundService.class).setAction(BackgroundService.STOP), PendingIntent.FLAG_IMMUTABLE)).build())
        .setCategory(Notification.CATEGORY_SERVICE)
        // Must not look like news: small outlines instead of the bubble, no colour, not on the lock screen, never bundled with messages
        .setSmallIcon(R.drawable.ic_quiet).setColor(Notification.COLOR_DEFAULT).setVisibility(Notification.VISIBILITY_SECRET).setGroup(BACKGROUND);
    Intent hide = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, BACKGROUND).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    b.addAction(new Notification.Action.Builder(null, Memo.word(c, "hide", "Hide"), PendingIntent.getActivity(c, 1, hide, PendingIntent.FLAG_IMMUTABLE)).build());
    return b.build();
  }
}
