package io.github.meweryk.atlas;

import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * Сохранение файлов (window.Capacitor.Plugins.AtlasFiles): WebView не умеет <a download>, поэтому
 * страница передаёт файл кусками: begin() → append()… → finish(). Кусками — потому что WAV на
 * 10 минут занимает больше 200 МБ и целиком через мост не проходит.
 */
@CapacitorPlugin(name = "AtlasFiles")
public class AtlasFilesPlugin extends Plugin {
    private static final long MAX_FILE = 300L * 1024 * 1024;
    private static final int MAX_CHUNK = 4 * 1024 * 1024;

    private File part;
    private FileOutputStream out;
    private String name;
    private long size;

    private File tmp() {
        return new File(getContext().getCacheDir(), "save.part");
    }

    private void reset() {
        if (out != null) try { out.close(); } catch (IOException ignored) {}
        out = null;
        //noinspection ResultOfMethodCallIgnored
        if (part != null) part.delete();
        part = null;
        name = null;
        size = 0;
    }

    @Override
    public void load() {
        //noinspection ResultOfMethodCallIgnored
        tmp().delete();
    }

    @PluginMethod
    public synchronized void begin(PluginCall call) {
        if (out != null) { call.reject("Другой файл ещё сохраняется", "BUSY"); return; }
        String n = FileSaver.safeName(call.getString("name"));
        if (n == null) { call.reject("Недопустимое имя файла", "BAD_NAME"); return; }
        try {
            part = tmp();
            out = new FileOutputStream(part);
            name = n;
            size = 0;
            call.resolve();
        } catch (IOException e) {
            reset();
            call.reject("Нет места для файла: " + e.getMessage());
        }
    }

    @PluginMethod
    public synchronized void append(PluginCall call) {
        String b64 = call.getString("base64");
        if (out == null || b64 == null) { call.reject("Сохранение не начато"); return; }
        if (b64.length() > MAX_CHUNK) { reset(); call.reject("Слишком большой кусок"); return; }
        try {
            byte[] data = Base64.decode(b64, Base64.DEFAULT);
            size += data.length;
            if (size > MAX_FILE) throw new IOException("файл больше 300 МБ");
            out.write(data);
            call.resolve();
        } catch (IOException | IllegalArgumentException e) {
            reset();
            call.reject("Не удалось сохранить: " + e.getMessage());
        }
    }

    @PluginMethod
    public synchronized void finish(PluginCall call) {
        if (out == null) { call.reject("Сохранение не начато"); return; }
        try {
            out.close();
            final File src = part;
            FileSaver.Result r = FileSaver.save(getContext(), name, mime(name), os -> {
                try (InputStream in = new FileInputStream(src)) {
                    byte[] b = new byte[64 * 1024];
                    int k;
                    while ((k = in.read(b)) > 0) os.write(b, 0, k);
                }
            });
            if (Boolean.TRUE.equals(call.getBoolean("share", false))) {
                FileSaver.share(getActivity(), r.uri, mime(name), name);
            }
            JSObject o = new JSObject();
            o.put("path", r.where);
            call.resolve(o);
        } catch (Exception e) {
            call.reject("Не удалось сохранить: " + e.getMessage());
        } finally {
            reset();
        }
    }

    @PluginMethod
    public synchronized void abort(PluginCall call) {
        reset();
        call.resolve();
    }

    private static String mime(String n) {
        String e = n.substring(n.lastIndexOf('.') + 1).toLowerCase();
        switch (e) {
            case "json": return "application/json";
            case "csv": return "text/csv";
            case "wav": return "audio/x-wav";
            case "png": return "image/png";
            case "jpg": return "image/jpeg";
            case "svg": return "image/svg+xml";
            default: return "text/plain";
        }
    }

    @Override
    protected void handleOnDestroy() {
        reset();
        super.handleOnDestroy();
    }
}
