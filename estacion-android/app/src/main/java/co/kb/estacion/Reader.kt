package co.kb.estacion

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.zkteco.android.biometric.FingerprintExceptionListener
import com.zkteco.android.biometric.core.device.ParameterHelper
import com.zkteco.android.biometric.core.device.TransportType
import com.zkteco.android.biometric.core.utils.LogHelper
import com.zkteco.android.biometric.module.fingerprintreader.FingerprintCaptureListener
import com.zkteco.android.biometric.module.fingerprintreader.FingerprintSensor
import com.zkteco.android.biometric.module.fingerprintreader.FingprintFactory
import com.zkteco.android.biometric.module.fingerprintreader.ZKFingerService
import com.zkteco.android.biometric.module.fingerprintreader.exception.FingerprintException
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * The ZK9500 behind ZKTeco's SDK. Kept open and capturing while the app is up; a finger that nobody asked for is dropped.
 * Nothing is stored: templates come in with each request and are compared in memory.
 */
class Reader(private val ctx: Context) : FingerSource {
    companion object {
        const val ACTION_PERMISSION = "co.kb.estacion.USB_PERMISSION"
        private const val TAG = "Reader"
        private const val VID = 0x1b55
        private val PIDS = setOf(0x0120, 0x0124)
        private const val MIN_SCORE = 70 // same threshold as the SDK demo
    }

    @Volatile override var isOpen = false
        private set
    private var sensor: FingerprintSensor? = null
    /** Templates the SDK produced, each with the moment it did: a finger placed while nobody was listening yet is still good for a moment. */
    private val captures = LinkedBlockingQueue<Pair<ByteArray, Long>>()
    private val main = Handler(Looper.getMainLooper())
    private val usb get() = ctx.getSystemService(Context.USB_SERVICE) as UsbManager

    private fun find(): UsbDevice? = usb.deviceList.values.firstOrNull { it.vendorId == VID && it.productId in PIDS }

    /** Opens the reader if it is plugged in; asks for USB permission first if needed. Safe to call any time. */
    @Synchronized fun start() {
        if (isOpen) return
        val dev = find() ?: return
        if (usb.hasPermission(dev)) return open(dev.productId)
        // The permission answer comes back as a broadcast (MainActivity calls start() again).
        val flags = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        usb.requestPermission(dev, PendingIntent.getBroadcast(ctx, 0, Intent(ACTION_PERMISSION).setPackage(ctx.packageName), flags))
    }

    private var rebooted = false

    private fun open(pid: Int) {
        var s: FingerprintSensor? = null
        try {
            LogHelper.setLevel(Log.ERROR) // VERBOSE wrote ~80 lines a second while waiting for a finger
            val params = hashMapOf<String, Any>(ParameterHelper.PARAM_KEY_VID to VID, ParameterHelper.PARAM_KEY_PID to pid)
            s = FingprintFactory.createFingerprintSensor(ctx, TransportType.USB, params)
            s.open(0)
            s.setFingerprintCaptureListener(0, object : FingerprintCaptureListener {
                override fun captureOK(img: ByteArray?) {}
                override fun captureError(e: FingerprintException?) {}
                override fun extractOK(template: ByteArray?) { template?.let { captures.offer(it.copyOf() to System.currentTimeMillis()) } }
                override fun extractError(code: Int) {}
            })
            s.SetFingerprintExceptionListener(FingerprintExceptionListener {
                Log.w(TAG, "device exception, reopening")
                close()
                main.postDelayed({ start() }, 2000)
            })
            s.startCapture(0)
            sensor = s
            isOpen = true
            rebooted = false
            Log.i(TAG, "reader open")
        } catch (e: Exception) {
            Log.e(TAG, "open failed", e)
            close()
            // As the SDK demo does: reset the reader once; it re-attaches and MainActivity calls start() again.
            if (!rebooted && s != null) {
                rebooted = true
                try { s.openAndReboot(0) } catch (e2: Exception) { Log.e(TAG, "reboot failed", e2) }
            }
        }
    }

    @Synchronized fun close() {
        val s = sensor ?: return
        sensor = null
        isOpen = false
        try { s.stopCapture(0); s.close(0) } catch (_: Exception) {}
        try { FingprintFactory.destroy(s) } catch (_: Exception) {}
    }

    private val generation = java.util.concurrent.atomic.AtomicInteger()

    /**
     * Waits for one finger; null if nobody comes within the time. The newest request wins: an older one still waiting (its page moved on)
     * gives up, so it can never steal a finger meant for the new one. No lock: start() and close() must never wait behind a capture.
     */
    override fun capture(timeoutMs: Long, recentMs: Long): ByteArray? {
        val mine = generation.incrementAndGet()
        // A finger that arrived while nobody listened (the pause between two rounds, the moment a message stays on screen) is kept for `recentMs`
        // and answered now; anything older is forgotten. recentMs = 0: only a finger placed from now on (enrollment must never take an old one).
        val oldest = System.currentTimeMillis() - recentMs
        while (true) { val head = captures.peek() ?: break; if (head.second >= oldest) break else captures.poll() }
        val end = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < end) {
            if (generation.get() != mine) return null
            captures.poll(100, TimeUnit.MILLISECONDS)?.let { return it.first }
        }
        return null
    }

    /** The id whose stored templates best match this capture, or null if none reaches the threshold. */
    override fun match(capture: ByteArray, candidates: List<Pair<String, List<ByteArray>>>): String? {
        var best: String? = null
        var bestScore = MIN_SCORE - 1
        for ((id, templates) in candidates) for (t in templates) {
            val score = ZKFingerService.verify(t, capture)
            if (score > bestScore) { best = id; bestScore = score }
        }
        return best
    }
}
