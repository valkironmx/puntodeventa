package mx.tuapp.pos;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothSocket;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.util.Base64;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/**
 * Impresoras térmicas por Bluetooth (ESC/POS).
 * - Bluetooth clásico (puerto serie): impresoras que se vinculan en Ajustes.
 * - Bluetooth de baja energía (BLE): impresoras pequeñas que no aparecen en Ajustes (MP210, PT-210, etc.).
 * La búsqueda muestra lo vinculado y lo que está cerca. La conexión se deja abierta para imprimir al instante.
 */
@CapacitorPlugin(
    name = "ThermalPrinter",
    permissions = {
        @Permission(alias = "bt", strings = { Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN }),
        @Permission(alias = "loc", strings = { Manifest.permission.ACCESS_FINE_LOCATION })
    }
)
public class ThermalPrinterPlugin extends Plugin {
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    // Servicio y característica de escritura que usan las impresoras BLE más comunes
    private static final String[][] KNOWN = {
        { "000018f0-0000-1000-8000-00805f9b34fb", "00002af1-0000-1000-8000-00805f9b34fb" },
        { "49535343-fe7d-4ae5-8fa9-9fafd205e455", "49535343-8841-43f4-a8d4-ecbe34729bb3" },
        { "e7810a71-73ae-499d-8c15-faa9aef0c3f2", "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f" },
        { "0000ff00-0000-1000-8000-00805f9b34fb", "0000ff02-0000-1000-8000-00805f9b34fb" },
        { "0000ae30-0000-1000-8000-00805f9b34fb", "0000ae01-0000-1000-8000-00805f9b34fb" },
        { "0000fee7-0000-1000-8000-00805f9b34fb", "0000fec7-0000-1000-8000-00805f9b34fb" },
    };

    private BluetoothSocket socket;
    private String socketAddress;

    private BluetoothGatt gatt;
    private String gattAddress;
    private BluetoothGattCharacteristic wchar;
    private int payload = 20;
    private volatile CountDownLatch connLatch, svcLatch, mtuLatch;
    private final Semaphore writeSem = new Semaphore(0);
    private volatile boolean gattConnected;

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    /* ---------- Permisos ---------- */
    private boolean modern() { return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S; }
    private String alias() { return modern() ? "bt" : "loc"; }
    private boolean needsPermission() { return getPermissionState(alias()) != PermissionState.GRANTED; }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        if (needsPermission()) {
            call.reject(modern() ? "Permite \"Dispositivos cercanos\" para buscar la impresora" : "Permite la ubicación para buscar la impresora (Android lo pide para Bluetooth)");
            return;
        }
        if ("print".equals(call.getMethodName())) doPrint(call); else doList(call);
    }

    /* ---------- Búsqueda ---------- */
    @PluginMethod
    public void list(PluginCall call) {
        if (needsPermission()) { requestPermissionForAlias(alias(), call, "afterPermission"); return; }
        doList(call);
    }

    private static boolean looksLikePrinter(String name) {
        if (name == null) return false;
        String n = name.toUpperCase(Locale.ROOT);
        return n.matches(".*(PRINT|POS|MP\\d|PT-?\\d|RPP|MTP|HY-?LINK|HYLINK|QS\\d|BT-?\\d|XP-|GOOJPRT|MUNBYN|ZJ-|58|80MM|THERMAL|TICKET|INNER|CLOUDPRINT|PERIPAGE|M58|P58|PL58).*");
    }

    private static JSObject dev(String name, String address, boolean printer, boolean ble, boolean paired) {
        JSObject o = new JSObject();
        o.put("name", name == null || name.isEmpty() ? address : name);
        o.put("address", address);
        o.put("printer", printer);
        o.put("ble", ble);
        o.put("paired", paired);
        return o;
    }

    @SuppressLint("MissingPermission")
    private void doList(PluginCall call) {
        BluetoothAdapter a = adapter();
        if (a == null) { call.reject("Este teléfono no tiene Bluetooth"); return; }
        if (!a.isEnabled()) { call.reject("Enciende el Bluetooth del teléfono"); return; }
        final int seconds = Math.max(0, Math.min(25, call.getInt("seconds", 15)));
        final Map<String, JSObject> found = new LinkedHashMap<>();

        try {
            Set<BluetoothDevice> bonded = a.getBondedDevices();
            if (bonded != null) for (BluetoothDevice d : bonded) {
                int major = d.getBluetoothClass() == null ? 0 : d.getBluetoothClass().getMajorDeviceClass();
                boolean printer = major == BluetoothClass.Device.Major.IMAGING || major == BluetoothClass.Device.Major.UNCATEGORIZED || looksLikePrinter(d.getName());
                found.put(d.getAddress(), dev(d.getName(), d.getAddress(), printer, d.getType() == BluetoothDevice.DEVICE_TYPE_LE, true));
            }
        } catch (SecurityException ignored) { }

        if (seconds == 0) { resolveList(call, found); return; }

        // Bluetooth clásico: equipos cercanos sin vincular
        final BroadcastReceiver rx = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) {
                BluetoothDevice d = i.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                // El nombre de los equipos cercanos llega después de encontrarlos
                if (BluetoothDevice.ACTION_NAME_CHANGED.equals(i.getAction())) {
                    String nm = i.getStringExtra(BluetoothDevice.EXTRA_NAME);
                    if (d == null || nm == null || nm.isEmpty()) return;
                    synchronized (found) {
                        JSObject prev = found.get(d.getAddress());
                        if (prev == null) found.put(d.getAddress(), dev(nm, d.getAddress(), looksLikePrinter(nm), false, false));
                        else { prev.put("name", nm); if (looksLikePrinter(nm)) prev.put("printer", true); }
                    }
                    return;
                }
                if (!BluetoothDevice.ACTION_FOUND.equals(i.getAction())) return;
                BluetoothClass cls = i.getParcelableExtra(BluetoothDevice.EXTRA_CLASS);
                if (d == null) return;
                try {
                    String name = i.getStringExtra(BluetoothDevice.EXTRA_NAME);
                    if (name == null || name.isEmpty()) name = d.getName();
                    int major = cls == null ? 0 : cls.getMajorDeviceClass();
                    boolean printer = major == BluetoothClass.Device.Major.IMAGING || looksLikePrinter(name);
                    synchronized (found) {
                        JSObject prev = found.get(d.getAddress());
                        if (prev == null) found.put(d.getAddress(), dev(name, d.getAddress(), printer, false, false));
                        else { if (printer) prev.put("printer", true); if (name != null && !name.isEmpty()) prev.put("name", name); prev.put("ble", false); }
                    }
                } catch (SecurityException ignored) { }
            }
        };
        try {
            IntentFilter f = new IntentFilter(BluetoothDevice.ACTION_FOUND);
            f.addAction(BluetoothDevice.ACTION_NAME_CHANGED);
            ContextCompat.registerReceiver(getContext(), rx, f, ContextCompat.RECEIVER_EXPORTED);
            a.startDiscovery();
        } catch (Exception ignored) { }

        // Bluetooth de baja energía (BLE)
        final BluetoothLeScanner le = a.getBluetoothLeScanner();
        final ScanCallback scb = new ScanCallback() {
            @Override public void onScanResult(int type, ScanResult r) { addLe(found, r); }
            @Override public void onBatchScanResults(List<ScanResult> rs) { for (ScanResult r : rs) addLe(found, r); }
        };
        try {
            if (le != null) le.startScan(null, new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), scb);
        } catch (Exception ignored) { }

        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            try { a.cancelDiscovery(); } catch (Exception ignored) { }
            try { getContext().unregisterReceiver(rx); } catch (Exception ignored) { }
            try { if (le != null) le.stopScan(scb); } catch (Exception ignored) { }
            synchronized (found) {
                // Último intento de conocer el nombre de los que siguen sin él
                for (JSObject o : found.values()) {
                    String addr = o.getString("address");
                    if (addr == null || !addr.equals(o.getString("name"))) continue;
                    try {
                        String nm = a.getRemoteDevice(addr).getName();
                        if (nm != null && !nm.isEmpty()) { o.put("name", nm); if (looksLikePrinter(nm)) o.put("printer", true); }
                    } catch (Exception ignored) { }
                }
                resolveList(call, found);
            }
        }, seconds * 1000L);
    }

    @SuppressLint("MissingPermission")
    private void addLe(Map<String, JSObject> found, ScanResult r) {
        BluetoothDevice d = r.getDevice();
        if (d == null) return;
        ScanRecord rec = r.getScanRecord();
        String name = null;
        try { name = d.getName(); } catch (SecurityException ignored) { }
        if ((name == null || name.isEmpty()) && rec != null) name = rec.getDeviceName();
        boolean printer = looksLikePrinter(name);
        if (rec != null && rec.getServiceUuids() != null) {
            for (ParcelUuid u : rec.getServiceUuids()) {
                String s = u.getUuid().toString().toLowerCase(Locale.ROOT);
                for (String[] k : KNOWN) if (k[0].equals(s)) printer = true;
            }
        }
        // Los equipos BLE sin nombre casi nunca son impresoras: se omiten para no llenar la lista
        if ((name == null || name.isEmpty()) && !printer) return;
        synchronized (found) {
            JSObject prev = found.get(d.getAddress());
            if (prev == null) found.put(d.getAddress(), dev(name, d.getAddress(), printer, true, false));
            else { if (printer) prev.put("printer", true); if (!prev.optBoolean("paired")) prev.put("ble", true); }
        }
    }

    private void resolveList(PluginCall call, Map<String, JSObject> found) {
        JSArray out = new JSArray();
        for (JSObject o : found.values()) out.put(o);
        JSObject r = new JSObject();
        r.put("devices", out);
        call.resolve(r);
    }

    /* ---------- Impresión ---------- */
    @PluginMethod
    public void print(PluginCall call) {
        if (needsPermission()) { requestPermissionForAlias(alias(), call, "afterPermission"); return; }
        doPrint(call);
    }

    private void doPrint(PluginCall call) {
        String address = call.getString("address");
        String data = call.getString("data");
        boolean ble = Boolean.TRUE.equals(call.getBoolean("ble", false));
        if (address == null || data == null) { call.reject("Falta la impresora o el ticket"); return; }
        final byte[] bytes = Base64.decode(data, Base64.DEFAULT);
        new Thread(() -> {
            try {
                if (ble) sendBle(address, bytes); else sendClassic(address, bytes);
                call.resolve();
            } catch (Exception first) {
                // La conexión se pudo caer (impresora apagada un momento): se reintenta una vez,
                // y si era clásica se prueba por BLE (algunas impresoras solo tienen BLE)
                close();
                try {
                    if (ble) sendBle(address, bytes);
                    else { try { sendClassic(address, bytes); } catch (Exception e) { close(); sendBle(address, bytes); } }
                    call.resolve();
                } catch (Exception e) {
                    close();
                    call.reject("No se pudo imprimir. Revisa que la impresora esté encendida, cerca y que no esté conectada a otra app.");
                }
            }
        }).start();
    }

    @PluginMethod
    public void disconnect(PluginCall call) { close(); call.resolve(); }

    /* Bluetooth clásico */
    private synchronized void sendClassic(String address, byte[] bytes) throws IOException {
        BluetoothSocket s = connectClassic(address);
        OutputStream os = s.getOutputStream();
        for (int i = 0; i < bytes.length; i += 512) {
            os.write(bytes, i, Math.min(512, bytes.length - i));
            os.flush();
            try { Thread.sleep(15); } catch (InterruptedException ignored) { }
        }
    }

    @SuppressLint("MissingPermission")
    private BluetoothSocket connectClassic(String address) throws IOException {
        if (socket != null && socket.isConnected() && address.equals(socketAddress)) return socket;
        closeClassic();
        BluetoothAdapter a = adapter();
        if (a == null) throw new IOException("Este teléfono no tiene Bluetooth");
        if (!a.isEnabled()) throw new IOException("Enciende el Bluetooth del teléfono");
        BluetoothDevice d = a.getRemoteDevice(address);
        try { a.cancelDiscovery(); } catch (SecurityException ignored) { }
        BluetoothSocket s;
        try {
            s = d.createRfcommSocketToServiceRecord(SPP);
            s.connect();
        } catch (IOException e) {
            try {
                s = d.createInsecureRfcommSocketToServiceRecord(SPP);
                s.connect();
            } catch (IOException e2) {
                try {
                    Method m = d.getClass().getMethod("createRfcommSocket", int.class);
                    s = (BluetoothSocket) m.invoke(d, 1);
                    s.connect();
                } catch (Exception e3) {
                    throw new IOException("No se pudo conectar con la impresora");
                }
            }
        }
        socket = s;
        socketAddress = address;
        return s;
    }

    /* Bluetooth de baja energía */
    private final BluetoothGattCallback gcb = new BluetoothGattCallback() {
        @Override public void onConnectionStateChange(BluetoothGatt g, int status, int state) {
            gattConnected = state == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS;
            CountDownLatch l = connLatch; if (l != null) l.countDown();
            if (!gattConnected) { writeSem.release(); }
        }
        @Override public void onServicesDiscovered(BluetoothGatt g, int status) { CountDownLatch l = svcLatch; if (l != null) l.countDown(); }
        @Override public void onMtuChanged(BluetoothGatt g, int mtu, int status) {
            if (status == BluetoothGatt.GATT_SUCCESS) payload = Math.max(20, Math.min(180, mtu - 3));
            CountDownLatch l = mtuLatch; if (l != null) l.countDown();
        }
        @Override public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic c, int status) { writeSem.release(); }
    };

    @SuppressLint("MissingPermission")
    private synchronized void sendBle(String address, byte[] bytes) throws Exception {
        connectBle(address);
        BluetoothGattCharacteristic c = wchar;
        boolean noResp = (c.getProperties() & BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0;
        int type = noResp ? BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE : BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT;
        for (int i = 0; i < bytes.length; i += payload) {
            byte[] part = java.util.Arrays.copyOfRange(bytes, i, Math.min(bytes.length, i + payload));
            if (!gattConnected) throw new IOException("Se perdió la conexión con la impresora");
            writeSem.drainPermits();
            boolean ok = false;
            for (int t = 0; t < 60 && !ok; t++) {
                ok = write(c, part, type);
                if (!ok) Thread.sleep(25);
            }
            if (!ok) throw new IOException("La impresora no aceptó los datos");
            writeSem.tryAcquire(noResp ? 300 : 2000, TimeUnit.MILLISECONDS);
            // Pausa corta: las impresoras pequeñas tienen poco espacio para guardar lo que llega
            Thread.sleep(noResp ? 12 : 2);
        }
    }

    @SuppressLint("MissingPermission")
    @SuppressWarnings("deprecation")
    private boolean write(BluetoothGattCharacteristic c, byte[] part, int type) {
        if (Build.VERSION.SDK_INT >= 33) {
            return gatt.writeCharacteristic(c, part, type) == BluetoothGatt.GATT_SUCCESS;
        }
        c.setWriteType(type);
        c.setValue(part);
        return gatt.writeCharacteristic(c);
    }

    @SuppressLint("MissingPermission")
    private void connectBle(String address) throws Exception {
        if (gatt != null && gattConnected && wchar != null && address.equals(gattAddress)) return;
        closeBle();
        BluetoothAdapter a = adapter();
        if (a == null) throw new IOException("Este teléfono no tiene Bluetooth");
        if (!a.isEnabled()) throw new IOException("Enciende el Bluetooth del teléfono");
        try { a.cancelDiscovery(); } catch (SecurityException ignored) { }
        BluetoothDevice d = a.getRemoteDevice(address);
        payload = 20;
        connLatch = new CountDownLatch(1);
        gatt = Build.VERSION.SDK_INT >= 23 ? d.connectGatt(getContext(), false, gcb, BluetoothDevice.TRANSPORT_LE) : d.connectGatt(getContext(), false, gcb);
        gattAddress = address;
        if (!connLatch.await(12, TimeUnit.SECONDS) || !gattConnected) throw new IOException("No se pudo conectar con la impresora");
        Thread.sleep(300);
        mtuLatch = new CountDownLatch(1);
        if (gatt.requestMtu(185)) mtuLatch.await(3, TimeUnit.SECONDS);
        svcLatch = new CountDownLatch(1);
        if (!gatt.discoverServices() || !svcLatch.await(12, TimeUnit.SECONDS)) throw new IOException("La impresora no respondió");
        wchar = findWritable(gatt);
        if (wchar == null) throw new IOException("Este equipo no parece ser una impresora");
    }

    private static BluetoothGattCharacteristic findWritable(BluetoothGatt g) {
        for (String[] k : KNOWN) {
            BluetoothGattService s = g.getService(UUID.fromString(k[0]));
            if (s == null) continue;
            BluetoothGattCharacteristic c = s.getCharacteristic(UUID.fromString(k[1]));
            if (c != null && writable(c)) return c;
            for (BluetoothGattCharacteristic x : s.getCharacteristics()) if (writable(x)) return x;
        }
        for (BluetoothGattService s : g.getServices()) {
            String u = s.getUuid().toString().toLowerCase(Locale.ROOT);
            // Se saltan los servicios estándar (nombre, batería, información del equipo)
            if (u.startsWith("00001800") || u.startsWith("00001801") || u.startsWith("0000180a") || u.startsWith("0000180f")) continue;
            for (BluetoothGattCharacteristic x : s.getCharacteristics()) if (writable(x)) return x;
        }
        return null;
    }

    private static boolean writable(BluetoothGattCharacteristic c) {
        int p = c.getProperties();
        return (p & (BluetoothGattCharacteristic.PROPERTY_WRITE | BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE)) != 0;
    }

    /* Cierre */
    private synchronized void closeClassic() {
        if (socket != null) { try { socket.close(); } catch (IOException ignored) { } }
        socket = null;
        socketAddress = null;
    }

    @SuppressLint("MissingPermission")
    private void closeBle() {
        if (gatt != null) { try { gatt.disconnect(); gatt.close(); } catch (Exception ignored) { } }
        gatt = null; gattAddress = null; wchar = null; gattConnected = false;
    }

    private void close() { closeClassic(); closeBle(); }

    @Override
    protected void handleOnDestroy() { close(); }
}
