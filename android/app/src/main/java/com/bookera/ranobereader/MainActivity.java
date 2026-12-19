package com.bookera.ranobereader;

import android.content.Intent;
import android.os.Bundle;
import android.view.KeyEvent;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {
    private NativeReaderPlugin reader;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeReaderPlugin.class);
        super.onCreate(savedInstanceState);

        // BridgeActivity invokes onNewIntent during super.onCreate, before reader is set.
        PluginHandle handle = bridge == null ? null : bridge.getPlugin("NativeReader");
        if (handle != null) {
            reader = (NativeReaderPlugin) handle.getInstance();
            if (savedInstanceState == null) {
                reader.handleBookIntent(getIntent());
            }
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (reader != null) {
            setIntent(intent);
            reader.handleBookIntent(intent);
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (reader != null && reader.handleVolumeKey(event)) {
            return true;
        }
        return super.dispatchKeyEvent(event);
    }
}
