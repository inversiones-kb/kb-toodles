package co.kb.estacion

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/**
 * The sounds of the station, synthesized (no audio files): what a finger got as an answer.
 * ok: one bright bell-like ping. warn: two soft falling notes. done: a rising four-note chime (something was saved).
 * Each note is a few partials with a quick attack and an exponential fade, like a struck bell or a marimba, not a flat beep.
 */
object Tones {
    private const val RATE = 22_050

    /** A note: pitch, when it starts, how long it is, how fast it fades (ms for the level to fall to a third), how loud. */
    data class Note(val hz: Int, val atMs: Int, val lenMs: Int, val fadeMs: Int, val gain: Double = 1.0)

    val SCORES: Map<String, List<Note>> = mapOf(
        "ok" to listOf(Note(1760, 0, 260, 70)),
        "warn" to listOf(Note(392, 0, 220, 90), Note(294, 150, 320, 120)),
        "done" to listOf(Note(1047, 0, 300, 110, 0.8), Note(1319, 110, 300, 110, 0.85), Note(1568, 220, 300, 110, 0.9), Note(2093, 330, 620, 220)),
    )

    /** What each note is made of: the pitch and two quieter overtones (a little off the exact multiple, for the shimmer of a bell). */
    private val PARTIALS = listOf(1.0 to 1.0, 2.01 to 0.32, 3.02 to 0.1)

    fun totalMs(score: List<Note>) = score.maxOf { it.atMs + it.lenMs }

    /** 16-bit mono samples of a score; notes may overlap. Every note starts and ends smoothly, so nothing clicks. */
    fun pcm(score: List<Note>, volume: Double = 0.4): ShortArray {
        val out = DoubleArray(RATE * totalMs(score) / 1000)
        for (note in score) {
            val start = RATE * note.atMs / 1000
            val n = minOf(RATE * note.lenMs / 1000, out.size - start)
            val attack = RATE * 4 / 1000
            val release = RATE * 20 / 1000
            val tau = RATE * note.fadeMs / 1000.0 / 1.1 // ln(3) ≈ 1.1: the level falls to a third after fadeMs
            for (i in 0 until n) {
                val env = minOf(1.0, i.toDouble() / attack) * minOf(1.0, (n - 1 - i).toDouble() / release) * exp(-i / tau)
                var v = 0.0
                for ((ratio, amp) in PARTIALS) v += amp * sin(2 * PI * note.hz * ratio * i / RATE)
                out[start + i] += v / 1.42 * env * note.gain
            }
        }
        return ShortArray(out.size) { (out[it].coerceIn(-1.0, 1.0) * volume * Short.MAX_VALUE).toInt().toShort() }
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
