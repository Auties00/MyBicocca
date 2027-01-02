package it.attendance100.mybicocca.data.observability

import com.google.common.truth.Truth.assertThat
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.get
import io.ktor.http.HttpStatusCode
import io.ktor.http.Url
import it.attendance100.mybicocca.core.observability.Attr
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.testing.RecordingTelemetrySink
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Test

/**
 * Coverage for [HttpMetrics]: every request becomes a `request` journey carrying only its service
 * and outcome, never its address.
 */
class HttpMetricsPluginTest {

    private val sink = RecordingTelemetrySink()

    @Before
    fun setUp() {
        Telemetry.resetForTest()
        Telemetry.sink = sink
    }

    @After
    fun tearDown() {
        Telemetry.resetForTest()
    }

    private fun client(status: HttpStatusCode, configure: HttpMetricsConfig.() -> Unit) =
        HttpClient(MockEngine { respond("", status) }) {
            expectSuccess = false
            install(HttpMetrics, configure)
        }

    @Test
    fun `a request is a journey with its service and outcome, nothing of its address`() = runTest {
        client(HttpStatusCode.NotFound) { service = Service.ESSE3 }
            .get("https://unimib.esse3.cineca.it/e3rest/api/libretto-service-v2/libretti/123?token=secret")

        val request = sink.journeys("request").single()
        assertThat(request.attributes).containsExactly(Attr.SERVICE, "esse3", Attr.OUTCOME, "not_found")
    }

    @Test
    fun `an e-learning request's service comes from its address`() {
        assertThat(elearningService(Url("https://elearning.unimib.it/webservice/rest/server.php"))).isEqualTo(Service.MOODLE)
        assertThat(elearningService(Url("https://elearning.unimib.it/mod/attendance/view.php"))).isEqualTo(Service.MOODLE_WEB)
        assertThat(elearningService(Url("https://cdnapisec.kaltura.com/p/1/playManifest"))).isEqualTo(Service.KALTURA)
    }

    @Test
    fun `statuses map as the error classifier reads them`() {
        assertThat(outcomeOfStatus(200)).isEqualTo(Outcome.OK)
        assertThat(outcomeOfStatus(302)).isEqualTo(Outcome.OK)
        assertThat(outcomeOfStatus(401)).isEqualTo(Outcome.AUTH)
        assertThat(outcomeOfStatus(403)).isEqualTo(Outcome.FORBIDDEN)
        assertThat(outcomeOfStatus(422)).isEqualTo(Outcome.REJECTED)
        assertThat(outcomeOfStatus(503)).isEqualTo(Outcome.UNAVAILABLE)
    }
}
