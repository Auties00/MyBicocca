package it.attendance100.mybicocca.data.calendar.bundle

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Test

/** The codec against `calendar/bundle/`, compared as JSON trees, as the web codec is. */
class CalendarBundleCodecFixtureTest {

    private val cases = listOf(
        "v1-backup", "v1-share", "v1-unknown-keys", "v2-future", "invalid-records", "wrong-format", "not-json",
        "strict-values",
    )

    @Test
    fun `every case in the fixture folder is checked`() {
        val folder = javaClass.classLoader!!.getResource("calendar/bundle")!!
        if (folder.protocol != "file") return
        val onDisk = java.io.File(folder.toURI()).list()!!.filter { it.endsWith(".mybicocca.json") }.map { it.removeSuffix(".mybicocca.json") }
        assertThat(onDisk).containsExactlyElementsIn(cases)
    }

    private fun BundleDecodeResult.toJson(): JsonElement = when (this) {
        is BundleDecodeResult.Refused -> JsonObject(
            mapOf("error" to JsonPrimitive(error.code), "bundle" to JsonNull, "skipped" to JsonNull),
        )
        is BundleDecodeResult.Decoded -> JsonObject(
            mapOf(
                "error" to JsonNull,
                "bundle" to Json.parseToJsonElement(CalendarBundleCodec.encode(bundle)),
                "skipped" to JsonObject(
                    mapOf(
                        "folders" to JsonPrimitive(skipped.folders),
                        "calendars" to JsonPrimitive(skipped.calendars),
                        "settings" to JsonPrimitive(skipped.settings),
                        "events" to JsonPrimitive(skipped.events),
                    ),
                ),
            ),
        )
    }

    @Test
    fun `each file decodes and encodes as its expected JSON`() {
        for (case in cases) {
            val result = CalendarBundleCodec.decode(Fixtures.bytes("calendar/bundle/$case.mybicocca.json"))
            val expected = Json.parseToJsonElement(Fixtures.text("calendar/bundle/$case.expected.json"))
            assertWithMessage(case).that(result.toJson()).isEqualTo(expected)
        }
    }

    @Test
    fun `an encoded bundle decodes to itself`() {
        for (case in listOf("v1-backup", "v1-share", "v1-unknown-keys", "invalid-records", "strict-values")) {
            val decoded = CalendarBundleCodec.decode(Fixtures.bytes("calendar/bundle/$case.mybicocca.json")) as BundleDecodeResult.Decoded
            val again = CalendarBundleCodec.decode(CalendarBundleCodec.encode(decoded.bundle))
            assertWithMessage(case).that(again).isEqualTo(BundleDecodeResult.Decoded(decoded.bundle, BundleSkips()))
        }
    }

    @Test
    fun `records survive the trip through the domain`() {
        val bundle = (CalendarBundleCodec.decode(Fixtures.bytes("calendar/bundle/v1-backup.mybicocca.json")) as BundleDecodeResult.Decoded).bundle
        val account = AccountId("account")
        assertThat(bundle.folders.map { it.toDomain(account).toBundle() }).isEqualTo(bundle.folders)
        assertThat(bundle.calendars.map { it.toDomain(account).toBundle() }).isEqualTo(bundle.calendars)
        assertThat(bundle.settings.map { it.toDomain(account).toBundle() }).isEqualTo(bundle.settings)
        assertThat(bundle.events.map { it.toDomain(account).toBundle() }).isEqualTo(bundle.events)
    }

    @Test
    fun `a series gets its last day on the way in`() {
        val bundle = (CalendarBundleCodec.decode(Fixtures.bytes("calendar/bundle/v1-backup.mybicocca.json")) as BundleDecodeResult.Decoded).bundle
        val events = bundle.events.filter { it.seriesId == null }.associate { it.title to it.toDomain(AccountId("account")) }
        assertThat(events.getValue("Ripasso Basi di Dati").lastDate.toString()).isEqualTo("2026-12-16")
        assertThat(events.getValue("Allenamento").lastDate).isNull()
        assertThat(events.getValue("Settimana di pausa didattica").lastDate).isNull()
    }

    @Test
    fun `a status in any case is read as one of the three, anything else as confirmed`() {
        val backup = Json.parseToJsonElement(Fixtures.text("calendar/bundle/v1-backup.mybicocca.json")).jsonObject
        val statuses = listOf("cancelled", " Tentative ", "", "MAYBE", "CONFIRMED", "CANCELLED")
        val events = backup.getValue("events").jsonArray.mapIndexed { index, event ->
            JsonObject(event.jsonObject + ("status" to JsonPrimitive(statuses[index % statuses.size])))
        }
        val bytes = JsonObject(backup + ("events" to JsonArray(events))).toString().toByteArray()

        val decoded = (CalendarBundleCodec.decode(bytes) as BundleDecodeResult.Decoded).bundle

        val expected = listOf("CANCELLED", "TENTATIVE", "CONFIRMED", "CONFIRMED", "CONFIRMED", "CANCELLED")
        assertThat(decoded.events.map { it.status }).isEqualTo(events.indices.map { expected[it % expected.size] })
    }
}
