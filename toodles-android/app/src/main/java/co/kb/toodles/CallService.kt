package co.kb.toodles

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Person
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import android.os.PowerManager

/** Exists only while the call screen is open: it keeps the app (and its microphone) alive and holds the controls. */
class CallService : Service() {
    companion object {
        /** Presses the button with this label in the web app. */
        var tap: (String) -> Unit = {}
        private const val CHANNEL = "call"
    }

    private var awake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // A button of the notification.
        intent?.action?.let {
            tap(it)
            return START_NOT_STICKY
        }
        val paused = intent?.getBooleanExtra("paused", false) ?: false
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, "Conversación por voz", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val hangUp = press("Colgar")
        val toggle = button(if (paused) "Seguir" else "Pausar", if (paused) "Encender el micrófono" else "Pausar")
        val notification = Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Toodles")
            .setContentText(if (paused) "En pausa" else "Te escucho")
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setForegroundServiceBehavior31()
            .addAction(toggle)
            .apply {
                // A call notification shows its buttons without unfolding it.
                if (android.os.Build.VERSION.SDK_INT >= 31)
                    style = Notification.CallStyle.forOngoingCall(Person.Builder().setName("Toodles").build(), hangUp)
                else addAction(button("Colgar", "Colgar"))
            }
            .build()
        startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        // With the screen off the processor must stay on, only while it listens.
        awake?.takeIf { it.isHeld }?.release()
        if (!paused) awake = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "toodles:call").apply { acquire(11 * 60_000L) }
        return START_NOT_STICKY
    }

    private fun Notification.Builder.setForegroundServiceBehavior31() = apply {
        if (android.os.Build.VERSION.SDK_INT >= 31) setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    }

    private fun press(label: String) =
        PendingIntent.getService(this, label.hashCode(), Intent(this, CallService::class.java).setAction(label), PendingIntent.FLAG_IMMUTABLE)

    private fun button(title: String, label: String) = Notification.Action.Builder(null, title, press(label)).build()

    override fun onDestroy() {
        awake?.takeIf { it.isHeld }?.release()
        super.onDestroy()
    }
}
