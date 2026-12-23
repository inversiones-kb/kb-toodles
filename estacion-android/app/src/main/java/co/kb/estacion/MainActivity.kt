package co.kb.estacion

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.webkit.JavascriptInterface
import android.view.View
import android.view.WindowManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import fi.iki.elonen.NanoHTTPD

/** What the page can ask of the tablet: a short buzz and a short sound as the answer to a finger. Nothing else is exposed, and only our own address ever loads here. */
class Haptics(private val vibrator: Vibrator?) {
    /** `kind`: "ok", "warn" or "done" (see Tones). Anything else is silence. */
    @JavascriptInterface
    fun tone(kind: String) = Tones.play(kind)

    /** `pattern` is a JSON-free list of milliseconds: "40" or "0,60,80,60" (wait, buzz, wait, buzz…). Capped, so a page can never leave it running. */
    @JavascriptInterface
    fun buzz(pattern: String) {
        val v = vibrator ?: return
        val ms = pattern.split(',').mapNotNull { it.trim().toLongOrNull()?.coerceIn(0, 400) }.take(8)
        if (ms.isEmpty()) return
        v.vibrate(if (ms.size == 1) VibrationEffect.createOneShot(ms[0], VibrationEffect.DEFAULT_AMPLITUDE) else VibrationEffect.createWaveform(ms.toLongArray(), -1))
    }
}

/** Kiosk: the store's attendance page full screen, plus the local reader server it talks to. */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var reader: Reader
    private var server: Server? = null
    private val pageUrl = "${BuildConfig.APP_ORIGIN}/${BuildConfig.BRANCH}/asistencia"

    private val usbEvents = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            if (i.action == UsbManager.ACTION_USB_DEVICE_DETACHED) reader.close() else reader.start()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        reader = Reader(applicationContext)
        // the previous instance may still hold the port for a moment after a reinstall or restart
        server = Server(reader, BuildConfig.APP_ORIGIN).also { srv ->
            repeat(10) { n -> try { if (!srv.isAlive) srv.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false) } catch (e: java.io.IOException) { if (n == 9) throw e else Thread.sleep(500) } }
        }

        val filter = IntentFilter().apply {
            addAction(Reader.ACTION_PERMISSION)
            addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
        }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(usbEvents, filter, Context.RECEIVER_NOT_EXPORTED) else registerReceiver(usbEvents, filter)

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            addJavascriptInterface(Haptics(getSystemService(Vibrator::class.java)), "Haptics")
            settings.domStorageEnabled = true // the page keeps its key and its sign-in here
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW // https page -> http://127.0.0.1:8099
            webViewClient = object : WebViewClient() {
                // Nothing outside our own address opens in this tablet.
                override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean = r.url.host != Uri.parse(BuildConfig.APP_ORIGIN).host
                // The page reads its post key from localStorage: leave it there before the page starts.
                override fun onPageStarted(v: WebView, url: String, f: android.graphics.Bitmap?) {
                    if (BuildConfig.KIOSK_KEY.isNotEmpty() && Uri.parse(url).host == Uri.parse(BuildConfig.APP_ORIGIN).host)
                        v.evaluateJavascript("localStorage.setItem('kiosk_key','${BuildConfig.KIOSK_KEY}')", null)
                }
                override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
                    if (r.isForMainFrame) {
                        v.loadData("<h2 style='font-family:sans-serif'>Sin conexión. Reintentando…</h2>", "text/html", "utf-8")
                        v.postDelayed({ v.loadUrl(pageUrl) }, 10_000)
                    }
                }
            }
        }
        setContentView(web)
        web.loadUrl(pageUrl)
    }

    override fun onResume() {
        super.onResume()
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        reader.start()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        reader.start() // launched by plugging the reader in
    }

    override fun onDestroy() {
        unregisterReceiver(usbEvents)
        server?.stop()
        reader.close()
        web.destroy()
        super.onDestroy()
    }
}
