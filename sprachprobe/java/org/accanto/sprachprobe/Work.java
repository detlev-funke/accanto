package org.accanto.sprachprobe;

import android.app.Service;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.PowerManager;
import android.os.Process;
import android.os.RemoteException;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import org.accanto.sprachprobe.core.Hearing;
import org.accanto.sprachprobe.core.Native;

/** One run of the new model, in a process of its own that ends afterwards. */
public final class Work extends Service {
  static final int PROGRESS = 1, DONE = 2, FAILED = 3;

  @Override public IBinder onBind(Intent i) {
    return new Messenger(new Handler(Looper.getMainLooper(), m -> { Bundle b = m.getData(); Messenger to = m.replyTo; new Thread(() -> run(b, to)).start(); return true; })).getBinder();
  }
  @Override public boolean onUnbind(Intent i) { Process.killProcess(Process.myPid()); return false; } // the next run starts with empty memory

  static String read(String path) { try { return new String(Files.readAllBytes(Paths.get(path)), StandardCharsets.UTF_8); } catch (IOException e) { return ""; } }

  private void run(Bundle b, Messenger to) {
    try {
      String library = Native.variant(read("/proc/cpuinfo"));
      System.loadLibrary("probe" + library);
      Hearing h = Hearing.run(b.getString("model"), new File(b.getString("pcm")), b.getInt("threads"), p -> send(to, PROGRESS, p, null));
      Bundle out = new Bundle();
      out.putString("text", h.text); out.putString("library", library); out.putLong("open", h.openMs); out.putLong("hear", h.hearMs); out.putLong("sound", h.soundMs);
      out.putInt("peak", Hearing.peak(read("/proc/self/status"))); out.putInt("warm", getSystemService(PowerManager.class).getCurrentThermalStatus());
      send(to, DONE, 0, out);
    } catch (IOException | RuntimeException | UnsatisfiedLinkError | OutOfMemoryError e) { Bundle out = new Bundle(); out.putString("why", e.getClass().getSimpleName() + " " + e.getMessage()); send(to, FAILED, 0, out); }
  }
  private static void send(Messenger to, int what, int n, Bundle data) {
    Message m = Message.obtain(null, what, n, 0);
    if (data != null) m.setData(data);
    try { to.send(m); } catch (RemoteException e) { Process.killProcess(Process.myPid()); } // nobody is waiting any more
  }
}
