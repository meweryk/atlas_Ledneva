package io.github.meweryk.atlas;

import android.content.Context;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Печать страницы системным окном Android: принтер или «Сохранить как PDF». */
@CapacitorPlugin(name = "AtlasPrint")
public class AtlasPrintPlugin extends Plugin {
    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "Атлас");
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                if (pm == null) { call.reject("На этом устройстве нет службы печати"); return; }
                PrintDocumentAdapter page = getBridge().getWebView().createPrintDocumentAdapter(name);
                pm.print(name, new UntilClosed(page, call),
                    new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
            } catch (RuntimeException e) {
                call.reject("Не удалось открыть печать");
            }
        });
    }

    /** Отвечает странице, когда окно печати закрыто: до этого лист может понадобиться снова. */
    private static final class UntilClosed extends PrintDocumentAdapter {
        private final PrintDocumentAdapter page;
        private final PluginCall call;

        UntilClosed(PrintDocumentAdapter page, PluginCall call) { this.page = page; this.call = call; }

        @Override
        public void onStart() { page.onStart(); }

        @Override
        public void onLayout(PrintAttributes before, PrintAttributes after, CancellationSignal cancel, LayoutResultCallback done, Bundle extras) {
            page.onLayout(before, after, cancel, done, extras);
        }

        @Override
        public void onWrite(PageRange[] pages, ParcelFileDescriptor to, CancellationSignal cancel, WriteResultCallback done) {
            page.onWrite(pages, to, cancel, done);
        }

        @Override
        public void onFinish() { page.onFinish(); call.resolve(); }
    }
}
