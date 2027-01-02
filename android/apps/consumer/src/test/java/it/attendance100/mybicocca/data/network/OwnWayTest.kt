package it.attendance100.mybicocca.data.network

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.testing.Answer
import it.attendance100.mybicocca.testing.FakeService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Test
import kotlin.system.measureTimeMillis

/** What counts as getting through. */
class OwnWayTest {

    private val service = FakeService()
    private val ownWay = OwnWay()

    @After
    fun tearDown() = service.close()

    private fun answers(answer: Answer) = runBlocking {
        service.answer = { answer }
        ownWay.answers("http://127.0.0.1:${service.port}/here")
    }

    @Test
    fun `any answer counts, and no redirect is followed`() {
        assertThat(answers(Answer(200, ""))).isTrue()
        assertThat(answers(Answer(503, ""))).isTrue()
        assertThat(answers(Answer(302, "", headers = mapOf("Location" to "/there")))).isTrue()

        assertThat(service.asked.map { it.method to it.path }.distinct()).containsExactly("HEAD" to "/here")
    }

    @Test
    fun `giving up doesn't wait for a server that never answers`() = runBlocking {
        service.answer = { Answer(200, "", waitMs = 5_000) }
        val asking = launch(Dispatchers.Default) { ownWay.answers("http://127.0.0.1:${service.port}/here") }
        withTimeout(5_000) { while (service.asked.isEmpty()) delay(10) }

        val tookMs = measureTimeMillis { asking.cancelAndJoin() }

        assertThat(tookMs).isLessThan(2_000)
    }

    @Test
    fun `no answer doesn't count`() {
        assertThat(answers(Answer(hangUp = true))).isFalse()

        service.close()
        assertThat(answers(Answer(200, ""))).isFalse()
    }
}
