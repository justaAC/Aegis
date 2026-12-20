package app.aegisvault.offline;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.WindowManager;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.security.KeyStore;
import java.util.Arrays;
import java.util.concurrent.Executor;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Native Android security bridge for Aegis Vault:
 * 1. OS-level FLAG_SECURE toggle (blocks screenshots, screen recording, and Recents thumbnails)
 * 2. Hardware-backed AndroidKeyStore + BiometricPrompt (BIOMETRIC_STRONG) AES-256-GCM key wrapping
 * 3. Android 13+ masked sensitive clipboard (ClipDescription.EXTRA_IS_SENSITIVE) + native auto-wipe timer
 * 4. Verifiable zero-internet permission inspection & Android launcher shortcut delivery
 */
@CapacitorPlugin(name = "AegisAndroidSecurity")
public class AegisAndroidSecurityPlugin extends Plugin {
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String KEY_ALIAS = "aegis_vault_biometric_wrap_v1";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";

    private final Handler clipboardHandler = new Handler(Looper.getMainLooper());
    private Runnable pendingClipboardClear = null;
    private volatile boolean flagSecureActive = true;

    @PluginMethod
    public void setSecureScreen(PluginCall call) {
        final boolean enabled = call.getBoolean("enabled", true);
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            if (enabled) {
                activity.getWindow().setFlags(
                    WindowManager.LayoutParams.FLAG_SECURE,
                    WindowManager.LayoutParams.FLAG_SECURE
                );
            } else {
                activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            }
            flagSecureActive = enabled;
            JSObject result = new JSObject();
            result.put("enabled", enabled);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void getSecurityCapabilities(PluginCall call) {
        Context context = getContext();
        BiometricManager biometricManager = BiometricManager.from(context);
        int bioStatus = biometricManager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG);
        boolean bioReady = bioStatus == BiometricManager.BIOMETRIC_SUCCESS;

        boolean hasInternet = context.checkSelfPermission(Manifest.permission.INTERNET)
            == PackageManager.PERMISSION_GRANTED;

        JSObject result = new JSObject();
        result.put("isNativeAndroid", true);
        result.put("sdkInt", Build.VERSION.SDK_INT);
        result.put("flagSecureActive", flagSecureActive);
        result.put("hasInternetPermission", hasInternet);
        result.put("biometricAvailable", bioReady);
        result.put("biometricLabel", "Android BiometricPrompt (Keystore)");
        result.put("supportsSensitiveClipboard", Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU);
        call.resolve(result);
    }

    @PluginMethod
    public void copySensitiveText(PluginCall call) {
        String text = call.getString("text");
        if (text == null || text.isEmpty()) {
            call.reject("Nothing to copy");
            return;
        }
        String label = call.getString("label", "Aegis Vault Secret");
        int clearAfterSeconds = call.getInt("clearAfterSeconds", 30);

        Context context = getContext();
        ClipboardManager clipboard = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
        if (clipboard == null) {
            call.reject("Clipboard service unavailable");
            return;
        }

        ClipData clip = ClipData.newPlainText(label, text);
        boolean masked = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            PersistableBundle extras = new PersistableBundle();
            extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
            clip.getDescription().setExtras(extras);
            masked = true;
        }
        clipboard.setPrimaryClip(clip);

        if (pendingClipboardClear != null) {
            clipboardHandler.removeCallbacks(pendingClipboardClear);
        }
        if (clearAfterSeconds > 0) {
            pendingClipboardClear = this::clearClipboardInternal;
            clipboardHandler.postDelayed(pendingClipboardClear, clearAfterSeconds * 1000L);
        }

        JSObject result = new JSObject();
        result.put("masked", masked);
        call.resolve(result);
    }

    @PluginMethod
    public void clearSensitiveClipboard(PluginCall call) {
        clearClipboardInternal();
        call.resolve();
    }

    private void clearClipboardInternal() {
        if (pendingClipboardClear != null) {
            clipboardHandler.removeCallbacks(pendingClipboardClear);
            pendingClipboardClear = null;
        }
        Context context = getContext();
        ClipboardManager clipboard = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
        if (clipboard == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                clipboard.clearPrimaryClip();
            } else {
                clipboard.setPrimaryClip(ClipData.newPlainText("", ""));
            }
        } catch (Exception ignored) {
            // Fallback overwrite
            try {
                clipboard.setPrimaryClip(ClipData.newPlainText("", ""));
            } catch (Exception ignoredAgain) {
                // No-op
            }
        }
    }

    @PluginMethod
    public void enrollAndroidBiometricKey(PluginCall call) {
        String rawKeyBase64 = call.getString("rawKeyBase64");
        if (rawKeyBase64 == null || rawKeyBase64.isEmpty()) {
            call.reject("Missing vault key payload");
            return;
        }
        String title = call.getString("title", "Enroll Biometrics");
        String subtitle = call.getString("subtitle", "Protect Aegis Vault with Android Keystore");

        Activity activity = getActivity();
        if (!(activity instanceof FragmentActivity)) {
            call.reject("FragmentActivity required for BiometricPrompt");
            return;
        }

        FragmentActivity fragmentActivity = (FragmentActivity) activity;
        fragmentActivity.runOnUiThread(() -> {
            try {
                SecretKey secretKey = generateOrReplaceKeystoreKey();
                Cipher cipher = Cipher.getInstance(TRANSFORMATION);
                cipher.init(Cipher.ENCRYPT_MODE, secretKey);

                Executor executor = ContextCompat.getMainExecutor(fragmentActivity);
                BiometricPrompt prompt = new BiometricPrompt(
                    fragmentActivity,
                    executor,
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult authResult) {
                            byte[] rawKeyBytes = Base64.decode(rawKeyBase64, Base64.NO_WRAP);
                            try {
                                BiometricPrompt.CryptoObject cryptoObj = authResult.getCryptoObject();
                                if (cryptoObj == null || cryptoObj.getCipher() == null) {
                                    call.reject("Biometric CryptoObject unavailable");
                                    return;
                                }
                                Cipher authedCipher = cryptoObj.getCipher();
                                byte[] wrapped = authedCipher.doFinal(rawKeyBytes);
                                byte[] iv = authedCipher.getIV();

                                JSObject res = new JSObject();
                                res.put("wrappedKeyBase64", Base64.encodeToString(wrapped, Base64.NO_WRAP));
                                res.put("ivBase64", Base64.encodeToString(iv, Base64.NO_WRAP));
                                res.put("deviceLabel", "Android BiometricPrompt");
                                call.resolve(res);
                            } catch (Exception ex) {
                                call.reject("Failed to wrap vault key in Android Keystore: " + ex.getMessage());
                            } finally {
                                Arrays.fill(rawKeyBytes, (byte) 0);
                            }
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                            call.reject(errString.toString());
                        }
                    }
                );

                BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setNegativeButtonText("Cancel")
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .build();

                prompt.authenticate(promptInfo, new BiometricPrompt.CryptoObject(cipher));
            } catch (Exception ex) {
                call.reject("Could not initialize Android Keystore biometrics: " + ex.getMessage());
            }
        });
    }

    @PluginMethod
    public void unlockAndroidBiometricKey(PluginCall call) {
        String wrappedKeyBase64 = call.getString("wrappedKeyBase64");
        String ivBase64 = call.getString("ivBase64");
        if (wrappedKeyBase64 == null || ivBase64 == null) {
            call.reject("Missing wrapped biometric key");
            return;
        }
        String title = call.getString("title", "Unlock Aegis Vault");
        String subtitle = call.getString("subtitle", "Verify biometrics to decrypt local vault");

        Activity activity = getActivity();
        if (!(activity instanceof FragmentActivity)) {
            call.reject("FragmentActivity required for BiometricPrompt");
            return;
        }

        FragmentActivity fragmentActivity = (FragmentActivity) activity;
        fragmentActivity.runOnUiThread(() -> {
            try {
                SecretKey secretKey = loadKeystoreKey();
                if (secretKey == null) {
                    call.reject("Biometric key invalidated. Unlock with Master Password and re-enroll.");
                    return;
                }
                byte[] iv = Base64.decode(ivBase64, Base64.NO_WRAP);
                Cipher cipher = Cipher.getInstance(TRANSFORMATION);
                cipher.init(Cipher.DECRYPT_MODE, secretKey, new GCMParameterSpec(128, iv));

                Executor executor = ContextCompat.getMainExecutor(fragmentActivity);
                BiometricPrompt prompt = new BiometricPrompt(
                    fragmentActivity,
                    executor,
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult authResult) {
                            byte[] decrypted = null;
                            try {
                                BiometricPrompt.CryptoObject cryptoObj = authResult.getCryptoObject();
                                if (cryptoObj == null || cryptoObj.getCipher() == null) {
                                    call.reject("Biometric CryptoObject unavailable");
                                    return;
                                }
                                byte[] wrapped = Base64.decode(wrappedKeyBase64, Base64.NO_WRAP);
                                decrypted = cryptoObj.getCipher().doFinal(wrapped);
                                JSObject res = new JSObject();
                                res.put("rawKeyBase64", Base64.encodeToString(decrypted, Base64.NO_WRAP));
                                call.resolve(res);
                            } catch (Exception ex) {
                                call.reject("Biometric decryption failed. Use your Master Password.");
                            } finally {
                                if (decrypted != null) {
                                    Arrays.fill(decrypted, (byte) 0);
                                }
                            }
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                            call.reject(errString.toString());
                        }
                    }
                );

                BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setNegativeButtonText("Use Master Password")
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .build();

                prompt.authenticate(promptInfo, new BiometricPrompt.CryptoObject(cipher));
            } catch (Exception ex) {
                call.reject("Biometric key unavailable. Unlock with Master Password.");
            }
        });
    }

    @PluginMethod
    public void clearAndroidBiometricKey(PluginCall call) {
        try {
            KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
            ks.load(null);
            if (ks.containsAlias(KEY_ALIAS)) {
                ks.deleteEntry(KEY_ALIAS);
            }
        } catch (Exception ignored) {
            // Ignore
        }
        call.resolve();
    }

    @PluginMethod
    public void getLaunchShortcut(PluginCall call) {
        JSObject res = new JSObject();
        res.put("action", MainActivity.getPendingShortcutAction());
        call.resolve(res);
    }

    @PluginMethod
    public void clearLaunchShortcut(PluginCall call) {
        MainActivity.clearPendingShortcutAction();
        call.resolve();
    }

    @PluginMethod
    public void minimizeApp(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.moveTaskToBack(true);
        }
        call.resolve();
    }

    private SecretKey generateOrReplaceKeystoreKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            ks.deleteEntry(KEY_ALIAS);
        }

        KeyGenerator keyGenerator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES,
            ANDROID_KEYSTORE
        );
        KeyGenParameterSpec.Builder specBuilder = new KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            specBuilder.setUserAuthenticationParameters(
                0,
                KeyProperties.AUTH_BIOMETRIC_STRONG
            );
        }

        keyGenerator.init(specBuilder.build());
        return keyGenerator.generateKey();
    }

    private SecretKey loadKeystoreKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (!ks.containsAlias(KEY_ALIAS)) {
            return null;
        }
        return (SecretKey) ks.getKey(KEY_ALIAS, null);
    }
}
