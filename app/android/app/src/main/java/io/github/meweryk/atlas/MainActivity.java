package io.github.meweryk.atlas;

import android.os.Bundle;

import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(AtlasFilesPlugin.class);
        registerPlugin(AtlasUpdatePlugin.class);
        registerPlugin(VollUsbPlugin.class);
        registerPlugin(AtlasPrintPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
