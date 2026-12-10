package it.attendance100.mybicocca.data.calendar.ics

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventLocation
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

/** The snapshot writer against the snapshot both apps write of `calendar/roundtrip/university.json`, byte for byte. */
class IcsWriterFixtureTest {

    @Serializable
    private data class University(val examStart: String, val lessons: List<Lesson>, val exams: List<Exam>)

    @Serializable
    private data class Lesson(
        val id: String,
        val date: String,
        val start: String,
        val end: String,
        val title: String,
        val building: String?,
        val room: String?,
        val teachers: List<String>,
        val cancelled: Boolean,
    )

    @Serializable
    private data class Exam(
        val id: String,
        val date: String,
        val start: String,
        val end: String,
        val title: String,
        val building: String?,
        val room: String?,
        val examTypeLabel: String?,
        val cancelled: Boolean,
    )

    private val university = Fixtures.decode<University>("$DIR/university.json")
    private val now = Instant.parse(Json.parseToJsonElement(Fixtures.text("$DIR/expected.json")).jsonObject.getValue("now").jsonPrimitive.content)
    private val scope = CalendarScope.Career(CareerId(1L))

    private fun location(building: String?, room: String?) =
        if (building == null && room == null) null else EventLocation(room = room, building = building)

    private fun status(cancelled: Boolean) = if (cancelled) EventStatus.CANCELLED else EventStatus.CONFIRMED

    private fun events(): List<CalendarEvent> = university.lessons.map {
        CalendarEvent.Lesson(
            id = CalendarEventId(it.id),
            scope = scope,
            date = LocalDate.parse(it.date),
            start = LocalTime.parse(it.start),
            end = LocalTime.parse(it.end),
            title = it.title,
            shortLabel = null,
            location = location(it.building, it.room),
            status = status(it.cancelled),
            notes = null,
            activityCode = null,
            subjectCode = null,
            teachers = it.teachers,
            cfu = null,
        )
    } + university.exams.map {
        CalendarEvent.Exam(
            id = CalendarEventId(it.id),
            scope = scope,
            date = LocalDate.parse(it.date),
            start = LocalTime.parse(it.start),
            end = LocalTime.parse(it.end),
            title = it.title,
            shortLabel = null,
            location = location(it.building, it.room),
            status = status(it.cancelled),
            notes = null,
            activityCode = null,
            examTypeLabel = it.examTypeLabel,
            bookingPosition = null,
            bookedAt = null,
            cancellableUntil = null,
        )
    }

    @Test
    fun `a snapshot is the one both apps write, byte for byte`() {
        val written = IcsWriter.snapshot("Università", null, events(), university.examStart, now)
        assertThat(written.toByteArray(Charsets.UTF_8)).isEqualTo(Fixtures.bytes("$DIR/android-snapshot.ics"))
        assertThat(written.toByteArray(Charsets.UTF_8)).isEqualTo(Fixtures.bytes("$DIR/web-snapshot.ics"))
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
    fun `a later snapshot supersedes an earlier one event by event`() {
        val earlier = IcsWriter.snapshot("U", null, events(), university.examStart, now)
        val later = IcsWriter.snapshot("U", null, events(), university.examStart, now.plusSeconds(86_400))
        fun sequences(text: String) = text.split("\r\n").filter { it.startsWith("SEQUENCE:") }.map { it.removePrefix("SEQUENCE:").toInt() }
        sequences(earlier).zip(sequences(later)).forEach { (before, after) -> assertThat(after).isGreaterThan(before) }
    }

    private companion object {
        const val DIR = "calendar/roundtrip"
    }
}
