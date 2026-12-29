package org.accanto.app;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.Key;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Seals the page's account key with a key from the Android keychain that nobody can read out. Counterpart: src/core/sealed.js
 * Neither fingerprint nor unlocked screen: the app has to be able to wake up in the background too. No StrongBox, it would be too slow for this.
 * May have to wait for the keychain, so never on the main thread.
 */
final class Safe {
  private static final String STORE = "AndroidKeyStore", NAME = "accanto-konto", HOW = "AES/GCM/NoPadding";
  private static final byte VERSION = 1;
  private static final int NONCE = 12, TAG = 128;

  private static KeyStore store() throws Exception { KeyStore s = KeyStore.getInstance(STORE); s.load(null); return s; }

  static String seal(String text) throws Exception {
    KeyStore s = store();
    Key key = s.containsAlias(NAME) ? s.getKey(NAME, null) : make();
    if (key == null) throw new Bridge.Fail("busy", "Your phone’s keystore is not answering. This usually passes quickly."); // do not simply create a new one
    Cipher c = Cipher.getInstance(HOW);
    c.init(Cipher.ENCRYPT_MODE, key);
    c.updateAAD(new byte[]{VERSION});
    byte[] nonce = c.getIV(), data = c.doFinal(text.getBytes(StandardCharsets.UTF_8));
    if (nonce.length != NONCE) throw new GeneralSecurityException();
    byte[] out = new byte[1 + NONCE + data.length];
    out[0] = VERSION;
    System.arraycopy(nonce, 0, out, 1, NONCE); System.arraycopy(data, 0, out, 1 + NONCE, data.length);
    return Base64.encodeToString(out, Base64.NO_WRAP);
  }

  /** code “gone”: this key no longer exists. Everything else may pass. */
  static String open(String sealed) throws Exception {
    byte[] in = Base64.decode(sealed, Base64.DEFAULT);
    if (in.length <= 1 + NONCE || in[0] != VERSION) throw gone();
    KeyStore s = store();
    if (!s.containsAlias(NAME)) throw gone();
    Key key = s.getKey(NAME, null);
    if (key == null) throw new Bridge.Fail("busy", "Your phone’s keystore is not answering. This usually passes quickly.");
    try {
      Cipher c = Cipher.getInstance(HOW);
      c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG, in, 1, NONCE));
      c.updateAAD(new byte[]{VERSION});
      return new String(c.doFinal(Arrays.copyOfRange(in, 1 + NONCE, in.length)), StandardCharsets.UTF_8);
    } catch (AEADBadTagException | KeyPermanentlyInvalidatedException e) { throw gone(); }
  }
  private static Bridge.Fail gone() { return new Bridge.Fail("gone", "keystore no longer knows the key"); }

  static void forget() throws Exception { store().deleteEntry(NAME); }

  private static SecretKey make() throws GeneralSecurityException {
    KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
    g.init(new KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
    return g.generateKey();
  }
}
