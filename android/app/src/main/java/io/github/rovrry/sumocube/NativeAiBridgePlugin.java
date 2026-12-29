package io.github.rovrry.sumocube;

import android.app.Activity;
import android.content.Intent;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.speech.RecognizerIntent;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Native Android AI Bridge:
 * 1. Real-time SSE streaming HTTP client with instant cancellation (HttpURLConnection).
 * 2. Android Keystore AES-256-GCM encryption for stored API keys.
 * 3. Native Android speech-to-text voice recognition via RecognizerIntent.
 */
@CapacitorPlugin(name = "NativeAiBridge")
public class NativeAiBridgePlugin extends Plugin {
    private static final String KEYSTORE_PROVIDER = "AndroidKeyStore";
    private static final String KEY_ALIAS = "SuMoAiGatewayAesKey";
    private static final int GCM_IV_LEN = 12;
    private static final int GCM_TAG_BITS = 128;

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, HttpURLConnection> activeConnections = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Boolean> cancelledIds = new ConcurrentHashMap<>();

    private SecretKey getOrCreateSecretKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE_PROVIDER);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            KeyStore.SecretKeyEntry entry = (KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null);
            if (entry != null && entry.getSecretKey() != null) {
                return entry.getSecretKey();
            }
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build();
        kg.init(spec);
        return kg.generateKey();
    }

    @PluginMethod
    public void encryptSecret(PluginCall call) {
        String plain = call.getString("plainText", "");
        if (plain == null || plain.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("cipherBase64", "");
            call.resolve(ret);
            return;
        }
        try {
            SecretKey key = getOrCreateSecretKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] iv = cipher.getIV();
            byte[] encrypted = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            byte[] combined = new byte[iv.length + encrypted.length];
            System.arraycopy(iv, 0, combined, 0, iv.length);
            System.arraycopy(encrypted, 0, combined, iv.length, encrypted.length);

            JSObject ret = new JSObject();
            ret.put("cipherBase64", Base64.encodeToString(combined, Base64.NO_WRAP));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Android Keystore 加密失败：" + e.getMessage());
        }
    }

    @PluginMethod
    public void decryptSecret(PluginCall call) {
        String cipherBase64 = call.getString("cipherBase64", "");
        if (cipherBase64 == null || cipherBase64.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("plainText", "");
            call.resolve(ret);
            return;
        }
        try {
            byte[] combined = Base64.decode(cipherBase64, Base64.NO_WRAP);
            if (combined.length <= GCM_IV_LEN) {
                JSObject ret = new JSObject();
                ret.put("plainText", "");
                call.resolve(ret);
                return;
            }
            byte[] iv = new byte[GCM_IV_LEN];
            byte[] encrypted = new byte[combined.length - GCM_IV_LEN];
            System.arraycopy(combined, 0, iv, 0, GCM_IV_LEN);
            System.arraycopy(combined, GCM_IV_LEN, encrypted, 0, encrypted.length);

            SecretKey key = getOrCreateSecretKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(GCM_TAG_BITS, iv));
            byte[] plainBytes = cipher.doFinal(encrypted);

            JSObject ret = new JSObject();
            ret.put("plainText", new String(plainBytes, StandardCharsets.UTF_8));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Android Keystore 解密失败：" + e.getMessage());
        }
    }

    @PluginMethod
    public void streamRequest(PluginCall call) {
        final String requestId = call.getString("requestId", "req-" + System.currentTimeMillis());
        final String urlStr = call.getString("url", "");
        final String method = call.getString("method", "POST");
        final JSObject headersObj = call.getObject("headers", new JSObject());
        final String bodyStr = call.getString("body", null);
        final int timeoutMs = call.getInt("timeoutMs", 60000);
        final boolean expectStream = Boolean.TRUE.equals(call.getBoolean("stream", false));

        if (urlStr == null || urlStr.trim().isEmpty()) {
            call.reject("Missing request URL");
            return;
        }

        cancelledIds.remove(requestId);

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                activeConnections.put(requestId, conn);

                conn.setRequestMethod(method);
                conn.setConnectTimeout(Math.min(20000, timeoutMs));
                conn.setReadTimeout(timeoutMs);
                conn.setDoInput(true);

                if (headersObj != null) {
                    Iterator<String> keys = headersObj.keys();
                    while (keys.hasNext()) {
                        String k = keys.next();
                        String v = headersObj.getString(k);
                        if (v != null) {
                            conn.setRequestProperty(k, v);
                        }
                    }
                }

                if (bodyStr != null && ("POST".equalsIgnoreCase(method) || "PUT".equalsIgnoreCase(method))) {
                    conn.setDoOutput(true);
                    byte[] payload = bodyStr.getBytes(StandardCharsets.UTF_8);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(payload);
                        os.flush();
                    }
                }

                int status = conn.getResponseCode();
                boolean ok = status >= 200 && status < 300;
                String contentType = conn.getContentType();
                boolean isSse = ok && expectStream
                    && contentType != null
                    && contentType.toLowerCase(Locale.ROOT).contains("text/event-stream");

                InputStream stream = ok ? conn.getInputStream() : conn.getErrorStream();
                if (stream == null) {
                    JSObject ret = new JSObject();
                    ret.put("status", status);
                    ret.put("ok", ok);
                    ret.put("text", "");
                    ret.put("streamed", false);
                    ret.put("cancelled", Boolean.TRUE.equals(cancelledIds.get(requestId)));
                    call.resolve(ret);
                    return;
                }

                if (isSse) {
                    StringBuilder rawAll = new StringBuilder();
                    try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = reader.readLine()) != null) {
                            if (Boolean.TRUE.equals(cancelledIds.get(requestId))) {
                                break;
                            }
                            rawAll.append(line).append('\n');
                            String trimmed = line.trim();
                            if (!trimmed.isEmpty() && !trimmed.startsWith(":") && !trimmed.startsWith("event:")) {
                                JSObject ev = new JSObject();
                                ev.put("requestId", requestId);
                                ev.put("line", trimmed);
                                notifyListeners("aiStreamLine", ev);
                            }
                        }
                    }
                    boolean wasCancelled = Boolean.TRUE.equals(cancelledIds.get(requestId));
                    JSObject ret = new JSObject();
                    ret.put("status", status);
                    ret.put("ok", ok && !wasCancelled);
                    ret.put("text", rawAll.toString());
                    ret.put("streamed", true);
                    ret.put("cancelled", wasCancelled);
                    call.resolve(ret);
                } else {
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = stream.read(buf)) != -1) {
                        if (Boolean.TRUE.equals(cancelledIds.get(requestId))) {
                            break;
                        }
                        baos.write(buf, 0, n);
                    }
                    stream.close();
                    boolean wasCancelled = Boolean.TRUE.equals(cancelledIds.get(requestId));
                    JSObject ret = new JSObject();
                    ret.put("status", status);
                    ret.put("ok", ok && !wasCancelled);
                    ret.put("text", baos.toString("UTF-8"));
                    ret.put("streamed", false);
                    ret.put("cancelled", wasCancelled);
                    call.resolve(ret);
                }
            } catch (Exception e) {
                boolean wasCancelled = Boolean.TRUE.equals(cancelledIds.get(requestId));
                if (wasCancelled) {
                    JSObject ret = new JSObject();
                    ret.put("status", 0);
                    ret.put("ok", false);
                    ret.put("text", "");
                    ret.put("streamed", false);
                    ret.put("cancelled", true);
                    call.resolve(ret);
                } else {
                    call.reject(e.getMessage() != null ? e.getMessage() : "HTTP request failed");
                }
            } finally {
                activeConnections.remove(requestId);
                cancelledIds.remove(requestId);
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                        // Ignore
                    }
                }
            }
        });
    }

    @PluginMethod
    public void cancelRequest(PluginCall call) {
        String requestId = call.getString("requestId", "");
        if (requestId != null && !requestId.isEmpty()) {
            cancelledIds.put(requestId, true);
            HttpURLConnection conn = activeConnections.remove(requestId);
            if (conn != null) {
                executor.execute(() -> {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                        // Ignore
                    }
                });
            }
        } else {
            for (String key : activeConnections.keySet()) {
                cancelledIds.put(key, true);
                HttpURLConnection conn = activeConnections.remove(key);
                if (conn != null) {
                    executor.execute(() -> {
                        try {
                            conn.disconnect();
                        } catch (Exception ignored) {
                            // Ignore
                        }
                    });
                }
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void startVoiceRecognition(PluginCall call) {
        String locale = call.getString("locale", "zh-CN");
        String prompt = call.getString("prompt", "请说出你的魔方问题或想添加的公式...");

        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale);
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);

        try {
            startActivityForResult(call, intent, "onVoiceRecognitionResult");
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "当前设备未安装系统语音识别服务，请使用键盘输入或安装系统语音引擎。");
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void onVoiceRecognitionResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (matches != null && !matches.isEmpty() && matches.get(0) != null && !matches.get(0).trim().isEmpty()) {
                ret.put("ok", true);
                ret.put("transcript", matches.get(0).trim());
                call.resolve(ret);
                return;
            }
        }
        if (result.getResultCode() == Activity.RESULT_CANCELED) {
            ret.put("ok", false);
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        ret.put("ok", false);
        ret.put("error", "未识别到清晰语音，请再试一次。");
        call.resolve(ret);
    }
}
