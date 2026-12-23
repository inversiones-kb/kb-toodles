package co.kb.estacion

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.math.PI
import kotlin.math.sin

/**
 * The sounds of the station, synthesized (no audio files): what a finger got as an answer.
 * ok: one short high beep. warn: two low beeps. done: a rising three-note chime (something was saved).
 */
object Tones {
    private const val RATE = 22_050
    /** (frequency in Hz, milliseconds); 0 Hz is a silence. */
    val SCORES: Map<String, List<Pair<Int, Int>>> = mapOf(
        "ok" to listOf(1568 to 110),
        "warn" to listOf(330 to 130, 0 to 70, 330 to 130),
        "done" to listOf(1046 to 120, 1318 to 120, 1568 to 240),
    )

    /** 16-bit mono samples of a score. Each note fades in and out over a few milliseconds so it never clicks. */
    fun pcm(score: List<Pair<Int, Int>>, volume: Double = 0.45): ShortArray {
        val out = ArrayList<Short>()
        for ((hz, ms) in score) {
            val n = RATE * ms / 1000
            val fade = minOf(n / 4, RATE * 8 / 1000)
            for (i in 0 until n) {
                val edge = minOf(i, n - 1 - i)
                val env = if (edge < fade) edge.toDouble() / fade else 1.0
                out.add(if (hz == 0) 0 else (sin(2 * PI * hz * i / RATE) * env * volume * Short.MAX_VALUE).toInt().toShort())
            }
        }
        return out.toShortArray()
    }

    /** Plays a score in the background; an unknown name is silence. */
    fun play(kind: String) {
        val score = SCORES[kind] ?: return
        Thread {
            val samples = pcm(score)
            val track = AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setBufferSizeInBytes(samples.size * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build()
            try {
                track.write(samples, 0, samples.size)
                track.play()
                Thread.sleep(samples.size * 1000L / RATE + 60)
            } finally {
                track.release()
            }
        }.start()
    }
}
