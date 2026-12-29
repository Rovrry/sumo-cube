package io.github.rovrry.sumocube;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Native Android BLE GATT bridge for SuMo Smart Cube (GAN Gen2, MoYu MHC/MY3, QiYi QYSC).
 * Reuses the cross-platform TypeScript protocol decoders by forwarding raw notification bytes as base64.
 */
@CapacitorPlugin(
    name = "SmartCubeBle",
    permissions = {
        @Permission(
            alias = "bleScan",
            strings = {
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT
            }
        ),
        @Permission(
            alias = "bleLegacyLocation",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION
            }
        )
    }
)
public class SmartCubeBlePlugin extends Plugin {
    private static final UUID CCCD_UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final String[] SMART_CUBE_PREFIXES = {
        "GAN", "MG", "AICUBE", "MHC", "WCU_MY3", "MY3", "QY-QYSC"
    };
    private static final String[] SMART_CUBE_SERVICE_UUIDS = {
        "6e400001-b5a3-f393-e0a9-e50e24dc4179",
        "00001000-0000-1000-8000-00805f9b34fb",
        "0783b03e-7735-b5a0-1760-a305d2795cb0",
        "0000fff0-0000-1000-8000-00805f9b34fb"
    };

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Map<String, JSObject> discoveredMap = new LinkedHashMap<>();

    private BluetoothLeScanner activeScanner = null;
    private ScanCallback activeScanCallback = null;
    private Runnable scanTimeoutRunnable = null;
    private BluetoothGatt activeGatt = null;
    private PluginCall pendingConnectCall = null;
    private UUID targetServiceUuid = null;
    private UUID targetNotifyUuid = null;

    private BluetoothAdapter getBluetoothAdapter() {
        BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return manager != null ? manager.getAdapter() : null;
    }

    private boolean hasRequiredBlePermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return getPermissionState("bleScan") == PermissionState.GRANTED;
        }
        return getPermissionState("bleLegacyLocation") == PermissionState.GRANTED;
    }

    private boolean isLocationEnabledIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return true;
        }
        LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) return true;
        try {
            return lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
                || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
        } catch (Exception ignored) {
            return true;
        }
    }

    private static UUID parseBleUuid(String raw) {
        if (raw == null) return null;
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        if (clean.startsWith("0x")) {
            clean = clean.substring(2);
        }
        if (clean.length() == 4) {
            clean = "0000" + clean + "-0000-1000-8000-00805f9b34fb";
        } else if (clean.length() == 8) {
            clean = clean + "-0000-1000-8000-00805f9b34fb";
        }
        try {
            return UUID.fromString(clean);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static boolean isSmartCubeMatch(String name, ScanResult result) {
        if (name != null && !name.trim().isEmpty()) {
            String upper = name.trim().toUpperCase(Locale.ROOT);
            for (String prefix : SMART_CUBE_PREFIXES) {
                if (upper.startsWith(prefix)) {
                    return true;
                }
            }
        }
        if (result != null && result.getScanRecord() != null) {
            List<ParcelUuid> uuids = result.getScanRecord().getServiceUuids();
            if (uuids != null) {
                for (ParcelUuid pu : uuids) {
                    String s = pu.getUuid().toString().toLowerCase(Locale.ROOT);
                    for (String target : SMART_CUBE_SERVICE_UUIDS) {
                        if (s.equals(target)) {
                            return true;
                        }
                    }
                }
            }
        }
        return false;
    }

    @PluginMethod
    public void checkStatus(PluginCall call) {
        boolean hasBleFeature = getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE);
        BluetoothAdapter adapter = getBluetoothAdapter();
        JSObject ret = new JSObject();
        if (!hasBleFeature || adapter == null) {
            ret.put("available", false);
            ret.put("hasAdapter", false);
            ret.put("powered", false);
            ret.put("blocked", false);
            ret.put("message", "当前安卓设备不支持低功耗蓝牙 (BLE)。");
            call.resolve(ret);
            return;
        }

        boolean powered = adapter.isEnabled();
        if (!powered) {
            ret.put("available", false);
            ret.put("hasAdapter", true);
            ret.put("powered", false);
            ret.put("blocked", false);
            ret.put("message", "手机蓝牙未开启：请在系统下拉快捷栏打开蓝牙开关后重试。");
            call.resolve(ret);
            return;
        }

        if (!isLocationEnabledIfNeeded()) {
            ret.put("available", false);
            ret.put("hasAdapter", true);
            ret.put("powered", true);
            ret.put("blocked", true);
            ret.put("message", "当前 Android 版本扫描 BLE 需开启系统定位服务，请打开定位开关后重试。");
            call.resolve(ret);
            return;
        }

        ret.put("available", true);
        ret.put("hasAdapter", true);
        ret.put("powered", true);
        ret.put("blocked", false);
        ret.put("message", "Android BLE 已就绪");
        call.resolve(ret);
    }

    @PluginMethod
    public void startScan(PluginCall call) {
        if (!hasRequiredBlePermissions()) {
            String alias = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? "bleScan" : "bleLegacyLocation";
            requestPermissionForAlias(alias, call, "onBlePermissionResult");
            return;
        }
        startScanInternal(call);
    }

    @PermissionCallback
    private void onBlePermissionResult(PluginCall call) {
        if (!hasRequiredBlePermissions()) {
            call.reject("未授予蓝牙扫描/附近设备权限，请在系统应用权限设置中允许后重试。");
            return;
        }
        startScanInternal(call);
    }

    @SuppressLint("MissingPermission")
    private void startScanInternal(PluginCall call) {
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("手机蓝牙未开启，请先打开系统蓝牙开关。");
            return;
        }
        BluetoothLeScanner scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) {
            call.reject("无法获取蓝牙扫描器，请重启蓝牙后重试。");
            return;
        }

        stopScanInternal();
        discoveredMap.clear();
        activeScanner = scanner;

        activeScanCallback = new ScanCallback() {
            @Override
            public void onScanResult(int callbackType, ScanResult result) {
                if (result == null || result.getDevice() == null) return;
                BluetoothDevice dev = result.getDevice();
                String name = null;
                try {
                    name = dev.getName();
                } catch (SecurityException ignored) {
                    return;
                }
                if ((name == null || name.isEmpty()) && result.getScanRecord() != null) {
                    name = result.getScanRecord().getDeviceName();
                }
                if (!isSmartCubeMatch(name, result)) {
                    return;
                }
                String address = dev.getAddress();
                if (address == null || address.isEmpty()) return;

                JSObject item = new JSObject();
                item.put("deviceId", address);
                item.put("deviceName", (name != null && !name.trim().isEmpty()) ? name.trim() : ("SmartCube-" + address));
                item.put("rssi", result.getRssi());

                synchronized (discoveredMap) {
                    discoveredMap.put(address, item);
                    JSArray list = new JSArray();
                    for (JSObject v : discoveredMap.values()) {
                        list.put(v);
                    }
                    JSObject payload = new JSObject();
                    payload.put("devices", list);
                    notifyListeners("bleDevices", payload);
                }
            }

            @Override
            public void onScanFailed(int errorCode) {
                JSObject err = new JSObject();
                err.put("code", errorCode);
                err.put("message", "蓝牙扫描启动失败 (code=" + errorCode + ")");
                notifyListeners("bleScanError", err);
            }
        };

        ScanSettings settings = new ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build();
        try {
            scanner.startScan(null, settings, activeScanCallback);
        } catch (Exception e) {
            call.reject("启动蓝牙扫描失败：" + e.getMessage());
            return;
        }

        // Auto-stop scan after 25s to preserve battery
        scanTimeoutRunnable = this::stopScanInternal;
        mainHandler.postDelayed(scanTimeoutRunnable, 25000);

        JSObject ok = new JSObject();
        ok.put("scanning", true);
        call.resolve(ok);
    }

    @SuppressLint("MissingPermission")
    private void stopScanInternal() {
        if (scanTimeoutRunnable != null) {
            mainHandler.removeCallbacks(scanTimeoutRunnable);
            scanTimeoutRunnable = null;
        }
        if (activeScanner != null && activeScanCallback != null) {
            try {
                activeScanner.stopScan(activeScanCallback);
            } catch (Exception ignored) {
                // Ignore stopScan race
            }
        }
        activeScanCallback = null;
        activeScanner = null;
    }

    @PluginMethod
    public void stopScan(PluginCall call) {
        stopScanInternal();
        call.resolve();
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void connect(PluginCall call) {
        if (!hasRequiredBlePermissions()) {
            call.reject("缺少蓝牙连接权限，请重新扫描并授予附近设备权限。");
            return;
        }
        String deviceId = call.getString("deviceId", "");
        String serviceRaw = call.getString("serviceUuid", "");
        String notifyRaw = call.getString("notifyUuid", "");

        if (deviceId == null || deviceId.trim().isEmpty()) {
            call.reject("缺少蓝牙设备地址 (deviceId)");
            return;
        }
        UUID svcUuid = parseBleUuid(serviceRaw);
        UUID chUuid = parseBleUuid(notifyRaw);
        if (svcUuid == null || chUuid == null) {
            call.reject("无效的智能魔方 GATT UUID");
            return;
        }

        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("手机蓝牙未开启");
            return;
        }

        stopScanInternal();
        closeGattInternal();

        BluetoothDevice device;
        try {
            device = adapter.getRemoteDevice(deviceId.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            call.reject("蓝牙设备地址格式无效：" + deviceId);
            return;
        }

        pendingConnectCall = call;
        targetServiceUuid = svcUuid;
        targetNotifyUuid = chUuid;

        BluetoothGattCallback gattCallback = new BluetoothGattCallback() {
            @Override
            public void onConnectionStateChange(BluetoothGatt gatt, int status, int newState) {
                if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                    gatt.discoverServices();
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                    boolean hadPending = pendingConnectCall != null;
                    if (hadPending) {
                        PluginCall pc = pendingConnectCall;
                        pendingConnectCall = null;
                        pc.reject("蓝牙 GATT 连接中断 (status=" + status + ")，请靠近魔方后重试。");
                    }
                    closeGattInternal();
                    JSObject ev = new JSObject();
                    ev.put("deviceId", deviceId);
                    notifyListeners("bleDisconnected", ev);
                }
            }

            @Override
            public void onServicesDiscovered(BluetoothGatt gatt, int status) {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    rejectPending("GATT 服务发现失败 (status=" + status + ")");
                    closeGattInternal();
                    return;
                }
                BluetoothGattService svc = gatt.getService(targetServiceUuid);
                if (svc == null) {
                    // Fallback: scan all services for the target notify characteristic
                    for (BluetoothGattService s : gatt.getServices()) {
                        if (s.getCharacteristic(targetNotifyUuid) != null) {
                            svc = s;
                            break;
                        }
                    }
                }
                if (svc == null) {
                    rejectPending("未在设备上找到匹配的智能魔方 GATT 服务");
                    closeGattInternal();
                    return;
                }
                BluetoothGattCharacteristic notifyChar = svc.getCharacteristic(targetNotifyUuid);
                if (notifyChar == null) {
                    rejectPending("未找到智能魔方状态通知特征值");
                    closeGattInternal();
                    return;
                }

                boolean localSet = gatt.setCharacteristicNotification(notifyChar, true);
                if (!localSet) {
                    rejectPending("无法开启 GATT 本地通知监听");
                    closeGattInternal();
                    return;
                }

                BluetoothGattDescriptor cccd = notifyChar.getDescriptor(CCCD_UUID);
                if (cccd != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        gatt.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                    } else {
                        cccd.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                        gatt.writeDescriptor(cccd);
                    }
                } else {
                    resolvePendingConnect(gatt, deviceId);
                }
            }

            @Override
            public void onDescriptorWrite(BluetoothGatt gatt, BluetoothGattDescriptor descriptor, int status) {
                if (status == BluetoothGatt.GATT_SUCCESS) {
                    resolvePendingConnect(gatt, deviceId);
                } else {
                    rejectPending("订阅魔方通知特征失败 (status=" + status + ")");
                    closeGattInternal();
                }
            }

            @Override
            public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, byte[] value) {
                emitNotificationBytes(deviceId, value);
            }

            @Override
            @SuppressWarnings("deprecation")
            public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU && characteristic != null) {
                    emitNotificationBytes(deviceId, characteristic.getValue());
                }
            }
        };

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                activeGatt = device.connectGatt(getContext(), false, gattCallback, BluetoothDevice.TRANSPORT_LE);
            } else {
                activeGatt = device.connectGatt(getContext(), false, gattCallback);
            }
        } catch (Exception e) {
            pendingConnectCall = null;
            call.reject("连接智能魔方异常：" + e.getMessage());
        }
    }

    private void emitNotificationBytes(String deviceId, byte[] bytes) {
        if (bytes == null || bytes.length == 0) return;
        JSObject payload = new JSObject();
        payload.put("deviceId", deviceId);
        payload.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
        notifyListeners("bleNotification", payload);
    }

    @SuppressLint("MissingPermission")
    private void resolvePendingConnect(BluetoothGatt gatt, String deviceId) {
        PluginCall pc = pendingConnectCall;
        pendingConnectCall = null;
        if (pc == null) return;
        String name = "";
        try {
            if (gatt != null && gatt.getDevice() != null && gatt.getDevice().getName() != null) {
                name = gatt.getDevice().getName();
            }
        } catch (SecurityException ignored) {
            // Keep empty
        }
        JSObject ret = new JSObject();
        ret.put("connected", true);
        ret.put("deviceId", deviceId);
        ret.put("deviceName", name);
        pc.resolve(ret);
    }

    private void rejectPending(String message) {
        PluginCall pc = pendingConnectCall;
        pendingConnectCall = null;
        if (pc != null) {
            pc.reject(message);
        }
    }

    @SuppressLint("MissingPermission")
    private void closeGattInternal() {
        BluetoothGatt g = activeGatt;
        activeGatt = null;
        if (g != null) {
            try {
                g.disconnect();
            } catch (Exception ignored) {
                // Ignore
            }
            try {
                g.close();
            } catch (Exception ignored) {
                // Ignore
            }
        }
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        stopScanInternal();
        rejectPending("已取消蓝牙连接");
        closeGattInternal();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        stopScanInternal();
        closeGattInternal();
        super.handleOnDestroy();
    }
}
