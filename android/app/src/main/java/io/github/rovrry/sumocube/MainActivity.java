package io.github.rovrry.sumocube;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private int lastSafeTopDp = 0;
    private int lastSafeBottomDp = 0;
    private int lastImeBottomDp = 0;

    private void pushSafeAreaInsetsToWebView() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        final String js =
            "document.documentElement.style.setProperty('--cb-safe-top','" + lastSafeTopDp + "px');" +
            "document.documentElement.style.setProperty('--cb-safe-bottom','" + lastSafeBottomDp + "px');" +
            "document.documentElement.style.setProperty('--cb-ime-bottom','" + lastImeBottomDp + "px');";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SmartCubeBlePlugin.class);
        registerPlugin(NativeAiBridgePlugin.class);
        super.onCreate(savedInstanceState);

        // True edge-to-edge immersive window: transparent status & navigation bars with zero white top strip
        Window window = getWindow();
        if (window != null) {
            WindowCompat.setDecorFitsSystemWindows(window, false);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                window.setStatusBarContrastEnforced(false);
                window.setNavigationBarContrastEnforced(false);
            }
        }

        if (getBridge() != null) {
            // Auto-recover if OS freezer (e.g. ColorOS OplusHansManager / LMK) kills WebView renderer while asleep
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public void onPageLoaded(WebView webView) {
                    pushSafeAreaInsetsToWebView();
                }

                @Override
                public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                    runOnUiThread(() -> {
                        if (!isFinishing() && !isDestroyed()) {
                            recreate();
                        }
                    });
                    return true;
                }
            });

            WebView webView = getBridge().getWebView();
            if (webView != null) {
                webView.setBackgroundColor(Color.TRANSPARENT);
                WebSettings ws = webView.getSettings();
                // Disable WebView page-level pinch zoom so Android feels like a native app (3D cube & pet keep custom pinch)
                ws.setSupportZoom(false);
                ws.setBuiltInZoomControls(false);
                ws.setDisplayZoomControls(false);
                // Allow Web Audio launch splash sound effects to play smoothly on cold start
                ws.setMediaPlaybackRequiresUserGesture(false);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
                }
            }
        }

        // Let WebView bleed edge-to-edge behind top status bar & bottom gesture bar; expose exact CSS safe & IME insets
        View content = findViewById(android.R.id.content);
        if (content != null) {
            ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                float density = getResources().getDisplayMetrics().density;
                if (density <= 0f) density = 1f;
                lastSafeTopDp = Math.round(bars.top / density);
                lastSafeBottomDp = Math.round(bars.bottom / density);
                // Prevent double-counting if an OEM WebView already shrinks `view` height under adjustResize
                View decor = getWindow() != null ? getWindow().getDecorView() : null;
                int alreadyShrunkPx = 0;
                if (decor != null && decor.getHeight() > 0 && view.getHeight() > 0) {
                    alreadyShrunkPx = Math.max(0, decor.getHeight() - view.getHeight());
                }
                int remainingImePx = Math.max(0, ime.bottom - alreadyShrunkPx);
                lastImeBottomDp = Math.round(remainingImePx / density);
                view.setPadding(bars.left, 0, bars.right, 0);
                pushSafeAreaInsetsToWebView();
                return windowInsets;
            });
            ViewCompat.requestApplyInsets(content);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        // Force WebView timers & hardware surface repaint after long screen-off / OFreezer destroySurface
        if (getBridge() != null) {
            WebView webView = getBridge().getWebView();
            if (webView != null) {
                webView.onResume();
                webView.resumeTimers();
                webView.requestLayout();
                webView.invalidate();
            }
        }
        pushSafeAreaInsetsToWebView();
    }
}
