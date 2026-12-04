package it.attendance100.mybicocca.data.calendar.ics

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.data.calendar.bundle.BundleEvent
import it.attendance100.mybicocca.data.calendar.bundle.toDomain
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.Serializable
import org.junit.Test
import java.time.Instant
import java.time.LocalDate

/** The writer against `calendar/ics-export/`, byte for byte, as the web writer is. */
class IcsWriterFixtureTest {

    @Serializable
    private data class Calendar(val name: String, val colorKey: String?)

    @Serializable
    private data class ExportCase(val dtstamp: String, val calendar: Calendar, val events: List<BundleEvent>)

    private val account = AccountId("account")

    private fun write(case: String): String {
        val input = Fixtures.decode<ExportCase>("calendar/ics-export/$case.json")
        return IcsWriter.write(
            name = input.calendar.name,
            colorKey = CalendarColorKey.fromKey(input.calendar.colorKey),
            events = input.events.map { it.toDomain(account) },
            dtstamp = Instant.parse(input.dtstamp),
        )
    }

    @Test
    fun `each export matches its file byte for byte`() {
        for (case in listOf("personal", "allday-no-color", "combined")) {
            val expected = Fixtures.bytes("calendar/ics-export/$case.ics")
            val actual = write(case)
            assertWithMessage(case).that(actual).isEqualTo(expected.toString(Charsets.UTF_8))
            assertWithMessage(case).that(actual.toByteArray(Charsets.UTF_8)).isEqualTo(expected)
        }
    }

    @Test
    fun `the embedded time zone is the fixture's`() {
        val fixture = Fixtures.text("calendar/vtimezone-europe-rome.ics").split("\r\n").filter { it.isNotEmpty() }
        assertThat(IcsWriter.ROME_VTIMEZONE).isEqualTo(fixture)
    }

    @Test
    fun `a snapshot's sequence counts minutes since 2025`() {
        assertThat(IcsWriter.snapshotSequence(Instant.parse("2026-12-04T10:00:00Z"))).isEqualTo(1011480)
        assertThat(IcsWriter.systemUid(CalendarEventId("lesson_991"))).isEqualTo("lesson_991@mybicocca")
    }

    @Test
    fun `an exported calendar reads back as it was written`() {
        val input = Fixtures.decode<ExportCase>("calendar/ics-export/personal.json").events.map { it.toDomain(account) }
        val read = IcsReader.read(write("personal").toByteArray(), LocalDate.of(2026, 10, 1))
        assertThat(read.skipped.malformed).isEqualTo(0)
        assertThat(read.warnings).isEmpty()
        assertThat(read.calendar.name).isEqualTo("Studio")
        assertThat(read.calendar.colorKey).isEqualTo(CalendarColorKey.TEAL)
        assertThat(read.events.map { it.uid }).isEqualTo(input.map { it.uid })
        for ((event, original) in read.events.zip(input)) {
            assertWithMessage(original.title).that(event.startDate).isEqualTo(original.startDate)
            assertWithMessage(original.title).that(event.endDate).isEqualTo(original.endDate)
            assertWithMessage(original.title).that(event.startTime).isEqualTo(original.startTime)
            assertWithMessage(original.title).that(event.endTime).isEqualTo(original.endTime)
            assertWithMessage(original.title).that(event.rrule).isEqualTo(original.rrule)
            assertWithMessage(original.title).that(event.exDates).isEqualTo(original.exDates)
            assertWithMessage(original.title).that(event.recurrenceDate).isEqualTo(original.recurrenceDate)
            assertWithMessage(original.title).that(event.title).isEqualTo(original.title)
            assertWithMessage(original.title).that(event.url).isEqualTo(original.url)
            assertWithMessage(original.title).that(event.status).isEqualTo(original.status.value)
            assertWithMessage(original.title).that(event.sequence).isEqualTo(original.sequence)
        }
    }
}
