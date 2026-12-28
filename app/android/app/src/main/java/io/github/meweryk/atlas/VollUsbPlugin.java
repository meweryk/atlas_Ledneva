package io.github.meweryk.atlas;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Прибор Фолля, подключённый к телефону кабелем (OTG). Читает показания и передаёт их странице Атласа,
 * выполняет команды ячейкам памяти. Работает только с этим прибором (FFFF:0201), в интернет не выходит.
 */
@CapacitorPlugin(name = "VollUsb")
public class VollUsbPlugin extends Plugin {
    private static final int VID = 0xFFFF, PID = 0x0201, TIMEOUT = 500;
    private static final String ACTION = "io.github.meweryk.atlas.USB_PERMISSION";

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService commands = Executors.newSingleThreadExecutor();
    /** К прибору обращается либо чтение показаний, либо команда. */
    private final Object gate = new Object();

    private UsbManager usb;
    private boolean registered, wanted, asking;
    private volatile Session session;

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            String a = i.getAction();
            if (ACTION.equals(a)) {
                asking = false;
                UsbDevice d = find();
                if (d != null && usb.hasPermission(d)) open(); else if (wanted) state(false, d == null ? "none" : "denied");
            } else if (UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(a)) {
                asking = false;
                if (wanted && session == null) open();
            } else if (UsbManager.ACTION_USB_DEVICE_DETACHED.equals(a) && find() == null) {
                asking = false;
                close();
                if (wanted) state(false, "none");
            }
        }
    };

    @Override
    public void load() { usb = (UsbManager) getContext().getSystemService(Context.USB_SERVICE); }

    private void state(boolean on, String why) {
        JSObject o = new JSObject();
        o.put("on", on);
        o.put("why", why);
        notifyListeners("state", o);
    }

    private UsbDevice find() {
        if (usb == null) return null;
        for (UsbDevice d : usb.getDeviceList().values()) if (d.getVendorId() == VID && d.getProductId() == PID) return d;
        return null;
    }

    // ---------- Подключение (всё в главном потоке) ----------
    @PluginMethod
    public void start(PluginCall call) {
        main.post(() -> {
            wanted = true;
            if (!registered) {
                IntentFilter f = new IntentFilter(ACTION);
                f.addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED);
                f.addAction(UsbManager.ACTION_USB_DEVICE_DETACHED);
                ContextCompat.registerReceiver(getContext(), receiver, f, ContextCompat.RECEIVER_NOT_EXPORTED);
                registered = true;
            }
            asking = false;
            Session s = session;
            if (s != null && s.on) state(true, ""); else if (s == null) open();
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> { wanted = false; close(); call.resolve(); });
    }

    private void open() {
        if (!wanted || session != null) return;
        if (usb == null || !getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_USB_HOST)) { state(false, "host"); return; }
        UsbDevice d = find();
        if (d == null) { state(false, "none"); return; }
        if (!usb.hasPermission(d)) {
            if (asking) return;                    // повторно не спрашиваем, пока не ответили
            asking = true;
            state(false, "ask");
            Intent i = new Intent(ACTION).setPackage(getContext().getPackageName());
            // Android дописывает в ответ сведения о приборе, поэтому намерение изменяемое; адресовано только этому приложению
            int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
            usb.requestPermission(d, PendingIntent.getBroadcast(getContext(), 0, i, flags));
            return;
        }
        session = new Session(d);
        session.start();
        awake(true);
    }

    private void close() {
        Session s = session;
        session = null;
        if (s != null) s.run = false;
        awake(false);
    }

    /** Пока идёт замер, экран не гаснет. */
    private void awake(boolean on) {
        if (getActivity() == null) return;
        if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override
    protected void handleOnPause() { if (session != null) { close(); state(false, "none"); } }

    @Override
    protected void handleOnResume() {
        UsbDevice d;
        if (!wanted || session != null) return;
        if ((d = find()) != null && usb.hasPermission(d)) open();
    }

    @Override
    protected void handleOnDestroy() {
        wanted = false;
        close();
        commands.shutdown();
        if (registered) { getContext().unregisterReceiver(receiver); registered = false; }
    }

    // ---------- Команды ячейкам ----------
    @PluginMethod
    public void cmd(PluginCall call) {
        String op = call.getString("op", "");
        int[] cells = VollCells.parse(call.getString("cells", ""));
        commands.execute(() -> {
            Session s = session;
            String res;
            if (s == null || !s.on) res = VollCells.bad("прибор не подключён");
            else synchronized (gate) {
                try { res = s.on ? s.cells.run(op, cells) : VollCells.bad("прибор не подключён"); }
                catch (Exception e) { res = VollCells.bad(e.getMessage()); }
            }
            JSObject o = new JSObject();
            o.put("json", res);
            call.resolve(o);
        });
    }

    // ---------- Чтение показаний ----------
    private final class Session extends Thread implements VollCells.Link {
        volatile boolean run = true, on;
        final VollCells cells = new VollCells(this);
        private final UsbDevice device;
        private UsbDeviceConnection link;
        private UsbInterface face;

        Session(UsbDevice d) { super("voll-usb"); device = d; }

        private boolean connect() {
            for (int i = 0; i < device.getInterfaceCount(); i++) {
                if (device.getInterface(i).getInterfaceClass() == UsbConstants.USB_CLASS_HID) { face = device.getInterface(i); break; }
            }
            if (face == null) return false;
            try { link = usb.openDevice(device); } catch (RuntimeException e) { return false; }
            return link != null && link.claimInterface(face, true);
        }

        // GET_REPORT, входной отчёт № 1 — то же, что HidD_GetInputReport в Windows
        @Override
        public byte[] read() {
            byte[] b = new byte[VollCells.LEN];
            int n = link.controlTransfer(0xA1, 0x01, 0x0101, face.getId(), b, b.length, TIMEOUT);
            return n >= 7 && b[0] == 1 ? b : null;
        }
        // SET_REPORT, выходной отчёт № 2 — то же, что HidD_SetOutputReport
        @Override
        public boolean write(byte[] o) { return link.controlTransfer(0x21, 0x09, 0x0202, face.getId(), o, o.length, TIMEOUT) == o.length; }
        @Override
        public void pause(int ms) throws InterruptedException { Thread.sleep(ms); }

        @Override
        public void run() {
            synchronized (gate) {
                if (run && connect()) { try { cells.reset(); } catch (Exception ignored) { /* ответит чтение */ } }   // сумматор пуст
                else if (run) run = false;
            }
            int bad = 0;
            try {
                while (run && bad < 5) {
                    byte[] b;
                    synchronized (gate) { b = read(); }
                    if (b == null) { bad++; Thread.sleep(50); continue; }
                    bad = 0;
                    if (!on && run) { on = true; state(true, ""); }
                    JSObject o = new JSObject();
                    o.put("v", (b[5] & 255) | (b[6] & 255) << 8);
                    if (run) notifyListeners("raw", o);
                    Thread.sleep(15);
                }
            } catch (InterruptedException | RuntimeException ignored) { /* закрываемся */ }
            synchronized (gate) {
                on = false;
                if (link != null) { if (face != null) link.releaseInterface(face); link.close(); }
            }
            // Связь пропала сама: сообщаем и пробуем снова через секунду, пока прибор виден
            main.post(() -> {
                if (session != this) return;
                close();
                if (!wanted) return;
                state(false, find() == null ? "none" : "open");
                main.postDelayed(() -> { if (wanted && session == null && find() != null) open(); }, 1000);
            });
        }
    }
}
