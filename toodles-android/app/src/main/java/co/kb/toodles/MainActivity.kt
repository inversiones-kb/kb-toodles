package co.kb.toodles

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.view.WindowInsetsController
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

// The web app in a WebView. What the browser cannot do is added around it: while the call screen is open a foreground
// service keeps the microphone and shows the controls. The web app is not changed for this: a small script watches the
// call screen by its button labels (components/assistant/VoiceCall.tsx) and the notification taps those buttons.
private const val WATCH = """
(() => {
  if (window.__toodlesWatch) return;
  let last = "none";
  window.__toodlesWatch = setInterval(() => {
    const call = document.querySelector('[aria-label="Conversación por voz"]');
    const now = !call ? "none" : call.querySelector('[aria-label="Encender el micrófono"]') ? "paused" : "live";
    if (now !== last) ToodlesApp.call((last = now));
  }, 700);
})()
"""

class MainActivity : Activity() {
    private lateinit var web: WebView
    private var inCall = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // The test build can be inspected from the Mac (chrome://inspect, adb).
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.addJavascriptInterface(this, "ToodlesApp")
        web.webViewClient = object : WebViewClient() {
            // Only our app stays inside: anything else (and its scripts) goes to the phone's browser.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (ours(request.url)) return false
                startActivity(Intent(Intent.ACTION_VIEW, request.url))
                return true
            }

            override fun onPageFinished(view: WebView, url: String) = view.evaluateJavascript(WATCH, null)
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                if (ours(request.origin) && granted(Manifest.permission.RECORD_AUDIO))
                    request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                else request.deny()
            }
        }
        setContentView(web)
        // The phone's bars take the app's own background (the manifest's theme_color), with light icons.
        val dark = 0xFF121212.toInt()
        window.statusBarColor = dark
        window.navigationBarColor = dark
        window.isNavigationBarContrastEnforced = false
        window.insetsController?.setSystemBarsAppearance(0, WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS)
        web.setBackgroundColor(dark)
        CallService.tap = { label -> web.post { web.evaluateJavascript("document.querySelector('[aria-label=\"$label\"]')?.click()", null) } }
        requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.POST_NOTIFICATIONS), 1)
        web.loadUrl(BuildConfig.APP_ORIGIN)
    }

    private fun ours(url: Uri) = url.host == Uri.parse(BuildConfig.APP_ORIGIN).host
    private fun granted(permission: String) = checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    /** "live", "paused" or "none", from the script above. */
    @JavascriptInterface
    fun call(state: String) = runOnUiThread {
        inCall = state != "none"
        val service = Intent(this, CallService::class.java).putExtra("paused", state == "paused")
        if (!inCall) stopService(service)
        // The microphone service can only start with the app in front, which is when a call is opened.
        else if (granted(Manifest.permission.RECORD_AUDIO)) startForegroundService(service)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
    }

    override fun onDestroy() {
        stopService(Intent(this, CallService::class.java))
        web.destroy()
        super.onDestroy()
    }
}
