package com.vr2yim.rc2500tracker;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UsbCivPlugin.class);
        registerPlugin(UsbAudioBridgePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
