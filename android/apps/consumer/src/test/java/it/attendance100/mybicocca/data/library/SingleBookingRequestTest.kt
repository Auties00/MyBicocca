package it.attendance100.mybicocca.data.library

import com.google.common.truth.Truth.assertThat
import io.ktor.client.HttpClient
import io.ktor.client.HttpClientConfig
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Test
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

/**
 * Coverage for [sendBookingsOnce] against a server on this machine that takes every POST and hangs
 * up without an answer, over a connection a GET has left open: the case OkHttp recovers from by
 * sending the request again.
 */
class SingleBookingRequestTest {

    private val server = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    private val posts = CopyOnWriteArrayList<String>()
    private val address = "http://127.0.0.1:${server.localPort}"

    init {
        thread(isDaemon = true) {
            while (!server.isClosed) {
                val socket = runCatching { server.accept() }.getOrNull() ?: break
                thread(isDaemon = true) { socket.use { runCatching { serve(it) } } }
            }
        }
    }

    @After
    fun tearDown() {
        server.close()
    }

    private fun serve(socket: Socket) {
        val input = socket.getInputStream()
        while (true) {
            val request = input.readLine() ?: return
            val headers = generateSequence { input.readLine()?.takeIf { it.isNotEmpty() } }.toList()
            val length = headers.firstOrNull { it.startsWith("content-length:", ignoreCase = true) }
                ?.substringAfter(':')?.trim()?.toInt() ?: 0
            repeat(length) { input.read() }
            if (request.startsWith("POST")) {
                posts += request.split(' ')[1]
                return
            }
            socket.getOutputStream().run {
                write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok".toByteArray())
                flush()
            }
        }
    }

    private fun InputStream.readLine(): String? {
        val line = StringBuilder()
        while (true) {
            when (val byte = read()) {
                -1 -> return null
                '\n'.code -> return line.toString().trimEnd('\r')
                else -> line.append(byte.toChar())
            }
        }
    }

    private fun postAfterGet(path: String, configure: HttpClientConfig<*>.() -> Unit): Result<String> =
        HttpClient(OkHttp) { configure() }.use { client ->
            runBlocking {
                client.get("$address/warm-up").bodyAsText()
                runCatching { client.post("$address$path") { setBody("{}") }.bodyAsText() }
            }
        }

    @Test
    fun `a booking whose answer is lost is not sent again`() {
        val answer = postAfterGet("/api/reserve/10") { sendBookingsOnce() }

        assertThat(answer.isFailure).isTrue()
        assertThat(posts).containsExactly("/api/reserve/10")
    }

    @Test
    fun `without it OkHttp sends the booking a second time`() {
        postAfterGet("/api/reserve/10") {}

        assertThat(posts.size).isGreaterThan(1)
    }

    @Test
    fun `other requests keep OkHttp's recovery`() {
        postAfterGet("/api/cancelReservation/token") { sendBookingsOnce() }

        assertThat(posts.size).isGreaterThan(1)
    }
}
