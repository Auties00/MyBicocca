package it.attendance100.mybicocca.data.network

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.data.auth.ElearningApiFactory
import it.attendance100.mybicocca.data.auth.Esse3ApiFactory
import it.attendance100.mybicocca.data.auth.Esse3RateLimits
import it.attendance100.mybicocca.data.elearning.ElearningApi
import it.attendance100.mybicocca.data.elearning.ElearningAttendanceViewResponse
import it.attendance100.mybicocca.data.elearning.ElearningKalturaEntryIdResponse
import it.attendance100.mybicocca.data.local.credentials.AccountCredentials
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesAccountAuth
import it.attendance100.mybicocca.data.remote.affluences.api.AffluencesApi
import it.attendance100.mybicocca.data.remote.esse3.exception.Esse3Exception
import it.attendance100.mybicocca.data.remote.runtime.HtmlParsingException
import it.attendance100.mybicocca.testing.Answer
import it.attendance100.mybicocca.testing.FakeService
import it.attendance100.mybicocca.testing.NoNetwork
import it.attendance100.mybicocca.testing.page
import it.attendance100.mybicocca.testing.toFake
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.SerializationException
import org.junit.Before
import org.junit.Test
import java.io.IOException

/** Answers that aren't the service's own must not be read as "nothing there" or "sign in again". */
class BrokenAnswersTest {

    @Before
    fun setUp() = NoNetwork.install()

    private fun careerSegments(answer: Answer) = FakeService { answer }.use { service ->
        runBlocking {
            Esse3ApiFactory(Esse3RateLimits()) { toFake(service) }.create(AccountCredentials("a", "b")).use { api ->
                runCatching { api.transcript.getCareerSegments() }
            }
        }
    }

    @Test
    fun `Esse3's own 404 means nothing there`() {
        for (answer in listOf(Answer(404, ""), Answer(404, """{"retCode":-1,"retErrMsg":"Non trovato"}"""), Answer(200, "[]"))) {
            assertThat(careerSegments(answer).getOrNull()).isEmpty()
        }
    }

    @Test
    fun `a web page with a 404 is an outage`() {
        for (answer in listOf(page(404), Answer(404, "\n <!DOCTYPE HTML><p>Not Found</p>", "text/plain"), Answer(404, " <html></html>", "application/json"), Answer(404, "", "application/xhtml+xml"))) {
            val error = careerSegments(answer).exceptionOrNull()
            assertThat((error as Esse3Exception).statusCode).isEqualTo(503)
            assertThat(error.leavesSavedData()).isTrue()
        }
    }

    private fun <T> elearning(answer: Answer, read: suspend (ElearningApi) -> T): Result<T> =
        FakeService { answer }.use { service ->
            runBlocking {
                val api = ElearningApiFactory({ toFake(service) }).create("cookie")
                try { runCatching { read(api) } } finally { api.close() }
            }
        }

    private fun moodlePage(userId: Int, id: String) = Answer(
        200,
        """<html><head><script>M.cfg = {"userId":$userId};</script></head><body id="$id"></body></html>""",
        "text/html",
    )

    @Test
    fun `only a page of Moodle's own can ask for a new session`() {
        val login = moodlePage(0, "page-login-index")
        assertThat(elearning(login) { it.kaltura.resolveKalturaEntryIdForModule(7) }.getOrNull())
            .isEqualTo(ElearningKalturaEntryIdResponse.RequiresReauth)
        assertThat(elearning(login) { it.attendance.getAttendanceSummary("token", 7) }.getOrNull())
            .isEqualTo(ElearningAttendanceViewResponse.RequiresReauth)

        for (outage in listOf(page(200), moodlePage(0, "page-maintenance-message"), Answer(200, "", "text/html"))) {
            assertThat(elearning(outage) { it.kaltura.resolveKalturaEntryIdForModule(7) }.exceptionOrNull())
                .isInstanceOf(IOException::class.java)
            assertThat(elearning(outage) { it.attendance.getAttendanceSummary("token", 7) }.exceptionOrNull())
                .isInstanceOf(IOException::class.java)
        }
    }

    @Test
    fun `library bookings without their list are broken, not empty`() {
        fun bookings(body: String) = FakeService { Answer(200, body) }.use { service ->
            runBlocking {
                AffluencesApi { toFake(service); requireLibraryBookings() }.use { api ->
                    runCatching { api.account.getMyReservations(AffluencesAccountAuth("key", "token")).results }
                }
            }
        }

        assertThat(bookings("""{"results":[]}""").getOrNull()).isEmpty()
        assertThat(bookings("{}").exceptionOrNull()).isInstanceOf(IOException::class.java)
    }

    @Test
    fun `what was saved outlasts an outage and a refused sign-in, but not a real refusal`() {
        fun esse3(status: Int) = Esse3Exception(status, null, "no")
        val keep = listOf(
            esse3(500), esse3(503), esse3(429), esse3(408), esse3(401), IOException(), SerializationException(),
            HtmlParsingException("changed"),
        )
        keep.forEach { assertWithMessage("$it").that(it.leavesSavedData()).isTrue() }
        listOf(esse3(403), esse3(404), esse3(422), CancellationException("left", IOException())).forEach {
            assertWithMessage("$it").that(it.leavesSavedData()).isFalse()
        }
    }
}
