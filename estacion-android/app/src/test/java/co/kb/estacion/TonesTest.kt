package co.kb.estacion

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TonesTest {
    @Test fun everySoundHasItsLength() {
        // 110 ms, 130+70+130 ms, 120+120+240 ms at 22 050 samples a second
        assertEquals(2425, Tones.pcm(Tones.SCORES.getValue("ok")).size)
        assertEquals(7275, Tones.pcm(Tones.SCORES.getValue("warn")).size)
        assertEquals(10_584, Tones.pcm(Tones.SCORES.getValue("done")).size)
    }

    @Test fun aSilenceIsSilentAndNotesStartAndEndAtZero() {
        val pcm = Tones.pcm(Tones.SCORES.getValue("warn"))
        assertEquals(0, pcm.first().toInt())
        assertEquals(0, pcm.last().toInt())
        assertTrue(pcm.drop(2866).take(1500).all { it.toInt() == 0 }) // the 70 ms between the two beeps
        assertTrue(pcm.any { it > 1000 })
    }
}
