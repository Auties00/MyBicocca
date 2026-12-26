package it.attendance100.mybicocca.data.elearning

import com.google.common.truth.Truth.assertThat
import io.ktor.client.network.sockets.ConnectTimeoutException
import io.ktor.client.plugins.HttpRequestTimeoutException
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.UnknownHostException

@OptIn(ExperimentalCoroutinesApi::class)
class MoodleRetryTest {

    private val refused = MoodleException(200, MoodleException.ACCESS_EXCEPTION, "Access control exception")

    @Test
    fun `a dropped connection or a server error is retried after 1 and 2 seconds`() {
        assertGivesUp(IOException("unexpected end of stream"), calls = 3, waitedMs = 3_000)
        assertGivesUp(MoodleException(503, null, "Unavailable"), calls = 3, waitedMs = 3_000)
    }

    @Test
    fun `a refused call is retried once after 2 seconds`() =
        assertGivesUp(refused, calls = 2, waitedMs = 2_000)

    @Test
    fun `failures that would only repeat are not retried`() {
        listOf(
            MoodleException(200, MoodleException.INVALID_TOKEN, "Invalid token"),
            MoodleException(401, MoodleException.ACCESS_EXCEPTION, "Unauthorized"),
            MoodleException(200, "invalidparameter", "Invalid parameter"),
            UnknownHostException("elearning.unimib.it"),
            ConnectTimeoutException("connect timeout"),
            SocketTimeoutException("timeout"),
            HttpRequestTimeoutException("https://example.org", 30_000),
            CancellationException("cancelled"),
            IllegalStateException("bug"),
        ).forEach { assertGivesUp(it, calls = 1, waitedMs = 0) }
    }

    @Test
    fun `a retry that works returns its result`() = runTest {
        var calls = 0
        val result = retryingMoodleRead("test") { if (++calls == 1) throw refused else "courses" }
        assertThat(result).isEqualTo("courses")
        assertThat(calls).isEqualTo(2)
    }

    private fun assertGivesUp(error: Exception, calls: Int, waitedMs: Long) = runTest {
        var made = 0
        var thrown: Throwable? = null
        try {
            retryingMoodleRead<Unit>("test") { made++; throw error }
        } catch (e: Exception) {
            thrown = e
        }
        assertThat(thrown).isSameInstanceAs(error)
        assertThat(made).isEqualTo(calls)
        assertThat(currentTime).isEqualTo(waitedMs)
    }
}
