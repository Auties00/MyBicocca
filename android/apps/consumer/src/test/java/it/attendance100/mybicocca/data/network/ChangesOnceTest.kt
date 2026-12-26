package it.attendance100.mybicocca.data.network

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import io.ktor.client.HttpClient
import io.ktor.client.HttpClientConfig
import io.ktor.client.engine.HttpClientEngineConfig
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.engine.okhttp.OkHttpConfig
import io.ktor.client.request.get
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpMethod
import io.mockk.mockk
import it.attendance100.mybicocca.data.auth.ElearningApiFactory
import it.attendance100.mybicocca.data.auth.Esse3ApiFactory
import it.attendance100.mybicocca.data.local.credentials.AccountCredentials
import it.attendance100.mybicocca.di.RemoteClientModule
import it.attendance100.mybicocca.testing.Answer
import it.attendance100.mybicocca.testing.FakeService
import it.attendance100.mybicocca.testing.NoNetwork
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.net.ConnectException
import java.net.InetAddress
import java.net.Socket
import java.net.SocketAddress
import javax.net.SocketFactory

/**
 * Coverage for [sendChangesOnce] against a made-up service that takes a request without answering
 * it, over a connection that a GET has left open: the case OkHttp recovers from by sending the
 * request again.
 */
class ChangesOnceTest {

    @Before
    fun setUp() = NoNetwork.install()

    private val lost = mapOf(
        "hang up" to Answer(hangUp = true),
        "408" to Answer(408, ""),
        "503 with Retry-After 0" to Answer(503, "", headers = mapOf("Retry-After" to "0")),
    )

    /** How often the service sees a request whose first answer is [answer]. */
    private fun timesSent(
        answer: Answer,
        method: HttpMethod,
        path: String,
        body: String? = "{}",
        configure: HttpClientConfig<*>.() -> Unit,
    ): Int {
        var first = true
        return FakeService { if (it.path == "/warm-up" || !first) Answer() else answer.also { first = false } }.use { service ->
            HttpClient(OkHttp) { configure() }.use { client ->
                runBlocking {
                    val address = "http://127.0.0.1:${service.port}"
                    client.get("$address/warm-up").bodyAsText()
                    runCatching {
                        client.request("$address$path") {
                            this.method = method
                            body?.let { setBody(it) }
                        }.bodyAsText()
                    }
                }
            }
            service.count(path = path)
        }
    }

    @Test
    fun `an order whose answer is lost goes out once`() {
        lost.forEach { (name, answer) ->
            assertWithMessage(name).that(timesSent(answer, HttpMethod.Post, "/order") { sendChangesOnce() }).isEqualTo(1)
            assertWithMessage("$name, without the rule").that(timesSent(answer, HttpMethod.Post, "/order") {}).isEqualTo(2)
        }
    }

    @Test
    fun `a deletion, which has no body, goes out once`() {
        lost.forEach { (name, answer) ->
            assertWithMessage(name)
                .that(timesSent(answer, HttpMethod.Delete, "/card", body = null) { sendChangesOnce() }).isEqualTo(1)
        }
    }

    @Test
    fun `a read keeps OkHttp's recovery`() {
        val hangUp = Answer(hangUp = true)
        assertThat(timesSent(hangUp, HttpMethod.Get, "/orders", body = null) { sendChangesOnce() }).isEqualTo(2)
    }

    @Test
    fun `a sign-in goes out once, although it is a GET`() {
        lost.forEach { (name, answer) ->
            assertWithMessage(name)
                .that(timesSent(answer, HttpMethod.Get, "/login", body = null) { sendChangesOnce(isSignIn = { it.url.encodedPath == "/login" }) })
                .isEqualTo(1)
        }
    }

    @Test
    fun `a sign-in arrives although the service has closed the waiting connection`() {
        FakeService { Answer(thenClose = true) }.use { service ->
            HttpClient(OkHttp) { sendChangesOnce(isSignIn = { it.url.encodedPath == "/login" }) }.use { client ->
                runBlocking {
                    val address = "http://127.0.0.1:${service.port}"
                    client.get("$address/careers").bodyAsText()
                    repeat(4) {
                        delay(300)
                        client.get("$address/login").bodyAsText()
                        assertThat(service.count(path = "/login")).isEqualTo(it + 1)
                    }
                }
            }
        }
    }

    @Test
    fun `a sign-in that is sent elsewhere doesn't follow`() {
        listOf(301, 302, 303, 307, 308).forEach { status ->
            val elsewhere = Answer(status, "", headers = mapOf("Location" to "/login"))
            FakeService { elsewhere }.use { service ->
                HttpClient(OkHttp) { sendChangesOnce(isSignIn = { it.url.encodedPath == "/login" }) }.use { client ->
                    val error = runBlocking { runCatching { client.get("http://127.0.0.1:${service.port}/login") }.exceptionOrNull() }
                    assertWithMessage("$status").that(error).isInstanceOf(IOException::class.java)
                    assertWithMessage("$status").that(error).isNotInstanceOf(ConnectException::class.java)
                }
                assertWithMessage("$status").that(service.count(path = "/login")).isEqualTo(1)
            }
        }
    }

    @Test
    fun `a sign-in tells whether it left the phone`() {
        fun failure(port: Int, configure: OkHttpClient.Builder.() -> Unit = {}) =
            HttpClient(OkHttp) {
                engine { config(configure) }
                sendChangesOnce(isSignIn = { true })
            }.use { client -> runBlocking { runCatching { client.get("http://127.0.0.1:$port/login") }.exceptionOrNull()!! } }

        FakeService { Answer(hangUp = true) }.use { service ->
            assertThat(failure(service.port)).isNotInstanceOf(ConnectException::class.java)
        }
        assertThat(failure(1) { socketFactory(BrokenSockets) }).isInstanceOf(ConnectException::class.java)
    }

    /** A network that breaks off while the connection is being made, with an error of no special kind. */
    private object BrokenSockets : SocketFactory() {
        override fun createSocket() = object : Socket() {
            override fun connect(endpoint: SocketAddress?, timeout: Int) = throw IOException("Broken off")
        }
        override fun createSocket(host: String?, port: Int) = createSocket()
        override fun createSocket(host: InetAddress?, port: Int) = createSocket()
        override fun createSocket(host: String?, port: Int, local: InetAddress?, localPort: Int) = createSocket()
        override fun createSocket(host: InetAddress?, port: Int, local: InetAddress?, localPort: Int) = createSocket()
    }

    @Test
    fun `Moodle reads with a POST and keeps the recovery, its changes go out once`() {
        val hangUp = Answer(hangUp = true)
        val read = "/webservice/rest/server.php?wsfunction=core_enrol_get_users_courses"
        val change = "/webservice/rest/server.php?wsfunction=mod_forum_add_discussion_post"

        assertThat(timesSent(hangUp, HttpMethod.Post, read) { sendChangesOnce(::isMoodleRead) }).isEqualTo(2)
        assertThat(timesSent(hangUp, HttpMethod.Post, change) { sendChangesOnce(::isMoodleRead) }).isEqualTo(1)
    }

    @Test
    fun `a presence goes out once, on E-Learning and with a lesson code`() {
        val moodle = "/webservice/rest/server.php?wsfunction=tool_mobile_get_content"
        val lessonCode = "/easybadge/api/TimbratureApi.php"
        lost.forEach { (name, answer) ->
            assertWithMessage(name).that(timesSent(answer, HttpMethod.Post, moodle) { sendChangesOnce(::isMoodleRead) }).isEqualTo(1)
            assertWithMessage(name).that(timesSent(answer, HttpMethod.Post, lessonCode) { sendChangesOnce(::isEasyStaffRead) }).isEqualTo(1)
        }
    }

    @Test
    fun `what is only read with a POST keeps the recovery`() {
        val reads = listOf<Pair<String, (Request) -> Boolean>>(
            "/webservice/rest/server.php?wsfunction=core_course_search_courses" to ::isMoodleRead,
            "/PortaleStudenti/grid_call.php" to ::isEasyStaffRead,
            "/api/public/v1/reservations/takeaway/temporaryCost" to ::isCompassRead,
            "/api/public/v1/cfp/total/sumCalculated" to ::isCompassRead,
            "/api/auth/v1/account/canDelete" to ::isCompassRead,
            "/stickers/users/uid-a/info" to ::isCoffeecAppRead,
        )
        reads.forEach { (path, isRead) ->
            assertWithMessage(path).that(timesSent(Answer(hangUp = true), HttpMethod.Post, path) { sendChangesOnce(isRead) }).isEqualTo(2)
        }

        val changes = listOf<Pair<String, (Request) -> Boolean>>(
            "/api/myrcazienda_v3/invio_prenotazione_self_take_away" to ::isCompassRead,
            "/api/auth/v1/account/delete" to ::isCompassRead,
            "/payments/transactions/users/uid-a/open" to ::isCoffeecAppRead,
            "/payments/ccards/users/uid-a/wallets/recharge" to ::isCoffeecAppRead,
        )
        changes.forEach { (path, isRead) ->
            assertWithMessage(path).that(timesSent(Answer(hangUp = true), HttpMethod.Post, path) { sendChangesOnce(isRead) }).isEqualTo(1)
        }
    }

    @Test
    fun `every client that can change something has the rule`() {
        val clients = mapOf(
            "Esse3" to Esse3ApiFactory(mockk(relaxed = true)).create(AccountCredentials("a", "b")),
            "E-Learning" to ElearningApiFactory({}).create().moodle,
            "canteen" to RemoteClientModule.provideCompassApi(),
            "CoffeecApp" to RemoteClientModule.provideCoffeecAppApi(),
            "library" to RemoteClientModule.provideAffluencesApi(),
            "appointments" to RemoteClientModule.provideEasyStaffPlanningApi(),
            "lesson codes" to RemoteClientModule.provideEasyStaffApi(),
        )
        clients.forEach { (name, api) -> assertWithMessage(name).that(api.httpClient().sendsChangesOnce()).isTrue() }
        assertWithMessage("canteen sign-up and password").that(changesOnceEngine().config.sendsChangesOnce()).isTrue()
    }

    private fun Any.httpClient(): HttpClient =
        javaClass.getDeclaredField("client").apply { isAccessible = true }.get(this) as HttpClient

    private fun HttpClient.sendsChangesOnce() = engine.config.sendsChangesOnce()

    private fun HttpClientEngineConfig.sendsChangesOnce(): Boolean {
        @Suppress("UNCHECKED_CAST")
        val configure = OkHttpConfig::class.java.declaredFields.single { it.name == "config" }
            .apply { isAccessible = true }.get(this) as OkHttpClient.Builder.() -> Unit
        return OkHttpClient.Builder().apply(configure).interceptors().any { "ChangesOnce" in it.javaClass.simpleName }
    }
}
