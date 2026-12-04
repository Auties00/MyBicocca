package it.attendance100.mybicocca.data.observability

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.core.observability.TelemetryLimits
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Test
import java.io.IOException

/**
 * Coverage for [TelemetryUploader]: the batches it posts match the relay's protocol, it waits for
 * the usage-data choice and drops everything when it is off, batches out at the delay or when
 * full, and keeps entries for a later try when the relay can't be reached.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class TelemetryUploaderTest {

    private val posted = mutableListOf<String>()
    private var answer: suspend () -> Boolean = { true }

    private fun TestScope.uploader(): TelemetryUploader {
        val scope = CoroutineScope(backgroundScope.coroutineContext + StandardTestDispatcher(testScheduler))
        return TelemetryUploader({ body -> posted += body; answer() }, scope)
    }

    private val journey = TelemetryEntry("journey", "exam_book", 812, mapOf("outcome" to "ok"))
    private val event = TelemetryEntry("event", "screen_view", attributes = mapOf("screen" to "exams"))

    @Test
    fun `a batch is the relay's envelope, events without ms`() = runTest {
        val uploader = uploader()
        uploader.update(usageDataEnabled = true, diagnosticId = "ABCDE12345")
        uploader.add(journey)
        uploader.add(event)

        uploader.flush()

        val batch = Json.parseToJsonElement(posted.single()).jsonObject
        assertThat(batch.keys).containsExactly("v", "id", "platform", "app", "entries")
        assertThat(batch.getValue("v").jsonPrimitive.int).isEqualTo(1)
        assertThat(batch.getValue("id").jsonPrimitive.content).isEqualTo("ABCDE12345")
        assertThat(batch.getValue("platform").jsonPrimitive.content).isEqualTo("android")
        assertThat(batch.getValue("app").jsonPrimitive.content).matches("[0-9A-Za-z.+-]{1,32}")
        val (first, second) = batch.getValue("entries").jsonArray.map { it.jsonObject }
        assertThat(first.keys).containsExactly("type", "name", "ms", "attributes")
        assertThat(second.keys).containsExactly("type", "name", "attributes")
    }

    @Test
    fun `nothing goes out before the choice is known, and it waits until then`() = runTest {
        val uploader = uploader()
        uploader.add(event)

        uploader.flush()
        assertThat(posted).isEmpty()

        uploader.update(usageDataEnabled = true, diagnosticId = "ABCDE12345")
        uploader.flush()
        assertThat(posted).hasSize(1)
    }

    @Test
    fun `with usage data off, what waited and what follows is dropped`() = runTest {
        val uploader = uploader()
        uploader.add(event)
        uploader.update(usageDataEnabled = false, diagnosticId = "ABCDE12345")
        uploader.add(journey)
        uploader.update(usageDataEnabled = true, diagnosticId = "7QW2MK9X4P")

        uploader.flush()

        assertThat(posted).isEmpty()
    }

    @Test
    fun `entries go out together after the flush delay`() = runTest {
        val uploader = uploader()
        uploader.update(usageDataEnabled = true, diagnosticId = "ABCDE12345")
        uploader.add(event)
        uploader.add(journey)

        advanceTimeBy(TelemetryUploader.FLUSH_DELAY_MS - 1)
        runCurrent()
        assertThat(posted).isEmpty()
        advanceTimeBy(1)
        runCurrent()

        assertThat(posted).hasSize(1)
    }

    @Test
    fun `a full batch goes out at once`() = runTest {
        val uploader = uploader()
        uploader.update(usageDataEnabled = true, diagnosticId = "ABCDE12345")

        repeat(TelemetryLimits.MAX_EVENTS_PER_BATCH) { uploader.add(event) }
        runCurrent()

        assertThat(posted).hasSize(1)
    }

    @Test
    fun `a duration the relay would refuse is not queued`() = runTest {
        val uploader = uploader()
        uploader.update(usageDataEnabled = true, diagnosticId = "ABCDE12345")
        uploader.add(journey.copy(ms = TelemetryLimits.MAX_DURATION_MS + 1L))
        uploader.add(journey.copy(ms = -1))

        uploader.flush()

        assertThat(posted).isEmpty()
    }

    @Test
    fun `entries wait while offline and when the relay can't be reached`() = runTest {
        val uploader = uploader()
        uploader.update(usageDataEnabled = true, diagnosticId = "ABCDE12345")
        uploader.add(event)

        uploader.offline = true
        uploader.flush()
        assertThat(posted).isEmpty()

        uploader.offline = false
        answer = { throw IOException("no route") }
        uploader.flush()
        answer = { false }
        uploader.flush()
        answer = { true }
        uploader.flush()

        assertThat(posted).hasSize(3)
        assertThat(posted.toSet()).hasSize(1)
        uploader.flush()
        assertThat(posted).hasSize(3)
    }

    @Test
    fun `while it can't send, it keeps the newest entries up to its cap`() = runTest {
        val uploader = uploader()
        uploader.update(usageDataEnabled = true, diagnosticId = "ABCDE12345")
        uploader.offline = true
        repeat(TelemetryUploader.MAX_QUEUED + 5) { uploader.add(journey.copy(ms = it.toLong())) }

        uploader.offline = false
        uploader.flush()

        val sent = posted.flatMap { body ->
            Json.parseToJsonElement(body).jsonObject.getValue("entries").jsonArray.map { it.jsonObject.getValue("ms").jsonPrimitive.int }
        }
        assertThat(sent).hasSize(TelemetryUploader.MAX_QUEUED)
        assertThat(sent.first()).isEqualTo(5)
    }
}
