package it.attendance100.mybicocca.testing

import com.google.common.hash.Hashing
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.request.get
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import okhttp3.Dns
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.internal.dependency.DependencyJar
import org.robolectric.internal.dependency.MavenArtifactFetcher
import org.robolectric.internal.dependency.MavenJarArtifact
import java.io.File
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.URI
import java.net.UnknownHostException
import java.security.KeyStore
import java.security.Security
import java.util.concurrent.Executors
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import kotlin.concurrent.thread

/**
 * That [NoNetwork] stops whatever the app asks for, wherever it does. Should it ever let something
 * through, these tests still reach nobody: the names they connect to don't exist or aren't looked up.
 */
abstract class NoNetworkChecks {

    @get:Rule
    val folder = TemporaryFolder()

    @Before
    fun setUp() = NoNetwork.install()

    private fun assertStopped(url: String) {
        val way = ProxySelector.getDefault().select(URI(url)).single()
        assertWithMessage(url).that(way.type()).isEqualTo(Proxy.Type.HTTP)
        assertWithMessage(url).that(way.address()).isEqualTo(InetSocketAddress("127.0.0.1", 1))
    }

    /** The app's client, unable to look up any name itself. */
    private fun appClient() = HttpClient(OkHttp) {
        engine {
            config {
                dns(object : Dns {
                    override fun lookup(hostname: String) = throw UnknownHostException(hostname)
                })
            }
        }
    }

    private fun appAsks(url: String) = runCatching { appClient().use { client -> runBlocking { client.get(url) } } }.exceptionOrNull()

    /** The JDK's client, which Robolectric's download uses too. */
    private fun jdkAsks(url: String) = runCatching { (URI(url).toURL().openConnection() as HttpURLConnection).inputStream.close() }.exceptionOrNull()

    @Test
    fun `no address the app uses can be reached`() = runBlocking {
        SERVICES.forEach(::assertStopped)
        SERVICES.map { url -> async(Dispatchers.IO) { url to appAsks(url) } }.awaitAll().forEach { (url, error) ->
            assertWithMessage(url).that(error).isInstanceOf(ConnectException::class.java)
        }
    }

    @Test
    fun `the app is stopped on every thread, also on its way to Robolectric's repository`() {
        val ways = mapOf<String, (() -> Throwable?) -> Throwable?>(
            "directly" to { it() },
            "in a coroutine" to { request -> runBlocking { withContext(Dispatchers.IO) { request() } } },
            "on a thread of its own" to { request ->
                var error: Throwable? = null
                thread { error = request() }.join()
                error
            },
        )
        for ((way, ask) in ways) {
            ask { runCatching { assertStopped("$REPOSITORY/org/robolectric/x.jar") }.exceptionOrNull() }?.let { throw it }
            assertWithMessage("the app's client, $way").that(ask { appAsks(REPOSITORY) }).isInstanceOf(ConnectException::class.java)
            // Around the closed port, this name would be unknown.
            assertWithMessage("the JDK's client, $way").that(ask { jdkAsks("https://service.invalid") }).isInstanceOf(ConnectException::class.java)
        }
    }

    /** A certificate for this machine that nobody else trusts, made for one test. */
    private fun ownCertificate(): SSLContext {
        val file = File(folder.root, "own.p12")
        val made = ProcessBuilder(
            File(System.getProperty("java.home"), "bin/keytool").path, "-genkeypair", "-alias", "own", "-keyalg", "EC",
            "-dname", "CN=localhost", "-ext", "san=dns:localhost,ip:127.0.0.1", "-validity", "2",
            "-storetype", "PKCS12", "-keystore", file.path, "-storepass", "made-up",
        ).redirectErrorStream(true).start()
        val output = made.inputStream.bufferedReader().readText()
        assertWithMessage(output).that(made.waitFor()).isEqualTo(0)
        val own = KeyStore.getInstance("PKCS12").apply { file.inputStream().use { load(it, "made-up".toCharArray()) } }
        val trusted = KeyStore.getInstance("PKCS12").apply { load(null, null); setCertificateEntry("own", own.getCertificate("own")) }
        return SSLContext.getInstance("TLS").apply {
            init(
                KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(own, "made-up".toCharArray()) }.keyManagers,
                TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm()).apply { init(trusted) }.trustManagers,
                null,
            )
        }
    }

    /** Robolectric puts its Conscrypt first for the whole process, where no server can work with it. */
    private fun withoutConscrypt(block: () -> Unit) {
        val at = Security.getProviders().indexOfFirst { it.name == "Conscrypt" }
        val conscrypt = Security.getProviders().getOrNull(at)
        conscrypt?.let { Security.removeProvider(it.name) }
        try {
            block()
        } finally {
            conscrypt?.let { Security.insertProviderAt(it, at + 1) }
        }
    }

    @Test
    fun `Robolectric's download follows a redirect to another host, where the app can't go`() = withoutConscrypt {
        val tls = ownCertificate()
        val before = HttpsURLConnection.getDefaultSSLSocketFactory()
        val threads = Executors.newFixedThreadPool(4)
        fun service(answer: (Asked) -> Answer) =
            FakeService(tls.serverSocketFactory.createServerSocket(0, 50, InetAddress.getByName("127.0.0.1")), answer)
        try {
            HttpsURLConnection.setDefaultSSLSocketFactory(tls.socketFactory)
            service { asked ->
                val file = "content of " + asked.path.removeSuffix(".sha512")
                Answer(body = if (asked.path.endsWith(".sha512")) Hashing.sha512().hashBytes(file.toByteArray()).toString() else file)
            }.use { other ->
                // [NoNetwork] knows only 127.0.0.1 as this machine: to it, localhost is another host.
                service { Answer(302, headers = mapOf("Location" to "https://localhost:${other.port}${it.path}")) }.use { repository ->
                    val address = "https://127.0.0.1:${repository.port}"
                    assertStopped("https://localhost:${other.port}/app")
                    assertThat(runCatching { URI("$address/app").toURL().openStream().close() }.exceptionOrNull())
                        .isInstanceOf(ConnectException::class.java)
                    assertThat(other.asked).isEmpty()

                    MavenArtifactFetcher(address, null, null, null, 0, folder.root, threads)
                        .fetchArtifact(MavenJarArtifact(DependencyJar("made.up", "android", "1")))
                    assertThat(File(folder.root, "made/up/android/1/android-1.jar").readText()).isEqualTo("content of /made/up/android/1/android-1.jar")
                    assertThat(other.asked).hasSize(4)
                }
            }
        } finally {
            HttpsURLConnection.setDefaultSSLSocketFactory(before)
            threads.shutdownNow()
        }
    }

    private companion object {
        const val REPOSITORY = "https://repo1.maven.org/maven2"

        val SERVICES = listOf(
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
    }
}

/**
 * The same in a test that Robolectric runs, beneath its own frames. [NoNetwork] is then loaded by
 * another class loader than the download, as in every Robolectric test.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class NoNetworkInRobolectricTest : NoNetworkChecks()

class NoNetworkTest : NoNetworkChecks()
