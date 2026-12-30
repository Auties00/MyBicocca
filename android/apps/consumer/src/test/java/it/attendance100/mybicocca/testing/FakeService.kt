package it.attendance100.mybicocca.testing

import io.ktor.client.HttpClientConfig
import io.ktor.client.plugins.api.createClientPlugin
import io.ktor.http.URLProtocol
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketAddress
import java.net.URI
import java.util.Base64
import java.util.Collections
import kotlin.concurrent.thread

/**
 * Sends every HTTP request that is not for this machine to a closed port, so no test can reach a
 * real service that way; a bare socket isn't stopped. It stays on for the whole test process, where
 * Robolectric also downloads the Android it runs when the machine doesn't have it yet. Only that
 * download is let through, wherever its repository redirects it: what counts is who opens the
 * connection, not the address.
 */
object NoNetwork : ProxySelector() {
    private const val DOWNLOAD = "org.robolectric.internal.dependency.MavenArtifactFetcher\$FetchToFileTask"

    override fun select(uri: URI): List<Proxy> =
        if (uri.host == "127.0.0.1" || uri.scheme == "https" && isOpenedByDownload()) listOf(Proxy.NO_PROXY)
        else listOf(Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", 1)))

    /**
     * Whether the first code outside the JDK that led here is Robolectric's download itself. One of
     * its frames further down says nothing: tests run beneath them. In doubt it's not the download.
     */
    private fun isOpenedByDownload(): Boolean = runCatching {
        val opener = StackWalker.getInstance(StackWalker.Option.RETAIN_CLASS_REFERENCE).walk { frames ->
            frames.iterator().asSequence()
                .dropWhile { it.declaringClass == NoNetwork::class.java }
                .firstOrNull { it.declaringClass.classLoader != null }
                ?.let { it.className to it.methodName }
        }
        opener == DOWNLOAD to "call"
    }.getOrDefault(false)

    override fun connectFailed(uri: URI?, sa: SocketAddress?, ioe: IOException?) = Unit
    fun install() = setDefault(this)
}

class Asked(val method: String, val path: String, val headers: Map<String, String>, val body: String) {
    val password: String?
        get() = headers["authorization"]?.takeIf { it.startsWith("Basic ") }
            ?.let { String(Base64.getDecoder().decode(it.removePrefix("Basic "))).substringAfter(':') }
}

class Answer(
    val status: Int = 200,
    val body: String = "{}",
    val type: String = "application/json",
    val headers: Map<String, String> = emptyMap(),
    /** Reads the whole request, then hangs up without an answer. */
    val hangUp: Boolean = false,
    val waitMs: Long = 0,
    /** Closes the connection after the answer, without announcing it. */
    val thenClose: Boolean = false,
)

private const val MAINTENANCE = "<!doctype html><html><head><title>Manutenzione</title></head><body><h1>Servizio in manutenzione</h1></body></html>"

/** A web page where the app expects data, as a maintenance page or a gateway's error is. */
fun page(status: Int) = Answer(status, MAINTENANCE, "text/html")

/** A made-up service on this machine that keeps its connections open. */
class FakeService(private val socket: ServerSocket, @Volatile var answer: (Asked) -> Answer) : AutoCloseable {
    constructor(answer: (Asked) -> Answer = { Answer() }) : this(ServerSocket(0, 50, InetAddress.getByName("127.0.0.1")), answer)

    val port: Int = socket.localPort
    val asked: MutableList<Asked> = Collections.synchronizedList(mutableListOf())

    init {
        thread(isDaemon = true) {
            while (!socket.isClosed) {
                val s = try { socket.accept() } catch (_: IOException) { break }
                thread(isDaemon = true) { runCatching { serve(s) }; runCatching { s.close() } }
            }
        }
    }

    private fun line(input: InputStream): String? {
        val b = StringBuilder()
        while (true) {
            val c = input.read()
            if (c == -1) return if (b.isEmpty()) null else b.toString()
            if (c == '\n'.code) return b.toString().trimEnd('\r')
            b.append(c.toChar())
        }
    }

    private fun serve(s: Socket) {
        val input = s.getInputStream().buffered()
        while (true) {
            val first = line(input) ?: return
            val headers = mutableMapOf<String, String>()
            while (true) {
                val h = line(input) ?: return
                if (h.isEmpty()) break
                headers[h.substringBefore(':').trim().lowercase()] = h.substringAfter(':').trim()
            }
            val body = when {
                headers["transfer-encoding"]?.contains("chunked") == true -> {
                    val all = StringBuilder()
                    while (true) {
                        val n = line(input)!!.trim().toInt(16)
                        all.append(String(input.readNBytes(n)))
                        line(input)
                        if (n == 0) break
                    }
                    all.toString()
                }
                else -> String(input.readNBytes(headers["content-length"]?.toInt() ?: 0))
            }
            val (method, path) = first.split(' ')
            val request = Asked(method, path, headers, body)
            asked += request
            val a = answer(request)
            if (a.waitMs > 0) Thread.sleep(a.waitMs)
            if (a.hangUp) return
            val bytes = a.body.toByteArray()
            val head = buildString {
                append("HTTP/1.1 ${a.status} X\r\nContent-Type: ${a.type}\r\nContent-Length: ${bytes.size}\r\n")
                a.headers.forEach { (k, v) -> append("$k: $v\r\n") }
                append("\r\n")
            }
            s.getOutputStream().apply { write(head.toByteArray()); write(bytes); flush() }
            if (a.thenClose) return
        }
    }

    fun count(method: String? = null, path: String) =
        synchronized(asked) { asked.count { (method == null || it.method == method) && path in it.path } }

    fun passwordsSent() = synchronized(asked) { asked.count { it.password != null } }

    override fun close() = socket.close()
}

/** Turns every request of a client to the made-up service. */
fun HttpClientConfig<*>.toFake(service: FakeService) {
    install(
        createClientPlugin("ToFake") {
            onRequest { request, _ ->
                request.headers["x-real-host"] = request.url.host
                request.url.protocol = URLProtocol.HTTP
                request.url.host = "127.0.0.1"
                request.url.port = service.port
            }
        },
    )
}
