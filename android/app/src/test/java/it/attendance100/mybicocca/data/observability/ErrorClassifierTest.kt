package it.attendance100.mybicocca.data.observability

import com.google.common.truth.Truth.assertThat
import io.ktor.client.call.NoTransformationFoundException
import io.ktor.client.network.sockets.ConnectTimeoutException
import io.ktor.client.plugins.ClientRequestException
import io.ktor.client.plugins.HttpRequestTimeoutException
import io.ktor.client.statement.HttpResponse
import io.ktor.http.HttpStatusCode
import io.ktor.serialization.JsonConvertException
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.observability.ErrorInfo
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.data.auth.ElearningLoginException
import it.attendance100.mybicocca.data.auth.ElearningSessionRenewalException
import it.attendance100.mybicocca.data.auth.Esse3WebLoginException
import it.attendance100.mybicocca.data.remote.affluences.exception.AffluencesException
import it.attendance100.mybicocca.data.remote.compass.exception.CompassException
import it.attendance100.mybicocca.data.remote.compass.signup.CompassSignUpUnavailable
import it.attendance100.mybicocca.data.remote.easystaff.exception.EasyStaffException
import it.attendance100.mybicocca.data.remote.easystaff.exception.EasyStaffPlanningException
import it.attendance100.mybicocca.data.remote.elearning.exception.KalturaException
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleWebException
import it.attendance100.mybicocca.data.remote.esse3.exception.Esse3Exception
import it.attendance100.mybicocca.data.remote.runtime.ApiException
import it.attendance100.mybicocca.data.remote.runtime.HtmlParsingException
import it.attendance100.mybicocca.domain.model.mensa.MensaSignUpUnavailableException
import it.attendance100.mybicocca.domain.repository.LibraryNotLoggedInException
import it.attendance100.mybicocca.domain.repository.MensaInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.MensaNotLoggedInException
import it.attendance100.mybicocca.domain.repository.MensaServerMessageException
import it.attendance100.mybicocca.domain.repository.VideoUnavailableException
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.SerializationException
import org.junit.Test
import java.io.IOException
import java.io.InterruptedIOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.time.Duration
import javax.net.ssl.SSLHandshakeException
import kotlin.coroutines.cancellation.CancellationException

/**
 * Coverage for [ErrorClassifier]: every exception the app's clients throw maps to the kind and
 * service the web's `toDataError` gives the same failure, causes are followed, transport failures
 * win over the wrappers around them, and nothing unknown is guessed at.
 */
class ErrorClassifierTest {

    private fun classify(cause: Throwable, offline: Boolean = false) =
        ErrorClassifier.classify(cause, offline)

    private fun info(outcome: Outcome, service: Service = Service.NONE) = ErrorInfo(outcome, service)

    // Transport

    @Test
    fun `a cancellation is cancelled`() {
        assertThat(classify(CancellationException())).isEqualTo(info(Outcome.CANCELLED))
    }

    @Test
    fun `a coroutine timeout is a timeout, not a cancellation`() {
        val timeout = runBlocking {
            runCatching { withTimeout(1) { delay(10_000) } }.exceptionOrNull()!!
        }

        assertThat(classify(timeout)).isEqualTo(info(Outcome.TIMEOUT))
    }

    @Test
    fun `timeouts are timeouts`() {
        assertThat(classify(SocketTimeoutException())).isEqualTo(info(Outcome.TIMEOUT))
        assertThat(classify(InterruptedIOException("timeout"))).isEqualTo(info(Outcome.TIMEOUT))
        assertThat(classify(HttpRequestTimeoutException("https://example.org", 30_000)))
            .isEqualTo(info(Outcome.TIMEOUT))
        assertThat(classify(ConnectTimeoutException("connect timeout")))
            .isEqualTo(info(Outcome.TIMEOUT))
    }

    @Test
    fun `failed connections are network errors unless the device is known offline`() {
        assertThat(classify(UnknownHostException())).isEqualTo(info(Outcome.NETWORK))
        assertThat(classify(ConnectException())).isEqualTo(info(Outcome.NETWORK))
        assertThat(classify(UnknownHostException(), offline = true)).isEqualTo(info(Outcome.OFFLINE))
        assertThat(classify(ConnectException(), offline = true)).isEqualTo(info(Outcome.OFFLINE))
    }

    @Test
    fun `other IO failures are network errors`() {
        assertThat(classify(IOException())).isEqualTo(info(Outcome.NETWORK))
        assertThat(classify(SSLHandshakeException("bad cert"))).isEqualTo(info(Outcome.NETWORK))
        assertThat(classify(IOException(), offline = true)).isEqualTo(info(Outcome.OFFLINE))
    }

    @Test
    fun `a timeout stays a timeout while offline`() {
        assertThat(classify(SocketTimeoutException(), offline = true)).isEqualTo(info(Outcome.TIMEOUT))
    }

    // HTTP statuses

    @Test
    fun `api statuses map like the web's fromStatus`() {
        assertThat(classify(Esse3Exception(401, null, "x"))).isEqualTo(info(Outcome.AUTH, Service.ESSE3))
        assertThat(classify(Esse3Exception(403, null, "x"))).isEqualTo(info(Outcome.FORBIDDEN, Service.ESSE3))
        assertThat(classify(Esse3Exception(404, null, "x"))).isEqualTo(info(Outcome.NOT_FOUND, Service.ESSE3))
        assertThat(classify(Esse3Exception(500, null, "x"))).isEqualTo(info(Outcome.UNAVAILABLE, Service.ESSE3))
        assertThat(classify(Esse3Exception(503, null, "x"))).isEqualTo(info(Outcome.UNAVAILABLE, Service.ESSE3))
        assertThat(classify(Esse3Exception(422, "E1", "x"))).isEqualTo(info(Outcome.REJECTED, Service.ESSE3))
        assertThat(classify(Esse3Exception(400, null, "x"))).isEqualTo(info(Outcome.REJECTED, Service.ESSE3))
    }

    @Test
    fun `each api exception names its service`() {
        assertThat(classify(MoodleWebException(500, null, "x")).service).isEqualTo(Service.MOODLE_WEB)
        assertThat(classify(KalturaException(500, null, "x")).service).isEqualTo(Service.KALTURA)
        assertThat(classify(AffluencesException(500, null, "x")).service).isEqualTo(Service.AFFLUENCES)
        assertThat(classify(CompassException(500, null, "x")).service).isEqualTo(Service.COMPASS)
        assertThat(classify(EasyStaffException(500, null, "x")).service).isEqualTo(Service.EASYSTAFF)
        assertThat(classify(EasyStaffPlanningException(500, null, "x")).service).isEqualTo(Service.PLANNING)
        assertThat(classify(MoodleException(500, null, "x")).service).isEqualTo(Service.MOODLE)
        assertThat(classify(ApiException("Other", 404, null, "x")))
            .isEqualTo(info(Outcome.NOT_FOUND, Service.NONE))
    }

    @Test
    fun `a ktor response exception maps by its status`() {
        val response = mockk<HttpResponse>(relaxed = true) {
            every { status } returns HttpStatusCode.Forbidden
        }

        assertThat(classify(ClientRequestException(response, "body")))
            .isEqualTo(info(Outcome.FORBIDDEN))
    }

    // Moodle

    @Test
    fun `moodle error codes map like the web's fromMoodle`() {
        fun moodle(code: String?, status: Int = 200) = classify(MoodleException(status, code, "x"))

        assertThat(moodle(MoodleException.INVALID_TOKEN)).isEqualTo(info(Outcome.AUTH, Service.MOODLE))
        assertThat(moodle("requireloginerror")).isEqualTo(info(Outcome.AUTH, Service.MOODLE))
        assertThat(moodle(MoodleException.ACCESS_EXCEPTION)).isEqualTo(info(Outcome.FORBIDDEN, Service.MOODLE))
        assertThat(moodle("nopermissions")).isEqualTo(info(Outcome.FORBIDDEN, Service.MOODLE))
        assertThat(moodle("requireloginerror_guest")).isEqualTo(info(Outcome.FORBIDDEN, Service.MOODLE))
        assertThat(moodle("dmlreadexception")).isEqualTo(info(Outcome.UNAVAILABLE, Service.MOODLE))
        assertThat(moodle("dml_write_exception")).isEqualTo(info(Outcome.UNAVAILABLE, Service.MOODLE))
        assertThat(moodle("dbconnectionfailed")).isEqualTo(info(Outcome.UNAVAILABLE, Service.MOODLE))
        assertThat(moodle("invalidparameter")).isEqualTo(info(Outcome.REJECTED, Service.MOODLE))
        assertThat(moodle(null, status = 503)).isEqualTo(info(Outcome.UNAVAILABLE, Service.MOODLE))
        assertThat(moodle(null, status = 404)).isEqualTo(info(Outcome.NOT_FOUND, Service.MOODLE))
    }

    @Test
    fun `moodle codes that only look like server failures are refusals`() {
        assertThat(classify(MoodleException(200, "dml exception", "x")))
            .isEqualTo(info(Outcome.REJECTED, Service.MOODLE))
        assertThat(classify(MoodleException(200, "notdmlexception", "x")))
            .isEqualTo(info(Outcome.REJECTED, Service.MOODLE))
    }

    // Planning and Affluences

    @Test
    fun `a planning reservation that does not exist is not found`() {
        assertThat(classify(EasyStaffPlanningException(400, EasyStaffPlanningException.NOT_FOUND, "x")))
            .isEqualTo(info(Outcome.NOT_FOUND, Service.PLANNING))
        assertThat(
            classify(EasyStaffPlanningException(200, EasyStaffPlanningException.RESERVATION_NOT_FOUND, "x")),
        ).isEqualTo(info(Outcome.NOT_FOUND, Service.PLANNING))
        assertThat(classify(EasyStaffPlanningException(401, EasyStaffPlanningException.INVALID_TOKEN, "x")))
            .isEqualTo(info(Outcome.AUTH, Service.PLANNING))
    }

    @Test
    fun `affluences codes map like the web's fromAffluences`() {
        assertThat(classify(AffluencesException(400, AffluencesException.MISSING_AUTH_TOKEN, "x")))
            .isEqualTo(info(Outcome.AUTH, Service.AFFLUENCES))
        assertThat(classify(AffluencesException(401, null, "x")))
            .isEqualTo(info(Outcome.AUTH, Service.AFFLUENCES))
        assertThat(classify(AffluencesException(400, AffluencesException.NOT_VALIDATED_YET, "x")))
            .isEqualTo(info(Outcome.NOT_FOUND, Service.AFFLUENCES))
        assertThat(classify(AffluencesException(400, AffluencesException.INVALID_VALIDATION_CODE, "x")))
            .isEqualTo(info(Outcome.REJECTED, Service.AFFLUENCES))
    }

    // Decoding

    @Test
    fun `responses that can't be read are decode errors`() {
        assertThat(classify(HtmlParsingException("no table"))).isEqualTo(info(Outcome.DECODE))
        assertThat(classify(SerializationException("bad json"))).isEqualTo(info(Outcome.DECODE))
        assertThat(classify(JsonConvertException("bad json"))).isEqualTo(info(Outcome.DECODE))
        val response = mockk<HttpResponse>(relaxed = true)
        assertThat(classify(NoTransformationFoundException(response, String::class, Int::class)))
            .isEqualTo(info(Outcome.DECODE))
    }

    // Sign-in and sessions

    @Test
    fun `a login with wrong credentials is auth, a broken one unavailable`() {
        assertThat(classify(ElearningLoginException("x", badCredentials = true)))
            .isEqualTo(info(Outcome.AUTH, Service.MOODLE))
        assertThat(classify(ElearningLoginException("x")))
            .isEqualTo(info(Outcome.UNAVAILABLE, Service.MOODLE))
        assertThat(classify(Esse3WebLoginException("x", badCredentials = true)))
            .isEqualTo(info(Outcome.AUTH, Service.ESSE3_WEB))
        assertThat(classify(Esse3WebLoginException("x")))
            .isEqualTo(info(Outcome.UNAVAILABLE, Service.ESSE3_WEB))
    }

    @Test
    fun `session renewal failures map like the web's MoodleSessionRenewalError`() {
        assertThat(classify(ElearningSessionRenewalException.MissingPrivateToken("x")))
            .isEqualTo(info(Outcome.AUTH, Service.MOODLE))
        assertThat(classify(ElearningSessionRenewalException.InvalidToken("x")))
            .isEqualTo(info(Outcome.AUTH, Service.MOODLE))
        assertThat(classify(ElearningSessionRenewalException.RateLimited("x", Duration.ofMinutes(6))))
            .isEqualTo(info(Outcome.UNAVAILABLE, Service.MOODLE_WEB))
        assertThat(classify(ElearningSessionRenewalException.Failed("x")))
            .isEqualTo(info(Outcome.AUTH, Service.MOODLE_WEB))
    }

    @Test
    fun `a renewal that failed for want of a connection is a network error of its service`() {
        val failed = ElearningSessionRenewalException.Failed("x", UnknownHostException())

        assertThat(classify(failed)).isEqualTo(info(Outcome.NETWORK, Service.MOODLE_WEB))
        assertThat(classify(failed, offline = true)).isEqualTo(info(Outcome.OFFLINE, Service.MOODLE_WEB))
    }

    @Test
    fun `signed-out errors are auth of their service`() {
        assertThat(classify(LibraryNotLoggedInException())).isEqualTo(info(Outcome.AUTH, Service.AFFLUENCES))
        assertThat(classify(MensaNotLoggedInException())).isEqualTo(info(Outcome.AUTH, Service.MENSA))
        assertThat(classify(MensaInvalidCredentialsException())).isEqualTo(info(Outcome.AUTH, Service.MENSA))
    }

    // Mensa and media

    @Test
    fun `mensa errors belong to the mensa`() {
        assertThat(classify(MensaServerMessageException("Saldo insufficiente")))
            .isEqualTo(info(Outcome.REJECTED, Service.MENSA))
        assertThat(classify(MensaSignUpUnavailableException("x")))
            .isEqualTo(info(Outcome.DECODE, Service.MENSA))
        assertThat(classify(CompassSignUpUnavailable("x")))
            .isEqualTo(info(Outcome.DECODE, Service.MENSA))
    }

    @Test
    fun `a video that is gone is not found`() {
        assertThat(classify(VideoUnavailableException(7))).isEqualTo(info(Outcome.NOT_FOUND, Service.KALTURA))
    }

    // Cause chains

    @Test
    fun `an unknown wrapper is looked through`() {
        val wrapped = IllegalStateException("wrapper", RuntimeException(Esse3Exception(404, null, "x")))

        assertThat(classify(wrapped)).isEqualTo(info(Outcome.NOT_FOUND, Service.ESSE3))
    }

    @Test
    fun `the outermost known exception decides over deeper ones`() {
        val wrapped = MensaServerMessageException("x", HtmlParsingException("y"))

        assertThat(classify(wrapped)).isEqualTo(info(Outcome.REJECTED, Service.MENSA))
    }

    @Test
    fun `a deep IO failure decides the kind`() {
        val wrapped = IllegalStateException("wrapper", IOException("reset"))

        assertThat(classify(wrapped)).isEqualTo(info(Outcome.NETWORK))
    }

    @Test
    fun `a cyclic cause chain ends`() {
        val a = IllegalStateException("a")
        val b = IllegalArgumentException("b", a)
        a.initCause(b)

        assertThat(classify(a)).isEqualTo(info(Outcome.UNKNOWN))
    }

    @Test
    fun `anything else is unknown`() {
        assertThat(classify(IllegalStateException("x"))).isEqualTo(info(Outcome.UNKNOWN))
        assertThat(classify(NullPointerException())).isEqualTo(info(Outcome.UNKNOWN))
        assertThat(classify(OutOfMemoryError())).isEqualTo(info(Outcome.UNKNOWN))
    }
}
