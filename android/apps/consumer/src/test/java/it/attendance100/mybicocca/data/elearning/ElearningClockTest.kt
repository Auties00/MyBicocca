package it.attendance100.mybicocca.data.elearning

import com.google.common.truth.Truth.assertThat
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.request.get
import it.attendance100.mybicocca.testing.Answer
import it.attendance100.mybicocca.testing.FakeService
import it.attendance100.mybicocca.testing.NoNetwork
import it.attendance100.mybicocca.testing.toFake
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Test
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

class ElearningClockTest {

    @Before
    fun setUp() = NoNetwork.install()

    /** How many seconds the clock is ahead after an answer with a date this much ahead. */
    private fun after(aheadS: Long, waitMs: Long = 0): Long {
        val date = DateTimeFormatter.RFC_1123_DATE_TIME.format(Instant.now().plusSeconds(aheadS).atOffset(ZoneOffset.UTC))
        return FakeService { Answer(headers = mapOf("Date" to date), waitMs = waitMs) }.use { service ->
            val clock = ElearningClock()
            HttpClient(OkHttp) {
                install(clock.reader)
                toFake(service)
            }.use { client -> runBlocking { client.get("https://elearning.unimib.it/") } }
            Duration.between(Instant.now(), clock.now()).toMillis().let { Math.round(it / 1000.0) }
        }
    }

    @Test
    fun `it goes by the date of an answer`() {
        assertThat(after(300)).isAnyOf(298L, 299L, 300L, 301L)
        assertThat(after(-300)).isAnyOf(-302L, -301L, -300L, -299L)
    }

    @Test
    fun `a few seconds are no difference`() = assertThat(after(3)).isEqualTo(0)

    @Test
    fun `an answer that took long, as on a phone asleep, tells nothing`() = assertThat(after(-300, waitMs = 5_200)).isEqualTo(0)
}
