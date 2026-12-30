package it.attendance100.mybicocca.data.auth

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.testing.Answer
import it.attendance100.mybicocca.testing.FakeService
import it.attendance100.mybicocca.testing.NoNetwork
import it.attendance100.mybicocca.testing.page
import it.attendance100.mybicocca.testing.toFake
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Test

class ServiceHealthTest {

    private var now = 1_000_000L

    @Before
    fun setUp() = NoNetwork.install()

    private fun <T> asking(answer: Answer, block: suspend CoroutineScope.(ServiceHealth, FakeService) -> T): T =
        FakeService { answer }.use { service ->
            runBlocking { block(ServiceHealth({ toFake(service) }) { now }, service) }
        }

    private fun moodle(maintenance: String, services: String = "1", mobile: String = "1") = Answer(
        200,
        """[{"error":false,"data":{"maintenanceenabled":$maintenance,"enablewebservices":$services,"enablemobilewebservice":$mobile}}]""",
    )

    @Test
    fun `Esse3 answers only when it sends its list`() {
        assertThat(asking(Answer(200, """[{"cdsId":1}]""")) { health, _ -> health.esse3Answers() }).isTrue()
        val down = mapOf(
            "maintenance page" to page(200), "object" to Answer(200, "{}"), "404" to Answer(404, "[]"),
            "500" to page(500), "401" to Answer(401, "[]"), "hang up" to Answer(hangUp = true),
        )
        down.forEach { (name, answer) -> assertWithMessage(name).that(asking(answer) { health, _ -> health.esse3Answers() }).isFalse() }
    }

    @Test
    fun `E-Learning answers only outside maintenance and with its app access on`() {
        assertThat(asking(moodle("0")) { health, _ -> health.elearningAnswers() }).isTrue()
        assertThat(asking(moodle("false", "true", "true")) { health, _ -> health.elearningAnswers() }).isTrue()
        val down = mapOf(
            "maintenance" to moodle("1"), "no services" to moodle("0", services = "0"), "no app access" to moodle("0", mobile = "0"),
            "maintenance page" to page(200), "error" to Answer(200, """[{"error":true,"exception":{}}]"""), "503" to page(503),
        )
        down.forEach { (name, answer) -> assertWithMessage(name).that(asking(answer) { health, _ -> health.elearningAnswers() }).isFalse() }
    }

    @Test
    fun `one check serves everyone for a minute, or for five while the service is down`() {
        fun askedOver(minutes: Int, answer: Answer) = asking(answer) { health, service ->
            List(5) { async(Dispatchers.Default) { health.esse3Answers() } }.awaitAll()
            repeat(minutes) {
                now += 61_000
                health.esse3Answers()
            }
            service.asked.size
        }
        assertThat(askedOver(minutes = 3, Answer(200, "[]"))).isEqualTo(4)
        assertThat(askedOver(minutes = 4, page(503))).isEqualTo(1)
        assertThat(askedOver(minutes = 5, page(503))).isEqualTo(2)
    }

    @Test
    fun `a good answer from before a refusal isn't used to explain it`() = asking(Answer(200, "[]")) { health, service ->
        health.esse3Answers()
        now += 1_000
        val refusedAt = now
        List(3) { async(Dispatchers.Default) { health.esse3Answers(since = refusedAt) } }.awaitAll()
        assertThat(service.asked).hasSize(2)
    }

    @Test
    fun `no sign-in goes along`() = asking(Answer(200, "[]")) { health, service ->
        health.esse3Answers()
        health.elearningAnswers()
        service.asked.forEach { assertThat(it.headers.keys).doesNotContain("authorization") }
    }
}
