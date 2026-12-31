package org.accanto.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Notifications. */
final class Notes {
  static final String PATH = "org.accanto.path";
  private static final String BACKGROUND = "hintergrund", SILENT = "lautlos", CALLS = "calls";
  private static final String STILL = "nachrichten"; // up to version 0.2.0.209 for messages, games and everything else, without vibration
  private static final String[] KINDS = {"messages", "others", "nearby", "games", CALLS}; // each with its own channel, so that sound and vibration can differ
  private static final int MESSAGE = 1;
  static final int SERVICE = 2;

  private static String base(String kind) { return switch (kind) { case "messages" -> "kontakte"; case "games" -> "spiele"; case "nearby" -> "naehe"; case CALLS -> "anrufe"; default -> "sonstige"; }; }
  private static String name(Context c, String kind) { return Memo.word(c, kind, switch (kind) { case "messages" -> "Messages from contacts"; case "games" -> "Games"; case "nearby" -> "New people nearby"; case CALLS -> "Calls"; default -> "Groups and everything else"; }); }
  /** Pause, buzz, pause, buzz …, at first one of those in vibration.js. A call repeats it for as long as it rings, hence the pause at its end. */
  private static long[] rhythm(String kind) { return switch (kind) { case "messages" -> new long[]{0, 150, 120, 150}; case "games" -> new long[]{0, 150, 120, 150, 120, 150}; case "nearby" -> new long[]{0, 150, 150, 600}; case CALLS -> new long[]{0, 600, 400, 600, 1000}; default -> new long[]{0, 200}; }; }

  private static NotificationManager manager(Context c) {
    NotificationManager m = c.getSystemService(NotificationManager.class);
    if (channel(c, m, "messages") == null) channels(c, m);
    return m;
  }
  private static NotificationChannel channel(Context c, NotificationManager m, String kind) { return m.getNotificationChannel(Memo.channel(c, base(kind))); }
  private static void channels(Context c, NotificationManager m) {
    NotificationChannel still = m.getNotificationChannel(STILL);
    for (String kind : KINDS) {
      NotificationChannel n = channel(c, m, kind);
      if (n == null) create(c, m, kind, kind.equals(CALLS) ? null : still, rhythm(kind)); else { n.setName(name(c, kind)); m.createNotificationChannel(n); }
    }
    if (still != null) m.deleteNotificationChannel(STILL);
    NotificationChannel b = new NotificationChannel(BACKGROUND, Memo.word(c, "background", "Reachable in the background"), NotificationManager.IMPORTANCE_LOW);
    b.setShowBadge(false);
    NotificationChannel s = new NotificationChannel(SILENT, Memo.word(c, "silent", "Silent messages"), NotificationManager.IMPORTANCE_LOW);
    m.createNotificationChannel(s); m.createNotificationChannel(b);
  }
  /** old: what someone has set there stays */
  private static void create(Context c, NotificationManager m, String kind, NotificationChannel old, long[] rhythm) {
    NotificationChannel n = new NotificationChannel(Memo.channel(c, base(kind)), name(c, kind), old == null ? NotificationManager.IMPORTANCE_HIGH : old.getImportance());
    if (old != null) { n.setSound(old.getSound(), old.getAudioAttributes()); n.setShowBadge(old.canShowBadge()); n.setLockscreenVisibility(old.getLockscreenVisibility()); n.enableLights(old.shouldShowLights()); }
    else if (kind.equals(CALLS)) n.setSound(Settings.System.DEFAULT_RINGTONE_URI, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
    if (rhythm.length > 0) n.setVibrationPattern(rhythm);
    n.enableVibration(rhythm.length > 0);
    m.createNotificationChannel(n);
  }
  /** Per kind as Android has it now; empty when off, a single 0 when the phone chose the rhythm. */
  static JSONObject vibration(Context c) {
    NotificationManager m = manager(c); JSONObject all = new JSONObject();
    for (String kind : KINDS) {
      NotificationChannel n = channel(c, m, kind); long[] p = n == null || !n.shouldVibrate() ? new long[0] : n.getVibrationPattern() == null ? new long[1] : n.getVibrationPattern();
      JSONArray a = new JSONArray(); int end = p.length > 1 && p.length % 2 == 1 ? p.length - 1 : p.length; // without the pause at the end
      for (int i = 0; i < end; i++) a.put(p[i]);
      try { all.put(kind, a); } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    return all;
  }
  /** How a channel vibrates is fixed once it exists, only the user can still change it in Android. So a change means a new channel; everything else set on the old one stays. */
  static void vibrate(Context c, String kind, long[] rhythm) {
    NotificationManager m = manager(c); String was = Memo.channel(c, base(kind)); NotificationChannel old = m.getNotificationChannel(was);
    if (kind.equals(CALLS) && rhythm.length > 0) { rhythm = Arrays.copyOf(rhythm, rhythm.length + 1); rhythm[rhythm.length - 1] = 1000; }
    Memo.nextChannel(c, base(kind)); // never one from before: Android would bring that back with its old settings
    create(c, m, kind, old, rhythm); m.deleteNotificationChannel(was);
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

  private static final String TAG = "org.accanto.tag", KEY = "org.accanto.key";
  /** The button in an urgent message: the page answers, without anyone having to open the app. */
  public static final class Answer extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
      String tag = i.getStringExtra(TAG), key = i.getStringExtra(KEY); if (tag == null || key == null) return;
      Context app = c.getApplicationContext();
      app.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "accanto:antwort").acquire(HOLD);
      clear(app, tag);
      PendingResult busy = goAsync();
      Shell.get(app).press(key);
      new Handler(Looper.getMainLooper()).postDelayed(busy::finish, STAY);
    }
  }
  private static final long HOLD = 30_000, STAY = 9_000; // as in Due

  /** answer: label of a button, empty for none; key: what the page then gets back. still: if the notification is already there, only its text changes, without sound. silent: whoever sends it does not want to disturb. game: only invites and moves, no message. kind: which channel. */
  static boolean show(Context c, String tag, String title, String text, String path, boolean still, boolean silent, boolean game, String kind, String answer, String key) {
    NotificationManager m = manager(c);
    if (!m.areNotificationsEnabled()) return false;
    Notification.Builder b = builder(c, silent ? SILENT : Memo.channel(c, base(kind)), tag, path).setSmallIcon(game ? R.drawable.ic_game : R.drawable.ic_new).setContentTitle(title).setContentText(text)
        .setStyle(new Notification.BigTextStyle().bigText(text)).setCategory(Notification.CATEGORY_MESSAGE).setAutoCancel(true).setOnlyAlertOnce(still);
    if (!answer.isEmpty()) b.addAction(new Notification.Action.Builder(null, answer, PendingIntent.getBroadcast(c, 0, new Intent(c, Answer.class).setIdentifier(tag).putExtra(TAG, tag).putExtra(KEY, key), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
    m.notify(tag, MESSAGE, b.build());
    return true;
  }
  /** Rings with the phone's ringtone until someone calls {@link #clear}, at most for as long as an invite is valid. */
  static boolean ring(Context c, String tag, String title, String text, String path) {
    NotificationManager m = manager(c);
    if (!m.areNotificationsEnabled()) return false;
    Notification n = builder(c, Memo.channel(c, base(CALLS)), tag, path).setContentTitle(title).setContentText(text).setCategory(Notification.CATEGORY_CALL).setOngoing(true).setTimeoutAfter(50_000).build();
    n.flags |= Notification.FLAG_INSISTENT;
    m.notify(tag, MESSAGE, n);
    return true;
  }
  /** Neither switched off altogether nor only the one for messages from contacts */
  static boolean allowed(Context c) {
    NotificationManager m = manager(c);
    return m.areNotificationsEnabled() && channel(c, m, "messages").getImportance() != NotificationManager.IMPORTANCE_NONE;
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
