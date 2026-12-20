package app.aegisvault.offline;

import android.content.Intent;
import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

/**
 * Aegis Vault Main Activity.
 * - Enables FLAG_SECURE before the first frame renders so Android blocks screenshots,
 *   screen recording, and app-switcher (Recents) thumbnails by default.
 * - Registers the native AegisAndroidSecurityPlugin for hardware-backed BiometricPrompt,
 *   Android 13+ masked sensitive clipboard, and launcher shortcut handoff.
 */
public class MainActivity extends BridgeActivity {
    private static volatile String pendingShortcutAction = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Engage OS-level screenshot and Recents thumbnail blocking immediately
        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        );

        captureShortcutIntent(getIntent());
        registerPlugin(AegisAndroidSecurityPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureShortcutIntent(intent);
    }

    private void captureShortcutIntent(Intent intent) {
        if (intent == null) return;
        String extra = intent.getStringExtra("aegis_shortcut");
        if (extra != null && !extra.trim().isEmpty()) {
            pendingShortcutAction = extra.trim();
            return;
        }
        if (intent.getData() != null) {
            String queryShortcut = intent.getData().getQueryParameter("shortcut");
            if (queryShortcut != null && !queryShortcut.trim().isEmpty()) {
                pendingShortcutAction = queryShortcut.trim();
            }
        }
    }

    public static String getPendingShortcutAction() {
        return pendingShortcutAction;
    }

    public static void clearPendingShortcutAction() {
        pendingShortcutAction = null;
    }
}
