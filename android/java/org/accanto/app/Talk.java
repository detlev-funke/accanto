package org.accanto.app;

import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import java.util.List;

/** Während eines Anrufs: Ton wie beim Telefonieren über Kopfhörer oder Lautsprecher, Bildschirm an, Mikrofon auch im Hintergrund. Danach alles wie vorher. */
final class Talk {
  /** In dieser Reihenfolge; ohne eines davon der Lautsprecher. 26 und 30: Bluetooth LE Audio, erst ab Android 12 */
  private static final List<Integer> EARS = List.of(26, 30, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_HEARING_AID, AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES);

  private final Shell shell;
  private final AudioManager audio;
  private boolean on, speaker;
  private int mode;
  private final AudioFocusRequest focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT) // Musik hält so lange an
      .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()).build();
  private final AudioDeviceCallback changes = new AudioDeviceCallback() { // Kopfhörer kommen und gehen
    @Override public void onAudioDevicesAdded(AudioDeviceInfo[] d) { route(); }
    @Override public void onAudioDevicesRemoved(AudioDeviceInfo[] d) { route(); }
  };

  Talk(Shell shell) { this.shell = shell; audio = shell.app.getSystemService(AudioManager.class); }
  boolean on() { return on; }

  void set(boolean want) {
    if (want == on) return;
    on = want;
    Trail.note("Anruf", want ? "läuft" : "vorbei");
    if (want) {
      shell.speech.stop(null); // eine Erkennung fängt danach von vorn an
      mode = audio.getMode(); speaker = loud();
      audio.requestAudioFocus(focus); audio.setMode(AudioManager.MODE_IN_COMMUNICATION);
      audio.registerAudioDeviceCallback(changes, null); // meldet sich sofort mit allem, was schon da ist
      route();
    } else {
      audio.unregisterAudioDeviceCallback(changes);
      if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice(); else old(false, speaker);
      audio.setMode(mode == AudioManager.MODE_IN_COMMUNICATION ? AudioManager.MODE_NORMAL : mode); audio.abandonAudioFocusRequest(focus);
    }
    shell.keepScreen(want);
    BackgroundService.talking(shell.app, want);
  }

  private void route() {
    if (!on) return;
    if (Build.VERSION.SDK_INT >= 31) {
      AudioDeviceInfo best = null;
      for (AudioDeviceInfo d : audio.getAvailableCommunicationDevices()) if (best == null || rank(d) < rank(best)) best = d;
      if (best != null) audio.setCommunicationDevice(best);
      return;
    }
    boolean bluetooth = false, wired = false;
    for (AudioDeviceInfo d : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) if (EARS.contains(d.getType())) { if (d.getType() == AudioDeviceInfo.TYPE_BLUETOOTH_SCO) bluetooth = true; else wired = true; }
    old(bluetooth, !bluetooth && !wired);
  }
  private static int rank(AudioDeviceInfo d) {
    int i = EARS.indexOf(d.getType());
    return i >= 0 ? i : d.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER ? 50 : 99;
  }
  @SuppressWarnings("deprecation") private void old(boolean bluetooth, boolean loud) {
    if (bluetooth) audio.startBluetoothSco(); else audio.stopBluetoothSco();
    audio.setBluetoothScoOn(bluetooth); audio.setSpeakerphoneOn(loud);
  }
  @SuppressWarnings("deprecation") private boolean loud() { return Build.VERSION.SDK_INT < 31 && audio.isSpeakerphoneOn(); }

  /** Soll es auch in der offenen App nicht klingeln: Handy auf lautlos oder „Bitte nicht stören“ */
  boolean quiet() {
    int filter = shell.app.getSystemService(NotificationManager.class).getCurrentInterruptionFilter();
    return audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL || (filter != NotificationManager.INTERRUPTION_FILTER_ALL && filter != NotificationManager.INTERRUPTION_FILTER_UNKNOWN);
  }
}
