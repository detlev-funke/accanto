package org.accanto.app;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.hardware.biometrics.BiometricManager.Authenticators;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;

/** The phone's own lock for the app lock (src/ui/lock.js): fingerprint or face, and always the phone's code as well. It only answers yes or no, no key depends on it. */
final class Unlock {
  private Unlock() {}

  /** Is there a lock at all? Without a code there can be no fingerprint either. */
  static boolean able(Context c) { return c.getSystemService(KeyguardManager.class).isDeviceSecure(); }

  @SuppressWarnings("deprecation") // Android 10 does not know setAllowedAuthenticators yet
  static void ask(Activity window, String title, Radio.Result<Object> r) {
    if (window == null) { r.ok(Bridge.json("ok", false)); return; } // nobody is looking
    BiometricPrompt.Builder b = new BiometricPrompt.Builder(window).setTitle(title).setConfirmationRequired(false);
    // With the code as an alternative there must be no “Cancel” button of our own, Android brings one
    if (Build.VERSION.SDK_INT >= 30) b.setAllowedAuthenticators(Authenticators.BIOMETRIC_WEAK | Authenticators.DEVICE_CREDENTIAL);
    else b.setDeviceCredentialAllowed(true);
    b.build().authenticate(new CancellationSignal(), window.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
      @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) { r.ok(Bridge.json("ok", true)); }
      @Override public void onAuthenticationError(int code, CharSequence message) {
        Trail.note("Lock", "not unlocked, code " + code);
        if (code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED) r.ok(Bridge.json("ok", false));
        else r.fail("lock", "That didn’t work");
      }
    });
  }
}
