package io.github.rovrry.sumocube;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.BackEventCompat;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private int lastSafeTopDp = 0;
    private int lastSafeBottomDp = 0;
    private OnBackPressedCallback predictiveBackCallback;

    private final class PredictiveBackBridge {
        @JavascriptInterface
        public void setCanGoBack(final boolean canGoBack) {
            runOnUiThread(() -> {
                if (predictiveBackCallback != null) {
                    predictiveBackCallback.setEnabled(canGoBack);
                }
            });
        }
    }

    private float normalizedTouchY(@NonNull BackEventCompat backEvent) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        int height = webView != null ? webView.getHeight() : getResources().getDisplayMetrics().heightPixels;
        if (height <= 0) return 0.5f;
        float ratio = backEvent.getTouchY() / (float) height;
        return Math.max(0f, Math.min(1f, ratio));
    }

    private void evalInWebView(final String js) {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void pushSafeAreaInsetsToWebView() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        final String js =
            "document.documentElement.style.setProperty('--cb-safe-top','" + lastSafeTopDp + "px');" +
            "document.documentElement.style.setProperty('--cb-safe-bottom','" + lastSafeBottomDp + "px');";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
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
                webView.addJavascriptInterface(new PredictiveBackBridge(), "SuMoPredictiveBack");
                WebSettings ws = webView.getSettings();
                // Disable WebView page-level pinch zoom so Android feels like a native app (3D cube & pet keep custom pinch)
                ws.setSupportZoom(false);
                ws.setBuiltInZoomControls(false);
                ws.setDisplayZoomControls(false);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
                }
            }
        }

        // Native Android 13–15+ Predictive Back Callback:
        // Disabled on root home screen (so OS natively animates Predictive Back-to-Home preview),
        // enabled whenever an in-app modal/detail/secondary tab can be dismissed with live finger-tracked progress.
        predictiveBackCallback = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackStarted(@NonNull BackEventCompat backEvent) {
                int edge = backEvent.getSwipeEdge();
                float ty = normalizedTouchY(backEvent);
                evalInWebView("window.__sumoPredictiveBackStart&&window.__sumoPredictiveBackStart(" + edge + "," + ty + ");");
            }

            @Override
            public void handleOnBackProgressed(@NonNull BackEventCompat backEvent) {
                float progress = Math.max(0f, Math.min(1f, backEvent.getProgress()));
                int edge = backEvent.getSwipeEdge();
                float ty = normalizedTouchY(backEvent);
                evalInWebView("window.__sumoPredictiveBackProgress&&window.__sumoPredictiveBackProgress(" + progress + "," + edge + "," + ty + ");");
            }

            @Override
            public void handleOnBackCancelled() {
                evalInWebView("window.__sumoPredictiveBackCancel&&window.__sumoPredictiveBackCancel();");
            }

            @Override
            public void handleOnBackPressed() {
                evalInWebView("window.__sumoPredictiveBackCommit&&window.__sumoPredictiveBackCommit();");
            }
        };
        getOnBackPressedDispatcher().addCallback(this, predictiveBackCallback);

        // Let WebView bleed edge-to-edge behind top status bar & bottom gesture bar; expose exact CSS safe insets
        View content = findViewById(android.R.id.content);
        if (content != null) {
            ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                float density = getResources().getDisplayMetrics().density;
                if (density <= 0f) density = 1f;
                lastSafeTopDp = Math.round(bars.top / density);
                lastSafeBottomDp = Math.round(bars.bottom / density);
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
