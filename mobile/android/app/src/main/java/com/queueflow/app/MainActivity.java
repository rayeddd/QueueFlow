package com.queueflow.app;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Allow cleartext HTTP subresources (e.g. http://10.0.2.2:3000) from https://localhost origin in debug builds only
        if (BuildConfig.DEBUG) {
            WebView webView = getBridge().getWebView();
            if (webView != null) {
                webView.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            }
        }
    }
}

