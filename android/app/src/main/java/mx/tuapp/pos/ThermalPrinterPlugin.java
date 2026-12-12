package mx.tuapp.pos;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.os.Build;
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

import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.util.Set;
import java.util.UUID;

/**
 * Impresoras térmicas por Bluetooth clásico (perfil de puerto serie, ESC/POS).
 * La impresora se vincula primero en Ajustes › Bluetooth del teléfono (PIN 0000 o 1234).
 * La conexión se deja abierta para que los siguientes tickets salgan al instante.
 */
@CapacitorPlugin(
    name = "ThermalPrinter",
    permissions = { @Permission(alias = "bt", strings = { Manifest.permission.BLUETOOTH_CONNECT }) }
)
public class ThermalPrinterPlugin extends Plugin {
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private BluetoothSocket socket;
    private String socketAddress;

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    /** En Android 12+ hay que pedir permiso de "Dispositivos cercanos" */
    private boolean needsPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && getPermissionState("bt") != PermissionState.GRANTED;
    }

    @PluginMethod
    public void list(PluginCall call) {
        if (needsPermission()) { requestPermissionForAlias("bt", call, "afterPermission"); return; }
        doList(call);
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        if (needsPermission()) { call.reject("Permite \"Dispositivos cercanos\" para usar la impresora"); return; }
        if ("print".equals(call.getMethodName())) doPrint(call); else doList(call);
    }

    @SuppressLint("MissingPermission")
    private void doList(PluginCall call) {
        BluetoothAdapter a = adapter();
        if (a == null) { call.reject("Este teléfono no tiene Bluetooth"); return; }
        if (!a.isEnabled()) { call.reject("Enciende el Bluetooth del teléfono"); return; }
        JSArray out = new JSArray();
        Set<BluetoothDevice> bonded = a.getBondedDevices();
        if (bonded != null) {
            for (BluetoothDevice d : bonded) {
                JSObject o = new JSObject();
                o.put("name", d.getName() == null ? d.getAddress() : d.getName());
                o.put("address", d.getAddress());
                int major = d.getBluetoothClass() == null ? 0 : d.getBluetoothClass().getMajorDeviceClass();
                // 0x0600 = impresoras/imágenes; 0x1F00 = sin clase (muchas impresoras baratas)
                o.put("printer", major == 0x0600 || major == 0x1F00);
                out.put(o);
            }
        }
        JSObject r = new JSObject();
        r.put("devices", out);
        call.resolve(r);
    }

    @PluginMethod
    public void print(PluginCall call) {
        if (needsPermission()) { requestPermissionForAlias("bt", call, "afterPermission"); return; }
        doPrint(call);
    }

    private void doPrint(PluginCall call) {
        String address = call.getString("address");
        String data = call.getString("data");
        if (address == null || data == null) { call.reject("Falta la impresora o el ticket"); return; }
        final byte[] bytes = Base64.decode(data, Base64.DEFAULT);
        new Thread(() -> {
            try {
                send(address, bytes);
                call.resolve();
            } catch (IOException first) {
                // La conexión guardada se pudo caer (impresora apagada un momento): se reintenta una vez
                close();
                try { send(address, bytes); call.resolve(); }
                catch (Exception e) { close(); call.reject("No se pudo imprimir. Revisa que la impresora esté encendida y cerca. (" + e.getMessage() + ")"); }
            } catch (Exception e) {
                close();
                call.reject(e.getMessage() == null ? "No se pudo imprimir" : e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void disconnect(PluginCall call) { close(); call.resolve(); }

    private synchronized void send(String address, byte[] bytes) throws IOException {
        BluetoothSocket s = connect(address);
        OutputStream os = s.getOutputStream();
        // En partes para no llenar el búfer de impresoras pequeñas
        for (int i = 0; i < bytes.length; i += 512) {
            os.write(bytes, i, Math.min(512, bytes.length - i));
            os.flush();
            try { Thread.sleep(15); } catch (InterruptedException ignored) { }
        }
    }

    @SuppressLint("MissingPermission")
    private BluetoothSocket connect(String address) throws IOException {
        if (socket != null && socket.isConnected() && address.equals(socketAddress)) return socket;
        close();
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
            // Algunas impresoras solo aceptan la conexión "insegura" o por el canal 1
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

    private synchronized void close() {
        if (socket != null) { try { socket.close(); } catch (IOException ignored) { } }
        socket = null;
        socketAddress = null;
    }

    @Override
    protected void handleOnDestroy() { close(); }
}
