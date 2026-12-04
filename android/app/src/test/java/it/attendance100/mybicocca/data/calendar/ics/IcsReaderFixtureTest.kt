package it.attendance100.mybicocca.data.calendar.ics

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.data.calendar.CalendarFormats
import it.attendance100.mybicocca.data.calendar.ContentDedupe
import it.attendance100.mybicocca.data.calendar.SystemEventKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.ImportWarning
import it.attendance100.mybicocca.domain.model.calendar.ImportWarningCode
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Test
import java.io.File
import java.time.LocalDate

/** The reader against `calendar/ics/`, the files the web reader is held to as well. */
class IcsReaderFixtureTest {

    private val cases = listOf(
        "google", "apple", "outlook-windows-tz", "utc", "tzid-iana", "floating", "allday-multiday",
        "overnight", "duration", "folded-multibyte", "escaped", "rrule-weekly-until", "monthly-31",
        "complex-rrule-expanded", "exdate-recurrence-id", "cancelled", "vtodo-skipped", "bom-lf-mix",
        "mybicocca-roundtrip", "university-duplicate", "malformed", "edge-cases",
    )

    @Test
    fun `every case in the fixture folder is checked`() {
        val folder = javaClass.classLoader!!.getResource("calendar/ics")!!
        if (folder.protocol != "file") return
        val onDisk = File(folder.toURI()).listFiles()!!.map { it.name }.filter { it.endsWith(".ics") }.map { it.removeSuffix(".ics") }
        assertThat(onDisk).containsExactlyElementsIn(cases)
    }

    @Test
    fun `each file reads as its expected JSON`() {
        for (case in cases) {
            val expected = Json.parseToJsonElement(Fixtures.text("calendar/ics/$case.expected.json")).jsonObject
            val today = LocalDate.parse(expected.getValue("today").jsonPrimitive.content)
            val result = IcsReader.read(Fixtures.bytes("calendar/ics/$case.ics"), today)
            val actual = result.toJson(today)
            for (key in expected.keys) {
                assertWithMessage("$case: $key").that(actual[key]).isEqualTo(expected[key])
            }
        }
    }

    @Test
    fun `a broken file never throws`() {
        val broken = listOf(
            "",
            "BEGIN:VCALENDAR",
            "END:VEVENT\r\nEND:VCALENDAR",
            "BEGIN:VEVENT\r\nBEGIN:VEVENT\r\nUID:x\r\nDTSTART:2026\r\n",
            "BEGIN:VEVENT\nUID:x\nDTSTART:20261010T100000Z\nDURATION:-PT1H\nEND:VEVENT",
            "BEGIN:VEVENT\nUID:x\nDTSTART:20261010T100000Z\nRRULE:FREQ=MONTHLY;BYMONTH=2;BYMONTHDAY=30\nEND:VEVENT",
            "\u0000ÿ:;\\",
        )
        for (text in broken) {
            IcsReader.read(text.toByteArray(), LocalDate.of(2026, 10, 1))
        }
        IcsReader.read(byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte(), 0xC3.toByte()), LocalDate.of(2026, 10, 1))
    }

    @Test
    fun `the malformed fixture keeps its two good events`() {
        val result = IcsReader.read(Fixtures.bytes("calendar/ics/malformed.ics"), LocalDate.of(2026, 10, 1))
        assertThat(result.events.map { it.uid }).containsExactly("good-1@example.com", "good-2@example.com").inOrder()
        assertThat(result.skipped.malformed).isEqualTo(5)
    }

    @Test
    fun `excluded days do not use up the expansion cap`() {
        val file = listOf(
            "BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:daily@example.com", "DTSTART;VALUE=DATE:20261001",
            "RRULE:FREQ=DAILY;BYMONTH=1,2,3,4,5,6,7,8,9,10,11,12", "EXDATE;VALUE=DATE:20261001,20261002",
            "SUMMARY:Ogni giorno", "END:VEVENT", "END:VCALENDAR",
        ).joinToString("\r\n")
        val events = IcsReader.read(file.toByteArray(), LocalDate.of(2026, 10, 1)).events
        assertThat(events).hasSize(IcsReader.EXPANSION_CAP)
        assertThat(events.first().startDate).isEqualTo(LocalDate.of(2026, 10, 3))
        assertThat(events.last().startDate).isEqualTo(LocalDate.of(2028, 2, 14))
    }

    @Test
    fun `a file with too many events stops with a warning`() {
        val events = (1..IcsReader.MAX_EVENTS + 1).joinToString("") {
            "BEGIN:VEVENT\r\nUID:e$it@example.com\r\nDTSTART;VALUE=DATE:20261101\r\nEND:VEVENT\r\n"
        }
        val result = IcsReader.read("BEGIN:VCALENDAR\r\n${events}END:VCALENDAR\r\n".toByteArray(), LocalDate.of(2026, 10, 1))
        assertThat(result.events).hasSize(IcsReader.MAX_EVENTS)
        assertThat(result.warnings.first()).isEqualTo(ImportWarning(ImportWarningCode.TOO_MANY_EVENTS, ""))
        assertThat(result.truncated).isTrue()
    }

    @Serializable
    private data class Dedupe(val systemEvents: List<SystemEvent>, val duplicates: List<Duplicate>)

    @Serializable
    private data class SystemEvent(val id: String, val title: String, val date: String, val startTime: String, val endTime: String)

    @Serializable
    private data class Duplicate(val uid: String, val matches: String)

    @Test
    fun `university events are found by day, time and title`() {
        val dedupe = Fixtures.decode<Dedupe>("calendar/ics/university-duplicate.dedupe.json")
        val system = dedupe.systemEvents.map {
            SystemEventKey(
                id = CalendarEventId(it.id),
                title = it.title,
                date = LocalDate.parse(it.date),
                start = CalendarFormats.parseTime(it.startTime)!!,
                end = CalendarFormats.parseTime(it.endTime)!!,
            )
        }
        val events = IcsReader.read(Fixtures.bytes("calendar/ics/university-duplicate.ics"), LocalDate.of(2026, 10, 1)).events
        val found = events.mapNotNull { event -> ContentDedupe.match(event, system)?.let { Duplicate(event.uid, it.value) } }
        assertThat(found).containsExactlyElementsIn(dedupe.duplicates).inOrder()
    }

    private fun IcsParseResult.toJson(today: LocalDate): JsonObject = JsonObject(
        mapOf(
            "today" to JsonPrimitive(today.toString()),
            "calendar" to JsonObject(
                mapOf(
                    "name" to text(calendar.name),
                    "prodId" to text(calendar.prodId),
                    "colorKey" to text(calendar.colorKey?.key),
                ),
            ),
            "events" to JsonArray(events.map { it.toJson() }),
            "skipped" to JsonObject(
                mapOf(
                    "malformed" to JsonPrimitive(skipped.malformed),
                    "unsupportedComponents" to JsonPrimitive(skipped.unsupportedComponents),
                    "alarms" to JsonPrimitive(skipped.alarms),
                    "systemEvents" to JsonPrimitive(skipped.systemEvents),
                ),
            ),
            "warnings" to JsonArray(
                warnings.map { JsonObject(mapOf("code" to JsonPrimitive(it.code.code), "uid" to JsonPrimitive(it.uid))) },
            ),
        ),
    )

    private fun IcsEvent.toJson(): JsonElement = JsonObject(
        mapOf(
            "uid" to JsonPrimitive(uid),
            "recurrenceDate" to text(recurrenceDate?.toString()),
            "title" to JsonPrimitive(title),
            "notes" to text(notes),
            "location" to text(location),
            "url" to text(url),
            "startDate" to JsonPrimitive(startDate.toString()),
            "endDate" to JsonPrimitive(endDate.toString()),
            "allDay" to JsonPrimitive(allDay),
            "startTime" to text(startTime?.let(CalendarFormats::formatTime)),
            "endTime" to text(endTime?.let(CalendarFormats::formatTime)),
            "rrule" to text(rrule),
            "exDates" to JsonArray(exDates.map { JsonPrimitive(it.toString()) }),
            "status" to JsonPrimitive(status),
            "sequence" to JsonPrimitive(sequence),
            "lastModified" to text(lastModified?.let(CalendarFormats::formatInstant)),
        ),
    )

    private fun text(value: String?): JsonElement = value?.let(::JsonPrimitive) ?: JsonNull
}
