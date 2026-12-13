package mx.tuapp.pos;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Impresoras térmicas Bluetooth (ESC/POS)
        registerPlugin(ThermalPrinterPlugin.class);
        super.onCreate(savedInstanceState);
        fitSystemBars();
        handleBackButton();
        // Mismo tamaño de letra en todos los teléfonos, aunque tengan la letra del sistema más grande
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().getSettings().setTextZoom(100);
        }
        // El emulador de Android dibuja mal la app con aceleración gráfica (pantallas partidas al abrir menús o ventanas).
        // Solo ahí se dibuja por software; en teléfonos reales no cambia nada.
        if (isEmulator() && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setLayerType(View.LAYER_TYPE_SOFTWARE, null);
        }
    }

    /**
     * Botón "atrás" del teléfono: le pregunta a la app qué hacer (cerrar ventana, menú o regresar de pantalla).
     * En la pantalla principal la app se manda al fondo en lugar de cerrarse.
     */
    private void handleBackButton() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                final WebView web = getBridge() != null ? getBridge().getWebView() : null;
                if (web == null) { moveTaskToBack(true); return; }
                web.evaluateJavascript("(function(){try{return window.__appBack?window.__appBack():'none'}catch(e){return 'none'}})()", (res) -> {
                    String r = res == null ? "" : res.replace("\"", "");
                    if (r.equals("handled")) return;
                    if (r.equals("none") && web.canGoBack()) { web.goBack(); return; }
                    moveTaskToBack(true);
                });
            }
        });
    }

    /**
     * La app no se dibuja debajo de la barra de la hora ni de los botones de Android:
     * se aparta ese espacio con el color de fondo de la app. Con el teclado abierto, la pantalla se encoge.
     */
    private void fitSystemBars() {
        final int bg = Color.parseColor("#F3F4F6");
        getWindow().getDecorView().setBackgroundColor(bg);
        WindowInsetsControllerCompat ctl = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        ctl.setAppearanceLightStatusBars(true);
        ctl.setAppearanceLightNavigationBars(true);
        final View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(getWindow().getDecorView(), (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            content.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(getWindow().getDecorView());
    }

    private static boolean isEmulator() {
        String hw = Build.HARDWARE == null ? "" : Build.HARDWARE;
        String fp = Build.FINGERPRINT == null ? "" : Build.FINGERPRINT;
        String model = Build.MODEL == null ? "" : Build.MODEL;
        return hw.contains("ranchu") || hw.contains("goldfish") || fp.contains("generic") || fp.contains("emulator")
            || model.contains("sdk_gphone") || model.contains("Emulator");
    }
}
