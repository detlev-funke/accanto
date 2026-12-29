package org.accanto.app;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattServer;
import android.bluetooth.BluetoothGattServerCallback;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothStatusCodes;
import android.content.Context;
import android.os.Build;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import org.accanto.link.Link;
import org.accanto.link.Transport;

/** GATT as the dialled side: one service with one channel (write there, notify back). Stays up as long as Bluetooth is running. */
@SuppressLint("MissingPermission")
@SuppressWarnings("deprecation") // before Android 13 there are only the old calls
final class Host {
  private static final int MAX_PEERS = 16;
  private static final long GREET_WITHIN = 10_000, UP_WITHIN = 5_000;

  private final Radio radio;
  private final BluetoothGattServer server;
  private final BluetoothGattCharacteristic channel;
  private final Map<String, Peer> peers = new HashMap<>();
  private final long since;
  private boolean over;
  boolean ready;

  Host(Radio radio, Context context) {
    this.radio = radio; since = radio.now();
    channel = new BluetoothGattCharacteristic(Radio.CHANNEL,
        BluetoothGattCharacteristic.PROPERTY_WRITE | BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE | BluetoothGattCharacteristic.PROPERTY_NOTIFY, BluetoothGattCharacteristic.PERMISSION_WRITE);
    channel.addDescriptor(new BluetoothGattDescriptor(Radio.CCCD, BluetoothGattDescriptor.PERMISSION_READ | BluetoothGattDescriptor.PERMISSION_WRITE));
    BluetoothGattService service = new BluetoothGattService(Radio.SERVICE, BluetoothGattService.SERVICE_TYPE_PRIMARY);
    service.addCharacteristic(channel);
    server = context.getSystemService(BluetoothManager.class).openGattServer(context, callback);
    if (server != null) server.addService(service);
  }

  boolean failed() { return server == null || !ready && radio.now() - since > UP_WITHIN; }

  void close() {
    if (over) return;
    over = true; ready = false;
    if (server != null) try { server.close(); } catch (RuntimeException ignored) { }
  }

  /** A peer at the server; kept apart from the connection as a path, because a new greeting can come over the same radio contact. */
  final class Peer extends Transport {
    final BluetoothDevice device;
    Radio.Conn conn;
    private int mtu = 23, retries;
    private boolean subscribed, gone;
    private byte[] packet;
    Link link; // the last one, even if it has already said goodbye

    Peer(BluetoothDevice device) { this.device = device; }
    @Override public int max() { return Math.min(mtu - 3, 512); }
    @Override public void send(byte[] p) { packet = p; retries = 0; notifyPeer(); }

    private void notifyPeer() {
      if (gone || over || packet == null) return;
      boolean ok;
      if (Build.VERSION.SDK_INT >= 33) ok = server.notifyCharacteristicChanged(device, channel, false, packet) == BluetoothStatusCodes.SUCCESS;
      else { channel.setValue(packet); ok = server.notifyCharacteristicChanged(device, channel, false); }
      Radio.trace("Notify", (ok ? "accepted " : "refused ") + packet[0] + "/" + packet.length);
      if (!ok) again();
    }
    private void again() { if (++retries > 100) end(); else radio.later(30, this::notifyPeer); }

    void sent(int status) {
      Radio.trace("Notify", "done " + status);
      if (packet == null) return;
      if (status == BluetoothGatt.GATT_CONNECTION_CONGESTED) { again(); return; }
      packet = null;
      if (link != null) link.sent(this);
    }

    void receive(byte[] p) {
      Radio.trace("Receive", p.length == 0 ? "empty" : p[0] + "/" + p.length);
      boolean hello = p.length >= 12 && p[0] == Link.HELLO;
      if (hello && conn != null && !conn.link.greetedBy(p)) conn.link.close("other side started over", false); // the fresh greeting counts
      if (hello && conn == null) conn = radio.accept(this);
      if (conn != null) conn.link.receive(this, p);
      else if (p.length > 0 && p[0] != Link.BYE && packet == null) send(new byte[]{Link.BYE}); // otherwise it keeps sending into the void
    }

    void end() { gone = true; subscribed = false; peers.remove(device.getAddress(), this); if (conn != null) conn.link.detach(this); }
    /** Hung up. Android only drops a connection set up by the other side if the server first claims it itself with connect. */
    void release() {
      if (conn != null || gone || over || radio.dialled(device.getAddress())) return;
      server.connect(device, false);
      server.cancelConnection(device);
    }
  }

  private Peer peer(BluetoothDevice d) {
    Peer p = peers.get(d.getAddress());
    if (p != null || peers.size() >= MAX_PEERS) return p;
    Peer fresh = new Peer(d);
    peers.put(d.getAddress(), fresh);
    radio.later(GREET_WITHIN, fresh::release); // whoever just hangs on gets thrown out
    return fresh;
  }

  private void on(Radio.Task t) { radio.post(() -> { if (!over) t.run(); }); }

  private final BluetoothGattServerCallback callback = new BluetoothGattServerCallback() { // arrives on other threads
    @Override public void onServiceAdded(int status, BluetoothGattService s) { on(() -> { ready = status == BluetoothGatt.GATT_SUCCESS; if (ready) radio.hostReady(); }); }
    @Override public void onConnectionStateChange(BluetoothDevice d, int status, int state) {
      on(() -> { if (state == BluetoothProfile.STATE_DISCONNECTED) { Peer p = peers.get(d.getAddress()); if (p != null) p.end(); } else if (state == BluetoothProfile.STATE_CONNECTED) peer(d); });
    }
    @Override public void onMtuChanged(BluetoothDevice d, int mtu) { on(() -> { Peer p = peer(d); if (p != null) p.mtu = mtu; }); }
    @Override public void onNotificationSent(BluetoothDevice d, int status) { on(() -> { Peer p = peers.get(d.getAddress()); if (p != null) p.sent(status); }); }

    @Override public void onDescriptorReadRequest(BluetoothDevice d, int request, int offset, BluetoothGattDescriptor x) {
      on(() -> { Peer p = peers.get(d.getAddress()); server.sendResponse(d, request, BluetoothGatt.GATT_SUCCESS, 0, p != null && p.subscribed ? BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE : BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE); });
    }
    @Override public void onDescriptorWriteRequest(BluetoothDevice d, int request, BluetoothGattDescriptor x, boolean prepared, boolean answer, int offset, byte[] value) {
      on(() -> {
        Peer p = peer(d);
        boolean ok = p != null && !prepared && offset == 0;
        if (ok) p.subscribed = Arrays.equals(value, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
        if (answer) server.sendResponse(d, request, ok ? BluetoothGatt.GATT_SUCCESS : BluetoothGatt.GATT_REQUEST_NOT_SUPPORTED, 0, null);
        if (ok && !p.subscribed && p.conn != null) p.conn.link.detach(p);
      });
    }
    @Override public void onCharacteristicReadRequest(BluetoothDevice d, int request, int offset, BluetoothGattCharacteristic c) {
      on(() -> server.sendResponse(d, request, BluetoothGatt.GATT_READ_NOT_PERMITTED, 0, null));
    }
    @Override public void onCharacteristicWriteRequest(BluetoothDevice d, int request, BluetoothGattCharacteristic c, boolean prepared, boolean answer, int offset, byte[] value) {
      on(() -> {
        Peer p = peers.get(d.getAddress());
        boolean ok = p != null && p.subscribed && !prepared && offset == 0 && value != null;
        if (answer) server.sendResponse(d, request, ok ? BluetoothGatt.GATT_SUCCESS : BluetoothGatt.GATT_WRITE_NOT_PERMITTED, 0, null);
        if (ok) p.receive(value);
      });
    }
    @Override public void onExecuteWrite(BluetoothDevice d, int request, boolean execute) { on(() -> server.sendResponse(d, request, BluetoothGatt.GATT_REQUEST_NOT_SUPPORTED, 0, null)); }
  };
}
