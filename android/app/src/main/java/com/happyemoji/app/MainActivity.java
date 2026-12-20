package com.happyemoji.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ReceiveSharePlugin.class);
        registerPlugin(HappyGalleryPlugin.class);
        registerPlugin(RecentGalleryPlugin.class);
        registerPlugin(OcrPlugin.class);
        registerPlugin(SystemUiPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
