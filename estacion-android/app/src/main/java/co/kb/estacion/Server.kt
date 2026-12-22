package co.kb.estacion

import fi.iki.elonen.NanoHTTPD
import org.json.JSONObject

/**
 * The contract of src/lib/reader.ts, on 127.0.0.1 only:
 *  GET  /health   -> {ok}
 *  POST /enroll   -> {template}                 one finger, base64
 *  POST /identify -> {id} | {id:null, reason}   {candidates:[{id, templates[]}]}
 * CORS answers only to the app's own origin.
 */
/** What the server needs from the reader: the real one (Reader) or a fake in the tests. */
interface FingerSource {
    val isOpen: Boolean
    fun capture(timeoutMs: Long): ByteArray?
    fun match(capture: ByteArray, candidates: List<Pair<String, List<ByteArray>>>): String?
}

class Server(private val reader: FingerSource, private val origin: String, port: Int = 8099, private val waitMs: Long = 9_000) : NanoHTTPD("127.0.0.1", port) {
    private fun json(status: Response.IStatus, o: JSONObject) = newFixedLengthResponse(status, "application/json", o.toString())

    override fun serve(s: IHTTPSession): Response {
        val res = try { route(s) } catch (e: Exception) { json(Response.Status.INTERNAL_ERROR, JSONObject().put("error", e.message ?: "error")) }
        if (s.headers["origin"] == origin) {
            res.addHeader("Access-Control-Allow-Origin", origin)
            res.addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            res.addHeader("Access-Control-Allow-Headers", "content-type")
            res.addHeader("Access-Control-Allow-Private-Network", "true")
            res.addHeader("Vary", "Origin")
        }
        return res
    }

    private fun route(s: IHTTPSession): Response {
        if (s.method == Method.OPTIONS) return newFixedLengthResponse(Response.Status.NO_CONTENT, "text/plain", "")
        // Always read the body first: answering before it is read leaves it on the connection and the next request fails.
        val files = HashMap<String, String>()
        if (s.method == Method.POST) s.parseBody(files)
        return when (s.uri) {
            "/health" -> json(Response.Status.OK, JSONObject().put("ok", reader.isOpen))
            "/enroll" -> {
                if (!reader.isOpen) return json(Response.Status.SERVICE_UNAVAILABLE, JSONObject().put("error", "no reader"))
                val t = reader.capture(waitMs) ?: return json(Response.Status.lookup(408), JSONObject().put("error", "timeout"))
                json(Response.Status.OK, JSONObject().put("template", java.util.Base64.getEncoder().encodeToString(t)))
            }
            "/identify" -> {
                if (!reader.isOpen) return json(Response.Status.SERVICE_UNAVAILABLE, JSONObject().put("error", "no reader"))
                val list = JSONObject(files["postData"] ?: "{}").optJSONArray("candidates")
                val candidates = (0 until (list?.length() ?: 0)).map { i ->
                    val c = list!!.getJSONObject(i)
                    val ts = c.getJSONArray("templates")
                    c.getString("id") to (0 until ts.length()).map { java.util.Base64.getDecoder().decode(ts.getString(it)) }
                }
                val t = reader.capture(waitMs) ?: return json(Response.Status.OK, JSONObject().put("id", JSONObject.NULL).put("reason", "timeout"))
                val id = reader.match(t, candidates)
                json(Response.Status.OK, if (id != null) JSONObject().put("id", id) else JSONObject().put("id", JSONObject.NULL).put("reason", "nomatch"))
            }
            else -> json(Response.Status.NOT_FOUND, JSONObject().put("error", "not found"))
        }
    }
}
