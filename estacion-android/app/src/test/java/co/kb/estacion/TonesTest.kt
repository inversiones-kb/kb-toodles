package co.kb.estacion

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TonesTest {
    @Test fun everySoundHasItsLength() {
        for ((name, score) in Tones.SCORES) assertEquals(name, 22_050 * Tones.totalMs(score) / 1000, Tones.pcm(score).size)
    }

    @Test fun soundsStartAndEndAtSilenceAndAreAudibleButNotClipped() {
        for ((name, score) in Tones.SCORES) {
            val pcm = Tones.pcm(score)
            assertEquals(name, 0, pcm.first().toInt())
            assertTrue(name, kotlin.math.abs(pcm.last().toInt()) < 50)
            val peak = pcm.maxOf { kotlin.math.abs(it.toInt()) }
            assertTrue("$name peak $peak", peak in 3000..(Short.MAX_VALUE * 0.8).toInt())
        }
    }

    @Test fun anUnknownSoundIsSilenceNotACrash() = Tones.play("nope")
}
