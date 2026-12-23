package co.kb.estacion

import fi.iki.elonen.NanoHTTPD
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.net.HttpURLConnection
import java.net.URL
import java.util.Base64
import java.util.concurrent.atomic.AtomicInteger

/** The tablet app's local server (the contract of src/lib/reader.ts) against a fake reader: no phone, no hardware. */
class ServerTest {
    private val origin = "https://kb-toodles.vercel.app"

    init { System.setProperty("sun.net.http.allowRestrictedHeaders", "true") } // so the tests can send an Origin header

    /** Fingers are queued by the test; match() compares them as text, like the real one compares templates. */
    private class FakeReader : FingerSource {
        @Volatile override var isOpen = true
        val fingers = java.util.concurrent.LinkedBlockingQueue<ByteArray>()
        val active = AtomicInteger()
        var maxActive = 0
        override fun capture(timeoutMs: Long, recentMs: Long): ByteArray? {
            val now = active.incrementAndGet()
            synchronized(this) { maxActive = maxOf(maxActive, now) }
            try { return fingers.poll(timeoutMs, java.util.concurrent.TimeUnit.MILLISECONDS) } finally { active.decrementAndGet() }
        }
        override fun match(capture: ByteArray, candidates: List<Pair<String, List<ByteArray>>>): String? =
            candidates.firstOrNull { (_, ts) -> ts.any { it.contentEquals(capture) } }?.first
    }

    private lateinit var reader: FakeReader
    private lateinit var server: Server
    private var port = 0

    @Before fun start() {
        reader = FakeReader()
        server = Server(reader, origin, port = 0, waitMs = 300)
        server.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
        port = server.listeningPort
    }

    @After fun stop() = server.stop()

    private class Reply(val code: Int, val body: String, val headers: Map<String, String>) {
        val json get() = JSONObject(body)
    }

    private fun call(method: String, path: String, body: String? = null, origin: String? = null): Reply {
        val c = URL("http://127.0.0.1:$port$path").openConnection() as HttpURLConnection
        c.requestMethod = method
        origin?.let { c.setRequestProperty("Origin", it) }
        if (body != null) {
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toByteArray()) }
        }
        val code = c.responseCode
        val text = (if (code < 400) c.inputStream else c.errorStream)?.bufferedReader()?.readText() ?: ""
        val headers = c.headerFields.filterKeys { it != null }.mapKeys { it.key.lowercase() }.mapValues { it.value.first() }
        return Reply(code, text, headers)
    }

    private fun b64(s: String) = Base64.getEncoder().encodeToString(s.toByteArray())
    private fun candidates(vararg p: Pair<String, List<String>>) =
        JSONObject().put("candidates", org.json.JSONArray(p.map { (id, ts) -> JSONObject().put("id", id).put("templates", org.json.JSONArray(ts.map(::b64))) })).toString()

    @Test fun healthFollowsTheReader() {
        assertTrue(call("GET", "/health").json.getBoolean("ok"))
        reader.isOpen = false
        assertFalse(call("GET", "/health").json.getBoolean("ok"))
    }

    @Test fun corsAnswersOnlyToTheAppsOwnOrigin() {
        val ok = call("GET", "/health", origin = origin)
        assertEquals(origin, ok.headers["access-control-allow-origin"])
        assertEquals("true", ok.headers["access-control-allow-private-network"])
        assertNull(call("GET", "/health", origin = "https://evil.example").headers["access-control-allow-origin"])
        assertNull(call("GET", "/health").headers["access-control-allow-origin"])
    }

    @Test fun everyAnswerClosesItsConnection() {
        assertEquals("close", call("GET", "/health").headers["connection"])
        assertEquals("close", call("POST", "/match", candidates()).headers["connection"])
    }

    @Test fun preflightIsAnsweredWithNoContent() {
        val r = call("OPTIONS", "/identify", origin = origin)
        assertEquals(204, r.code)
        assertEquals("content-type", r.headers["access-control-allow-headers"])
    }

    @Test fun enrollGivesTheFingerAsBase64() {
        reader.fingers.put("finger-1".toByteArray())
        val r = call("POST", "/enroll", "{}")
        assertEquals(200, r.code)
        assertEquals(b64("finger-1"), r.json.getString("template"))
    }

    @Test fun enrollWithNoFingerIsATimeout() {
        val r = call("POST", "/enroll", "{}")
        assertEquals(408, r.code)
    }

    @Test fun withoutAReaderEnrollAndIdentifyAnswer503() {
        reader.isOpen = false
        assertEquals(503, call("POST", "/enroll", "{}").code)
        assertEquals(503, call("POST", "/identify", candidates("a" to listOf("x"))).code)
    }

    @Test fun identifyNamesTheMatchingPerson() {
        reader.fingers.put("maria-2".toByteArray())
        val r = call("POST", "/identify", candidates("juan" to listOf("juan-1"), "maria" to listOf("maria-1", "maria-2")))
        assertEquals("maria", r.json.getString("id"))
    }

    @Test fun matchComparesATemplateWithoutAnyFinger() {
        val body = JSONObject(candidates("juan" to listOf("juan-1"), "maria" to listOf("maria-1"))).put("template", b64("maria-1")).toString()
        assertEquals("maria", call("POST", "/match", body).json.getString("id"))
        val other = JSONObject(candidates("juan" to listOf("juan-1"))).put("template", b64("stranger")).toString()
        assertTrue(call("POST", "/match", other).json.isNull("id"))
    }

    @Test fun anUnknownFingerIsNoMatch() {
        reader.fingers.put("stranger".toByteArray())
        val j = call("POST", "/identify", candidates("juan" to listOf("juan-1"))).json
        assertTrue(j.isNull("id"))
        assertEquals("nomatch", j.getString("reason"))
    }

    @Test fun nobodyAtTheReaderIsATimeoutNotAnError() {
        val r = call("POST", "/identify", candidates("juan" to listOf("juan-1")))
        assertEquals(200, r.code)
        assertEquals("timeout", r.json.getString("reason"))
    }

    @Test fun noCandidatesIsNoMatch() {
        reader.fingers.put("anyone".toByteArray())
        assertEquals("nomatch", call("POST", "/identify", "{}").json.getString("reason"))
    }

    @Test fun garbageInTheBodyIsAnErrorNotACrash() {
        assertEquals(500, call("POST", "/identify", "not json").code)
        assertEquals(500, call("POST", "/identify", """{"candidates":[{"id":"a","templates":["***not-base64***"]}]}""").code)
        assertTrue(call("GET", "/health").json.getBoolean("ok")) // still serving
    }

    @Test fun unknownPathsAre404() {
        assertEquals(404, call("GET", "/nope").code)
    }

    @Test fun twoRequestsNeverShareTheReaderAtTheSameTime() {
        // the real Reader.capture is @Synchronized; the server must not depend on callers being polite, so two calls in a row must both finish
        reader.fingers.put("a".toByteArray())
        reader.fingers.put("b".toByteArray())
        val results = (1..2).map { Thread { call("POST", "/enroll", "{}") }.apply { start() } }
        results.forEach { it.join(3000) }
        assertEquals(0, reader.fingers.size)
    }
}
