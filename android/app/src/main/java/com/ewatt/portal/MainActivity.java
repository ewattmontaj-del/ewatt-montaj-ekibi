package com.ewatt.portal;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /**
     * OneSignal Android SDK'nın varsayılan bildirim kanalı.
     * Uygulama yüklenirken sesli + titreşimli olarak önceden oluşturulur;
     * böylece kullanıcı ayarları değiştirmediği sürece push bildirimleri
     * ses ve titreşimle gelir.
     */
    private static final String ONESIGNAL_DEFAULT_CHANNEL_ID = "fcm_fallback_notification_channel";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        ensureSoundNotificationChannel();
    }

    private void ensureSoundNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;

        NotificationChannel existing = manager.getNotificationChannel(ONESIGNAL_DEFAULT_CHANNEL_ID);
        if (existing != null
                && existing.getImportance() >= NotificationManager.IMPORTANCE_DEFAULT
                && existing.getSound() != null
                && existing.shouldVibrate()) {
            return;
        }

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        NotificationChannel channel = new NotificationChannel(
                ONESIGNAL_DEFAULT_CHANNEL_ID,
                "EWATT Bildirimleri",
                NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Yeni sipariş ve üretim bildirimleri (sesli + titreşimli)");
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[]{200, 100, 200});
        channel.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, audioAttributes);
        manager.createNotificationChannel(channel);
    }

    @Override
    public void onStart() {
        super.onStart();
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        WebSettings settings = webView.getSettings();
        if (WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK)) {
            WebSettingsCompat.setForceDark(settings, WebSettingsCompat.FORCE_DARK_OFF);
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK_STRATEGY)) {
            WebSettingsCompat.setForceDarkStrategy(settings, WebSettingsCompat.DARK_STRATEGY_WEB_THEME_DARKENING_ONLY);
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(settings, false);
        }
    }
}
