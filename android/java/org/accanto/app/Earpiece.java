package org.accanto.app;

import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.PlaybackParams;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;

/** Voice messages at the ear: while the page plays one, this watches whether the phone is held to the ear, and then plays the sound through the earpiece with the screen dark. Everything on the main thread. */
final class Earpiece implements SensorEventListener {
  static final int RATE = 16_000; // 16 bit, mono
  /** Sound does not come out of the loudspeaker then: headphones and the like. A watch reports only SCO, it does not count. */
  private static final List<Integer> ELSEWHERE = List.of(26, 27, 30, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_HEARING_AID, AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES);
  private static final AudioAttributes VOICE = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();

  interface Events { void near(boolean on); void ear(String job, boolean played, double at); }

  private final Shell shell;
  private final Events events;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final AudioManager audio;
  private final SensorManager sensors;
  private final Sensor sensor;
  private final PowerManager.WakeLock dark; // switches the screen off at the ear, so that no cheek taps anything
  private final AudioFocusRequest focus;
  private boolean wanted, watching, near;
  private Play play;

  Earpiece(Shell shell, Events events) {
    this.shell = shell; this.events = events;
    audio = shell.app.getSystemService(AudioManager.class); sensors = shell.app.getSystemService(SensorManager.class);
    sensor = device() != null && sensors != null ? sensors.getDefaultSensor(Sensor.TYPE_PROXIMITY) : null;
    PowerManager power = shell.app.getSystemService(PowerManager.class);
    dark = power.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK) ? power.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "accanto:ear") : null;
    if (dark != null) dark.setReferenceCounted(false);
    focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(VOICE)
        .setOnAudioFocusChangeListener(change -> { if (change < 0) cut(); }, main).build();
  }

  /** Something is playing or no longer. */
  void watch(boolean on) { wanted = on; follow(); }
  void visible(boolean on) { follow(); }
  /** When the page ends. */
  void off() { stop(null); wanted = false; follow(); }
  /** A call needs the sound now. */
  void cut() { if (play != null) { Play p = play; double at = end(); events.ear(p.job, false, at); } follow(); }

  /** Only while someone is looking at the app, or already listening at the ear: in a pocket nothing should switch over. */
  private void follow() {
    boolean on = wanted && sensor != null && !shell.talk.on() && (shell.isVisible() || play != null) && (play != null || aloud());
    if (on == watching) return;
    watching = on;
    if (on) {
      near = false; sensors.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL, main);
      if (dark != null) dark.acquire(60 * 60_000L);
    } else {
      sensors.unregisterListener(this);
      if (dark != null && dark.isHeld()) dark.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY); // stays dark until the phone is lowered
    }
    shell.keepScreen(on || shell.talk.on());
  }
  @Override public void onSensorChanged(SensorEvent e) {
    boolean now = e.values[0] < Math.min(5f, sensor.getMaximumRange());
    if (now == near || !watching) return;
    if (now && !aloud()) return;
    near = now; Trail.note("Sound", now ? "phone at the ear" : "phone lowered"); events.near(now);
  }
  @Override public void onAccuracyChanged(Sensor s, int accuracy) {}

  private boolean aloud() {
    if (Build.VERSION.SDK_INT >= 33) {
      List<AudioDeviceInfo> to = audio.getAudioDevicesForAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build());
      if (!to.isEmpty()) { for (AudioDeviceInfo d : to) if (ELSEWHERE.contains(d.getType())) return false; return true; }
    }
    for (AudioDeviceInfo d : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) if (ELSEWHERE.contains(d.getType())) return false;
    return true;
  }
  private AudioDeviceInfo device() {
    for (AudioDeviceInfo d : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) if (d.getType() == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) return d;
    return null;
  }

  void start(String job, double speed) throws Bridge.Fail {
    stop(null);
    if (shell.talk.on() || audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) throw new Bridge.Fail("busy", "sound is in use");
    audio.setMode(AudioManager.MODE_IN_COMMUNICATION);
    if (Build.VERSION.SDK_INT >= 31) { for (AudioDeviceInfo d : audio.getAvailableCommunicationDevices()) if (d.getType() == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) audio.setCommunicationDevice(d); } else quietly();
    try { play = new Play(job, (float) Math.max(.5, Math.min(speed, 3))); play.start(); } catch (RuntimeException e) { restore(); throw e; }
  }
  @SuppressWarnings("deprecation") private void quietly() { audio.setSpeakerphoneOn(false); }
  private void restore() {
    audio.abandonAudioFocusRequest(focus);
    if (shell.talk.on()) return; // the call has set everything up its own way
    if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice();
    audio.setMode(AudioManager.MODE_NORMAL);
  }
  void feed(String job, byte[] pcm, boolean last) throws Bridge.Fail {
    if (play == null || !play.job.equals(job)) throw new Bridge.Fail("stopped", "cancelled");
    play.queue.add(pcm); if (last) play.queue.add(Play.LAST);
  }
  /** @param job null: whatever is running. Returns how many seconds of the sound were heard, −1 if this one is no longer playing */
  double stop(String job) { return play == null || job != null && !play.job.equals(job) ? -1 : end(); }
  private double end() { Play p = play; play = null; double at = p.quit(); restore(); follow(); return at; }

  private final class Play extends Thread {
    static final byte[] LAST = new byte[0];
    final String job; final BlockingQueue<byte[]> queue = new LinkedBlockingQueue<>();
    private final AudioTrack track;
    private final int room;
    private volatile boolean over;
    private volatile long heard; // samples, after the end

    Play(String job, float speed) {
      super("Earpiece"); this.job = job;
      room = Math.max(AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), RATE / 5) * 4; // enough for double speed
      track = new AudioTrack.Builder().setAudioAttributes(VOICE).setTransferMode(AudioTrack.MODE_STREAM).setBufferSizeInBytes(room)
          .setAudioFormat(new AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).build();
      if (speed != 1) track.setPlaybackParams(new PlaybackParams().setSpeed(speed).setPitch(1));
      AudioDeviceInfo ear = device(); if (ear != null) track.setPreferredDevice(ear);
      track.play();
    }
    private long head() { return track.getPlaybackHeadPosition() & 0xffffffffL; }
    /** Quiet at once. The thread cleans up. */
    synchronized double quit() {
      if (!over) { over = true; heard = head(); track.pause(); track.flush(); interrupt(); }
      return heard / (double) RATE;
    }
    @Override public void run() {
      long all = 0; boolean played = false;
      try {
        for (byte[] b; !over && (b = queue.take()) != LAST; all += b.length / 2) if (!write(b)) return;
        if (!write(new byte[room])) return; // silence behind it: a stream only starts once its buffer is full, and only ends cleanly like this
        for (int i = 0; !over && head() < all && i < 400; i++) Thread.sleep(25);
        played = !over;
      } catch (InterruptedException e) { /* stopped */ } catch (RuntimeException e) { Log.w("Accanto", "Earpiece: " + e.getClass().getSimpleName()); }
      finally {
        boolean done = played;
        main.post(() -> { if (play == this) { double at = end(); events.ear(job, done, at); } track.release(); });
      }
    }
    private boolean write(byte[] b) {
      for (int at = 0; at < b.length && !over;) { int n = track.write(b, at, Math.min(b.length - at, 3200)); if (n <= 0) return false; at += n; }
      return !over;
    }
  }
}
