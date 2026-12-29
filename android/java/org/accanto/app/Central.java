package org.accanto.app;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothStatusCodes;
import android.os.Build;
import android.util.Log;
import org.accanto.link.Link;
import org.accanto.link.Transport;

/** GATT as the dialling side: connect → MTU → discover service → notifications on → packets. Exactly one operation at a time, each with a time limit. */
@SuppressLint("MissingPermission")
@SuppressWarnings("deprecation") // before Android 13 there are only the old calls
final class Central extends Transport {
  private static final long STEP_TIME = 4_000;

  final BluetoothDevice device;
  private final Radio radio;
  private final Radio.Dial dial;
  private BluetoothGatt gatt;
  private BluetoothGattCharacteristic channel;
  private int mtu = 23, retries;
  private boolean ready, over, searched, sizing;
  private String step = "Verbinden";
  private byte[] packet;
  Link link; // as soon as GATT is up
  private final Runnable late = () -> { Log.i(Radio.TAG, "Dial stuck at step " + step); lost(-2); };

  Central(Radio radio, BluetoothDevice device, Radio.Dial dial) { this.radio = radio; this.device = device; this.dial = dial; }

  /** Still without an answer from the other side? */
  boolean connecting() { return !over && step.equals("Verbinden"); }
  String address() { return device.getAddress(); }
  @Override public int max() { return Math.min(mtu - 3, 512); }

  /** @param patience How long the other side may stay silent. While Android is connecting, it hears no new addresses. */
  void open(long patience) {
    expect(patience);
    gatt = device.connectGatt(radio.context, false, callback, BluetoothDevice.TRANSPORT_LE, BluetoothDevice.PHY_LE_1M_MASK, radio.h);
    if (gatt == null) lost(-3);
  }

  private void expect(long ms) { radio.h.removeCallbacks(late); if (ms > 0) radio.h.postDelayed(late, ms); }

  void hurry(boolean on) { if (!over && gatt != null) gatt.requestConnectionPriority(on ? BluetoothGatt.CONNECTION_PRIORITY_HIGH : BluetoothGatt.CONNECTION_PRIORITY_BALANCED); }

  private void lost(int status) {
    if (over) return;
    close(true);
    if (link != null) link.detach(this); else dial.lost(status);
  }
  /** @param failed Android remembers services per address; after errors what it remembers often points nowhere and has to go */
  void close(boolean failed) {
    if (over) return;
    over = true; expect(0);
    BluetoothGatt g = gatt;
    if (g == null) return;
    if (failed) forget(g);
    try { g.disconnect(); } catch (RuntimeException ignored) { }
    // Without close() the 32 or so slots per phone fill up, after that every dial fails with 133
    radio.h.postDelayed(() -> { try { g.close(); } catch (RuntimeException ignored) { } }, 500);
  }
  private static void forget(BluetoothGatt g) { try { g.getClass().getMethod("refresh").invoke(g); } catch (ReflectiveOperationException | RuntimeException ignored) { } }

  private void search() { sizing = false; step = "Dienste"; expect(STEP_TIME); if (!gatt.discoverServices()) lost(-4); }

  // ---- Sending ----

  @Override public void send(byte[] p) { packet = p; retries = 0; write(); }

  private void write() {
    if (over || packet == null) return;
    // The greeting with response: a device that does not want us (any more) rejects it at once
    int type = packet[0] == Link.HELLO ? BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT : BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE;
    boolean ok;
    if (Build.VERSION.SDK_INT >= 33) ok = gatt.writeCharacteristic(channel, packet, type) == BluetoothStatusCodes.SUCCESS;
    else { channel.setWriteType(type); channel.setValue(packet); ok = gatt.writeCharacteristic(channel); }
    Radio.trace("Write", (ok ? "accepted " : "refused ") + packet[0] + "/" + packet.length);
    if (!ok) again();
  }
  /** Bluetooth stack busy or clogged: try again shortly, but not forever. */
  private void again() { if (++retries > 100) lost(-5); else radio.later(30, this::write); }

  private final BluetoothGattCallback callback = new BluetoothGattCallback() { // runs on the radio thread
    @Override public void onConnectionStateChange(BluetoothGatt g, int status, int state) {
      radio.guard(() -> {
        if (over) return;
        if (state == BluetoothGatt.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) { lost(status); return; }
        if (state != BluetoothGatt.STATE_CONNECTED || ready) return;
        gatt = g; sizing = true; step = "packet size"; expect(STEP_TIME);
        if (!g.requestMtu(517)) search();
      });
    }
    @Override public void onMtuChanged(BluetoothGatt g, int size, int status) {
      radio.guard(() -> { if (over) return; if (status == BluetoothGatt.GATT_SUCCESS) mtu = size; if (sizing) search(); });
    }
    @Override public void onServicesDiscovered(BluetoothGatt g, int status) {
      radio.guard(() -> {
        if (over || channel != null) return;
        if (status != BluetoothGatt.GATT_SUCCESS) { lost(status); return; }
        BluetoothGattService s = g.getService(Radio.SERVICE);
        BluetoothGattCharacteristic c = s == null ? null : s.getCharacteristic(Radio.CHANNEL);
        BluetoothGattDescriptor d = c == null ? null : c.getDescriptor(Radio.CCCD);
        if (d == null) {
          if (searched) { lost(-6); return; }
          searched = true; forget(g); expect(STEP_TIME);
          radio.later(300, () -> { if (!over) search(); });
          return;
        }
        channel = c; step = "Anmelden"; expect(STEP_TIME);
        boolean ok = g.setCharacteristicNotification(c, true);
        if (Build.VERSION.SDK_INT >= 33) ok &= g.writeDescriptor(d, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) == BluetoothStatusCodes.SUCCESS;
        else { d.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE); ok &= g.writeDescriptor(d); }
        if (!ok) lost(-7);
      });
    }
    @Override public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor d, int status) {
      radio.guard(() -> {
        if (over || ready) return;
        if (status != BluetoothGatt.GATT_SUCCESS) { lost(status); return; }
        expect(0); ready = true;
        dial.connected();
      });
    }
    @Override public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic c, int status) {
      radio.guard(() -> {
        Radio.trace("Write", "done " + status);
        if (over || packet == null) return;
        if (status == BluetoothGatt.GATT_CONNECTION_CONGESTED) { again(); return; }
        if (status != BluetoothGatt.GATT_SUCCESS) { lost(status); return; }
        packet = null;
        if (link != null) link.sent(Central.this);
      });
    }
    @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) { byte[] v = c.getValue(); if (v != null) got(v.clone()); }
    @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] value) { got(value); }
    private void got(byte[] value) { radio.guard(() -> { Radio.trace("Receive", value.length == 0 ? "empty" : value[0] + "/" + value.length); if (!over && link != null) link.receive(Central.this, value); }); }
  };
}
