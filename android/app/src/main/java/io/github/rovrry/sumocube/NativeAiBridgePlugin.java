package io.github.rovrry.sumocube;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.speech.RecognitionListener;
import android.speech.RecognitionService;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/**
 * Native Android AI Bridge:
 * 1. Real-time SSE streaming HTTP client with instant cancellation (HttpURLConnection).
 * 2. Android Keystore AES-256-GCM encryption for stored API keys.
 * 3. Multi-tier Voice Input:
 *    - Tier 1: In-app SpeechRecognizer (On-Device API 31+ / OEM RecognitionService) with live partial text & RMS.
 *    - Tier 2: System RecognizerIntent Activity fallback when available.
 *    - Tier 3: Native AAC audio recorder + multipart /audio/transcriptions cloud STT upload for ROMs without system ASR.
 */
@CapacitorPlugin(
    name = "NativeAiBridge",
    permissions = {
        @Permission(
            alias = "microphone",
            strings = {
                Manifest.permission.RECORD_AUDIO
            }
        )
    }
)
public class NativeAiBridgePlugin extends Plugin {
    private static final String KEYSTORE_PROVIDER = "AndroidKeyStore";
    private static final String KEY_ALIAS = "SuMoAiGatewayAesKey";
    private static final int GCM_IV_LEN = 12;
    private static final int GCM_TAG_BITS = 128;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, HttpURLConnection> activeConnections = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Boolean> cancelledIds = new ConcurrentHashMap<>();

    // In-app SpeechRecognizer state
    private SpeechRecognizer activeSpeechRecognizer = null;
    private PluginCall pendingSpeechCall = null;
    private String lastPartialTranscript = "";

    // Native audio recording fallback state
    private MediaRecorder activeRecorder = null;
    private File activeAudioFile = null;
    private long recordingStartMs = 0L;
    private Runnable rmsPollRunnable = null;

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

    // ==================== Multi-Tier Android Voice Input ====================

    private boolean hasMicrophonePermission() {
        return getPermissionState("microphone") == PermissionState.GRANTED;
    }

    private ComponentName findAvailableRecognitionService() {
        try {
            PackageManager pm = getContext().getPackageManager();
            List<ResolveInfo> services = pm.queryIntentServices(
                new Intent(RecognitionService.SERVICE_INTERFACE),
                0
            );
            if (services != null && !services.isEmpty()) {
                ResolveInfo first = services.get(0);
                if (first.serviceInfo != null) {
                    return new ComponentName(first.serviceInfo.packageName, first.serviceInfo.name);
                }
            }
        } catch (Exception ignored) {
            // Ignore query failure
        }
        return null;
    }

    private boolean hasSystemSpeechActivity(Intent intent) {
        try {
            PackageManager pm = getContext().getPackageManager();
            List<ResolveInfo> activities = pm.queryIntentActivities(intent, 0);
            return activities != null && !activities.isEmpty();
        } catch (Exception ignored) {
            return false;
        }
    }

    private void destroySpeechRecognizerOnMain() {
        mainHandler.post(() -> {
            if (activeSpeechRecognizer != null) {
                try {
                    activeSpeechRecognizer.cancel();
                } catch (Exception ignored) {
                    // Ignore
                }
                try {
                    activeSpeechRecognizer.destroy();
                } catch (Exception ignored) {
                    // Ignore
                }
                activeSpeechRecognizer = null;
            }
        });
    }

    @PluginMethod
    public void startVoiceRecognition(PluginCall call) {
        if (!hasMicrophonePermission()) {
            requestPermissionForAlias("microphone", call, "onVoiceMicPermissionResult");
            return;
        }
        startVoiceRecognitionInternal(call);
    }

    @PermissionCallback
    private void onVoiceMicPermissionResult(PluginCall call) {
        if (!hasMicrophonePermission()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "未授予麦克风权限，请在系统设置中开启麦克风权限后重试。");
            call.resolve(ret);
            return;
        }
        startVoiceRecognitionInternal(call);
    }

    private void startVoiceRecognitionInternal(PluginCall call) {
        final String locale = call.getString("locale", "zh-CN");
        final String prompt = call.getString("prompt", "请说出你的魔方问题或想添加的公式...");

        // Tier 1: Try in-app SpeechRecognizer (On-Device API 31+ -> default -> explicit OEM RecognitionService)
        final boolean canOnDevice = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
        final boolean canStandardService = SpeechRecognizer.isRecognitionAvailable(getContext());
        final ComponentName discoveredService = findAvailableRecognitionService();

        if (canOnDevice || canStandardService || discoveredService != null) {
            mainHandler.post(() -> {
                if (pendingSpeechCall != null) {
                    JSObject prev = new JSObject();
                    prev.put("ok", false);
                    prev.put("cancelled", true);
                    pendingSpeechCall.resolve(prev);
                    pendingSpeechCall = null;
                }
                if (activeSpeechRecognizer != null) {
                    try {
                        activeSpeechRecognizer.destroy();
                    } catch (Exception ignored) {
                        // Ignore
                    }
                    activeSpeechRecognizer = null;
                }

                SpeechRecognizer recognizer = null;
                try {
                    if (canStandardService) {
                        recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
                    } else if (discoveredService != null) {
                        recognizer = SpeechRecognizer.createSpeechRecognizer(getContext(), discoveredService);
                    } else if (canOnDevice && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
                    }
                } catch (Exception ignored) {
                    recognizer = null;
                }

                if (recognizer == null) {
                    tryActivityFallbackOrReportNoEngine(call, locale, prompt);
                    return;
                }

                activeSpeechRecognizer = recognizer;
                pendingSpeechCall = call;
                lastPartialTranscript = "";

                recognizer.setRecognitionListener(new RecognitionListener() {
                    @Override
                    public void onReadyForSpeech(Bundle params) {
                        JSObject ev = new JSObject();
                        ev.put("text", "");
                        ev.put("ready", true);
                        notifyListeners("aiVoicePartial", ev);
                    }

                    @Override
                    public void onBeginningOfSpeech() {}

                    @Override
                    public void onRmsChanged(float rmsdB) {
                        float normalized = Math.max(0f, Math.min(1f, (rmsdB + 2f) / 12f));
                        JSObject ev = new JSObject();
                        ev.put("rms", normalized);
                        notifyListeners("aiVoiceRms", ev);
                    }

                    @Override
                    public void onBufferReceived(byte[] buffer) {}

                    @Override
                    public void onEndOfSpeech() {}

                    @Override
                    public void onError(int errorCode) {
                        PluginCall pc = pendingSpeechCall;
                        pendingSpeechCall = null;
                        destroySpeechRecognizerOnMain();
                        if (pc == null) return;

                        if (!lastPartialTranscript.trim().isEmpty()) {
                            JSObject ok = new JSObject();
                            ok.put("ok", true);
                            ok.put("transcript", lastPartialTranscript.trim());
                            ok.put("mode", "system");
                            pc.resolve(ok);
                            return;
                        }

                        if (errorCode == SpeechRecognizer.ERROR_CLIENT) {
                            JSObject ret = new JSObject();
                            ret.put("ok", false);
                            ret.put("cancelled", true);
                            pc.resolve(ret);
                            return;
                        }
                        if (errorCode == SpeechRecognizer.ERROR_NO_MATCH
                            || errorCode == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                            JSObject ret = new JSObject();
                            ret.put("ok", false);
                            ret.put("error", "未检测到清晰语音，请靠近麦克风重试。");
                            pc.resolve(ret);
                            return;
                        }
                        // Service unavailable / binding error -> let JS cleanly switch to built-in audio recorder + STT!
                        JSObject ret = new JSObject();
                        ret.put("ok", false);
                        ret.put("noSystemEngine", true);
                        ret.put("error", "系统语音识别服务不可用 (code=" + errorCode + ")");
                        pc.resolve(ret);
                    }

                    @Override
                    public void onResults(Bundle results) {
                        PluginCall pc = pendingSpeechCall;
                        pendingSpeechCall = null;
                        destroySpeechRecognizerOnMain();
                        if (pc == null) return;

                        ArrayList<String> matches = results != null
                            ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            : null;
                        String best = (matches != null && !matches.isEmpty() && matches.get(0) != null)
                            ? matches.get(0).trim()
                            : lastPartialTranscript.trim();

                        JSObject ret = new JSObject();
                        if (!best.isEmpty()) {
                            ret.put("ok", true);
                            ret.put("transcript", best);
                            ret.put("mode", "system");
                        } else {
                            ret.put("ok", false);
                            ret.put("error", "未识别到清晰语音，请再试一次。");
                        }
                        pc.resolve(ret);
                    }

                    @Override
                    public void onPartialResults(Bundle partialResults) {
                        ArrayList<String> matches = partialResults != null
                            ? partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            : null;
                        if (matches != null && !matches.isEmpty() && matches.get(0) != null) {
                            lastPartialTranscript = matches.get(0).trim();
                            JSObject ev = new JSObject();
                            ev.put("text", lastPartialTranscript);
                            notifyListeners("aiVoicePartial", ev);
                        }
                    }

                    @Override
                    public void onEvent(int eventType, Bundle params) {}
                });

                Intent speechIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                speechIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                speechIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale);
                speechIntent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                speechIntent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                try {
                    recognizer.startListening(speechIntent);
                } catch (Exception e) {
                    pendingSpeechCall = null;
                    destroySpeechRecognizerOnMain();
                    tryActivityFallbackOrReportNoEngine(call, locale, prompt);
                }
            });
            return;
        }

        // Tier 2: Check RecognizerIntent Activity fallback; if absent, report noSystemEngine cleanly
        tryActivityFallbackOrReportNoEngine(call, locale, prompt);
    }

    private void tryActivityFallbackOrReportNoEngine(PluginCall call, String locale, String prompt) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale);
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);

        if (hasSystemSpeechActivity(intent)) {
            try {
                startActivityForResult(call, intent, "onVoiceRecognitionResult");
                return;
            } catch (Exception ignored) {
                // Fall through to noSystemEngine
            }
        }

        JSObject ret = new JSObject();
        ret.put("ok", false);
        ret.put("noSystemEngine", true);
        ret.put("error", "当前系统未内置标准语音识别服务");
        call.resolve(ret);
    }

    @PluginMethod
    public void stopVoiceRecognition(PluginCall call) {
        mainHandler.post(() -> {
            if (activeSpeechRecognizer != null) {
                try {
                    activeSpeechRecognizer.stopListening();
                } catch (Exception ignored) {
                    // Ignore
                }
            }
        });
        call.resolve();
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
                ret.put("mode", "system");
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

    // ==================== Tier 3: Native In-App Audio Recording + Cloud STT Upload ====================

    @PluginMethod
    public void startAudioRecording(PluginCall call) {
        if (!hasMicrophonePermission()) {
            requestPermissionForAlias("microphone", call, "onRecordMicPermissionResult");
            return;
        }
        startAudioRecordingInternal(call);
    }

    @PermissionCallback
    private void onRecordMicPermissionResult(PluginCall call) {
        if (!hasMicrophonePermission()) {
            call.reject("未授予麦克风权限，请在系统设置中开启后重试。");
            return;
        }
        startAudioRecordingInternal(call);
    }

    private void stopRmsPolling() {
        if (rmsPollRunnable != null) {
            mainHandler.removeCallbacks(rmsPollRunnable);
            rmsPollRunnable = null;
        }
    }

    private void releaseRecorder(boolean deleteFile) {
        stopRmsPolling();
        MediaRecorder r = activeRecorder;
        activeRecorder = null;
        if (r != null) {
            try {
                r.stop();
            } catch (Exception ignored) {
                // Ignore short-recording stop exception
            }
            try {
                r.reset();
            } catch (Exception ignored) {
                // Ignore
            }
            try {
                r.release();
            } catch (Exception ignored) {
                // Ignore
            }
        }
        if (deleteFile && activeAudioFile != null) {
            try {
                //noinspection ResultOfMethodCallIgnored
                activeAudioFile.delete();
            } catch (Exception ignored) {
                // Ignore
            }
            activeAudioFile = null;
        }
    }

    private void startAudioRecordingInternal(PluginCall call) {
        releaseRecorder(true);
        try {
            File outFile = new File(getContext().getCacheDir(), "sumo_voice_" + System.currentTimeMillis() + ".m4a");
            MediaRecorder recorder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? new MediaRecorder(getContext())
                : new MediaRecorder();
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioChannels(1);
            recorder.setAudioSamplingRate(16000);
            recorder.setAudioEncodingBitRate(32000);
            recorder.setOutputFile(outFile.getAbsolutePath());
            recorder.prepare();
            recorder.start();

            activeRecorder = recorder;
            activeAudioFile = outFile;
            recordingStartMs = System.currentTimeMillis();

            rmsPollRunnable = new Runnable() {
                @Override
                public void run() {
                    MediaRecorder rec = activeRecorder;
                    if (rec == null) return;
                    try {
                        int amp = rec.getMaxAmplitude();
                        float norm = Math.max(0f, Math.min(1f, (float) Math.sqrt(amp / 22000.0)));
                        JSObject ev = new JSObject();
                        ev.put("rms", norm);
                        notifyListeners("aiVoiceRms", ev);
                    } catch (Exception ignored) {
                        // Ignore poll glitch
                    }
                    if (activeRecorder != null) {
                        mainHandler.postDelayed(this, 90);
                    }
                }
            };
            mainHandler.postDelayed(rmsPollRunnable, 90);

            JSObject ret = new JSObject();
            ret.put("recording", true);
            call.resolve(ret);
        } catch (Exception e) {
            releaseRecorder(true);
            call.reject("启动麦克风录音失败：" + e.getMessage());
        }
    }

    @PluginMethod
    public void stopAudioRecording(PluginCall call) {
        File file = activeAudioFile;
        long durationMs = Math.max(0L, System.currentTimeMillis() - recordingStartMs);
        releaseRecorder(false);
        activeAudioFile = null;

        if (file == null || !file.exists() || file.length() < 256) {
            if (file != null) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "录音时间太短，请按住或说话 1 秒以上。");
            call.resolve(ret);
            return;
        }

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("filePath", file.getAbsolutePath());
        ret.put("durationMs", durationMs);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelAudioRecording(PluginCall call) {
        releaseRecorder(true);
        call.resolve();
    }

    @PluginMethod
    public void transcribeAudio(PluginCall call) {
        final String filePath = call.getString("filePath", "");
        final String urlStr = call.getString("url", "");
        final JSObject headersObj = call.getObject("headers", new JSObject());
        final String model = call.getString("model", "whisper-1");
        final String language = call.getString("language", "zh");
        final int timeoutMs = call.getInt("timeoutMs", 45000);

        if (filePath == null || filePath.trim().isEmpty() || urlStr == null || urlStr.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "缺少录音文件或语音转文字接口地址");
            call.resolve(ret);
            return;
        }

        executor.execute(() -> {
            File audioFile = new File(filePath);
            HttpURLConnection conn = null;
            try {
                if (!audioFile.exists()) {
                    JSObject ret = new JSObject();
                    ret.put("ok", false);
                    ret.put("error", "录音缓存文件不存在");
                    call.resolve(ret);
                    return;
                }

                String boundary = "----SuMoAudioBoundary" + UUID.randomUUID().toString().replace("-", "");
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(Math.min(20000, timeoutMs));
                conn.setReadTimeout(timeoutMs);
                conn.setDoOutput(true);
                conn.setDoInput(true);
                conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
                conn.setRequestProperty("Accept", "application/json");

                if (headersObj != null) {
                    Iterator<String> keys = headersObj.keys();
                    while (keys.hasNext()) {
                        String k = keys.next();
                        if ("content-type".equalsIgnoreCase(k)) continue;
                        String v = headersObj.getString(k);
                        if (v != null) {
                            conn.setRequestProperty(k, v);
                        }
                    }
                }

                try (OutputStream os = conn.getOutputStream()) {
                    writeFormField(os, boundary, "model", model != null ? model : "whisper-1");
                    if (language != null && !language.trim().isEmpty()) {
                        writeFormField(os, boundary, "language", language.trim());
                    }
                    writeFormField(os, boundary, "response_format", "json");

                    StringBuilder fileHead = new StringBuilder();
                    fileHead.append("--").append(boundary).append("\r\n");
                    fileHead.append("Content-Disposition: form-data; name=\"file\"; filename=\"voice.m4a\"\r\n");
                    fileHead.append("Content-Type: audio/mp4\r\n\r\n");
                    os.write(fileHead.toString().getBytes(StandardCharsets.UTF_8));

                    try (FileInputStream fis = new FileInputStream(audioFile)) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = fis.read(buf)) != -1) {
                            os.write(buf, 0, n);
                        }
                    }
                    os.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
                    os.flush();
                }

                int status = conn.getResponseCode();
                boolean ok = status >= 200 && status < 300;
                InputStream is = ok ? conn.getInputStream() : conn.getErrorStream();
                String respText = "";
                if (is != null) {
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        baos.write(buf, 0, n);
                    }
                    is.close();
                    respText = baos.toString("UTF-8");
                }

                JSObject ret = new JSObject();
                ret.put("status", status);
                if (!ok) {
                    ret.put("ok", false);
                    if (status == 404) {
                        ret.put("error", "当前接口未开放 /audio/transcriptions 语音转文字能力 (404)");
                    } else if (status == 401 || status == 403) {
                        ret.put("error", "语音识别接口鉴权失败 (" + status + ")，请检查 API Key");
                    } else {
                        ret.put("error", "语音转文字失败 (" + status + ")：" + respText.substring(0, Math.min(160, respText.length())));
                    }
                    call.resolve(ret);
                    return;
                }

                String transcript = respText.trim();
                try {
                    JSONObject json = new JSONObject(respText);
                    if (json.has("text")) {
                        transcript = json.optString("text", "").trim();
                    }
                } catch (Exception ignored) {
                    // Keep plain text response
                }

                if (transcript.isEmpty()) {
                    ret.put("ok", false);
                    ret.put("error", "语音转文字返回内容为空，请靠近麦克风重试。");
                } else {
                    ret.put("ok", true);
                    ret.put("transcript", transcript);
                    ret.put("mode", "cloud-stt");
                }
                call.resolve(ret);
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", "语音上传识别失败：" + (e.getMessage() != null ? e.getMessage() : "网络异常"));
                call.resolve(ret);
            } finally {
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                        // Ignore
                    }
                }
                try {
                    //noinspection ResultOfMethodCallIgnored
                    audioFile.delete();
                } catch (Exception ignored) {
                    // Ignore
                }
            }
        });
    }

    private static void writeFormField(OutputStream os, String boundary, String name, String value) throws Exception {
        StringBuilder sb = new StringBuilder();
        sb.append("--").append(boundary).append("\r\n");
        sb.append("Content-Disposition: form-data; name=\"").append(name).append("\"\r\n\r\n");
        sb.append(value).append("\r\n");
        os.write(sb.toString().getBytes(StandardCharsets.UTF_8));
    }

    @Override
    protected void handleOnDestroy() {
        destroySpeechRecognizerOnMain();
        releaseRecorder(true);
        super.handleOnDestroy();
    }
}
