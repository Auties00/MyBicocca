package it.attendance100.mybicocca.testing

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.request.get
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import okhttp3.Dns
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.URI
import java.net.UnknownHostException

/** That [NoNetwork] stops every service of the app, but not Robolectric fetching the Android it runs. */
class NoNetworkTest {

    @Before
    fun setUp() = NoNetwork.install()

    /** Every address outside this machine that the app itself calls or loads something from. */
    private val services = listOf(
        "https://s3w.si.unimib.it/e3rest/api",
        "https://elearning.unimib.it",
        "https://unibicocca.compasscloud.it",
        "https://oauth.bitx.com/v1",
        "https://api.bitx.com/v1",
        "https://oauth.venpay.eu",
        "https://tags.n-and.tech/v1/tags",
        "https://storage.googleapis.com/vpay-ui.appspot.com",
        "https://api.affluences.com/app/v4",
        "https://reservation.affluences.com/api",
        "https://static.affluences.media",
        "https://gestioneorari.didattica.unimib.it",
        "https://cdnapisec.kaltura.com",
        "https://opinionistudenti.unimib.it",
        "https://www.biblio.unimib.it",
        "https://www.unimib.it",
        "https://web.mybicocca.it",
        "https://api.github.com",
        "https://github.com",
        "https://www.google.com",
    )

    private fun wayTo(url: String) = ProxySelector.getDefault().select(URI(url)).single()

    private fun assertStopped(url: String) {
        val way = wayTo(url)
        assertWithMessage(url).that(way.type()).isEqualTo(Proxy.Type.HTTP)
        assertWithMessage(url).that(way.address()).isEqualTo(InetSocketAddress("127.0.0.1", 1))
    }

    @Test
    fun `Robolectric can fetch its Android, from its own repository only`() {
        assertThat(wayTo("https://repo1.maven.org/maven2/org/robolectric/android-all-instrumented/x.jar")).isEqualTo(Proxy.NO_PROXY)
        listOf(
            "http://repo1.maven.org/maven2",
            "https://repo1.maven.org.example.com",
            "https://repo2.maven.org/maven2",
            "https://maven.org",
        ).forEach(::assertStopped)
    }

    @Test
    fun `no service of the app can be reached, whichever client asks`() = runBlocking {
        // First, so that nothing below can leave this machine if the rule is ever broken.
        services.forEach(::assertStopped)
        // A name that exists nowhere: if the connection went around the closed port, it would be unknown.
        assertThat(errorOfUrlConnection("https://service.invalid")).isInstanceOf(ConnectException::class.java)

        val offline = object : Dns {
            override fun lookup(hostname: String) = throw UnknownHostException(hostname)
        }
        HttpClient(OkHttp) { engine { config { dns(offline) } } }.use { client ->
            services.flatMap { url ->
                listOf(
                    async(Dispatchers.IO) { "$url, the app's client" to runCatching { client.get(url) }.exceptionOrNull() },
                    async(Dispatchers.IO) { "$url, Robolectric's client" to errorOfUrlConnection(url) },
                )
            }.awaitAll()
        }.forEach { (request, error) ->
            assertWithMessage(request).that(error).isInstanceOf(ConnectException::class.java)
        }
    }

    private fun errorOfUrlConnection(url: String): IOException? {
        val connection = URI(url).toURL().openConnection() as HttpURLConnection
        return try {
            connection.connect()
            null
        } catch (e: IOException) {
            e
        } finally {
            connection.disconnect()
        }
    }
}
