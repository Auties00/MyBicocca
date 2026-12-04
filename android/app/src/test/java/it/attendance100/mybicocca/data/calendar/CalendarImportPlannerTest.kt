package it.attendance100.mybicocca.data.calendar

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.calendar.ics.IcsReader
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.ImportPlan
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.domain.model.calendar.UserEventStatus
import it.attendance100.mybicocca.testing.Fixtures
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

class CalendarImportPlannerTest {

    private val account = AccountId("account")
    private val target = CalendarId("3f2a1b0c-9d8e-4f7a-b6c5-d4e3f2a1b0c9")
    private val today = LocalDate.of(2026, 10, 1)
    private val now = Instant.parse("2026-10-02T18:00:00Z")
    private var ids = 0
    private val planner = CalendarImportPlanner { "id-${++ids}" }

    private fun read(text: String) = IcsReader.read(text.trimIndent().replace("\n", "\r\n").toByteArray(), today)

    private fun plan(
        case: String,
        existing: List<UserEventSeries> = emptyList(),
        system: List<SystemEventKey> = emptyList(),
        at: Instant = now,
    ): ImportPlan = planner.plan(
        accountId = account,
        fileName = "$case.ics",
        parsed = IcsReader.read(Fixtures.bytes("calendar/ics/$case.ics"), today),
        target = target,
        existing = existing,
        systemEvents = system,
        now = at,
    )

    @Test
    fun `a first import inserts every event, with the file's name and colour on offer`() {
        val plan = plan("apple")
        assertThat(plan.inserts.map { it.title }).containsExactly("Allenamento", "Torneo di pallavolo").inOrder()
        assertThat(plan.inserts.map { it.calendarId }.toSet()).containsExactly(target)
        assertThat(plan.source.calendarName).isEqualTo("Palestra")
        assertThat(plan.source.colorKey).isEqualTo(CalendarColorKey.AMBER)
        assertThat(plan.skipped.alarms).isEqualTo(3)
        assertThat(plan.recurringCount).isEqualTo(1)
        assertThat(plan.inserts.first().lastDate).isNull()
    }

    @Test
    fun `importing the same file again changes nothing`() {
        val first = plan("google")
        val second = plan("google", existing = first.inserts, at = now.plusSeconds(3600))
        assertThat(second.inserts).isEmpty()
        assertThat(second.updates).isEmpty()
        assertThat(second.unchanged).isEqualTo(first.inserts.size)
    }

    @Test
    fun `a changed occurrence points at its series, whatever the file order`() {
        val plan = plan("exdate-recurrence-id")
        val master = plan.inserts.single { !it.isOverride }
        val overrides = plan.inserts.filter { it.isOverride }
        assertThat(overrides.map { it.recurrenceDate.toString() }).containsExactly("2026-10-20", "2026-11-24")
        assertThat(overrides.map { it.seriesId }.toSet()).containsExactly(master.id)
        assertThat(master.lastDate).isEqualTo(LocalDate.of(2026, 12, 8))
        // The cancelled changed occurrence is new to the calendar, so it is left out.
        assertThat(plan.skipped.cancelled).isEqualTo(1)
    }

    @Test
    fun `a newer sequence or a later change replaces the stored copy, an older one does not`() {
        val stored = plan("google").inserts
        val meeting = stored.first()
        val bumped = stored.map { if (it.id == meeting.id) it.copy(sequence = 1, title = "Vecchio titolo") else it }
        val updated = plan("google", existing = bumped, at = now.plusSeconds(60))
        assertThat(updated.updates.map { it.id }).containsExactly(meeting.id)
        assertThat(updated.updates.single().title).isEqualTo("Riunione associazione")
        assertThat(updated.updates.single().updatedAt).isEqualTo(now.plusSeconds(60))

        val newerLocally = stored.map { if (it.id == meeting.id) it.copy(sequence = 3, title = "Modificato") else it }
        val stale = plan("google", existing = newerLocally)
        assertThat(stale.updates).isEmpty()
        assertThat(stale.stale).isEqualTo(1)

        // Same sequence: the file's LAST-MODIFIED (2026-09-15) is compared with the stored change.
        val editedBefore = stored.map {
            if (it.id == meeting.id) it.copy(title = "Modificato", updatedAt = Instant.parse("2026-09-01T00:00:00Z")) else it
        }
        assertThat(plan("google", existing = editedBefore).updates.map { it.id }).containsExactly(meeting.id)
    }

    @Test
    fun `a deleted event comes back only from a newer copy`() {
        val stored = plan("google").inserts.map { it.copy(deletedAt = now) }
        val same = plan("google", existing = stored)
        assertThat(same.updates).isEmpty()
        assertThat(same.inserts).isEmpty()
        assertThat(same.stale).isEqualTo(stored.size)

        val older = stored.map { it.copy(sequence = 0) }
        val revived = plan("google", existing = older).updates.single { it.uid.startsWith("3k9d") }
        assertThat(revived.deletedAt).isNull()
    }

    @Test
    fun `a cancelled event updates the stored copy`() {
        val ics = """
            BEGIN:VCALENDAR
            BEGIN:VEVENT
            UID:status-1@example.com
            DTSTART;TZID=Europe/Rome:20261109T100000
            DTEND;TZID=Europe/Rome:20261109T120000
            SUMMARY:Lezione annullata: Fisica
            SEQUENCE:2
            END:VEVENT
            END:VCALENDAR
        """
        val stored = planner.plan(account, "a.ics", read(ics), target, emptyList(), emptyList(), now).inserts
        val plan = plan("cancelled", existing = stored)
        assertThat(plan.updates.single().status).isEqualTo(UserEventStatus.CANCELLED)
        assertThat(plan.skipped.cancelled).isEqualTo(1)
        assertThat(plan.inserts.map { it.uid }).containsExactly("status-2@example.com", "status-4@example.com")
    }

    @Test
    fun `events that repeat a lesson are set aside`() {
        val lesson = SystemEventKey(
            id = CalendarEventId("lesson_991"),
            title = "BASI DI DATI",
            date = LocalDate.of(2026, 10, 12),
            start = LocalTime.of(10, 30),
            end = LocalTime.of(12, 30),
        )
        val plan = plan("university-duplicate", system = listOf(lesson))
        assertThat(plan.duplicates.map { it.matches }).containsExactly(lesson.id)
        assertThat(plan.duplicates.single().event.uid).isEqualTo("20261012-1030-E3101Q109-1@orari.example.it")
        assertThat(plan.inserts).hasSize(4)
    }

    @Test
    fun `the app's own university events are counted, not imported`() {
        val plan = plan("mybicocca-roundtrip")
        assertThat(plan.skipped.systemEvents).isEqualTo(3)
        assertThat(plan.inserts).hasSize(2)
    }

    @Test
    fun `an expanded rule is reported`() {
        val plan = plan("complex-rrule-expanded")
        assertThat(plan.expandedCount).isEqualTo(6)
        assertThat(plan.inserts.none { it.isRecurring }).isTrue()
    }

    @Test
    fun `the newer of two copies of one event in a file is kept`() {
        val parsed = read(
            """
            BEGIN:VCALENDAR
            BEGIN:VEVENT
            UID:twice@example.com
            DTSTART;TZID=Europe/Rome:20261110T090000
            SEQUENCE:2
            SUMMARY:Nuovo
            END:VEVENT
            BEGIN:VEVENT
            UID:twice@example.com
            DTSTART;TZID=Europe/Rome:20261110T090000
            SUMMARY:Vecchio
            END:VEVENT
            END:VCALENDAR
            """,
        )
        val plan = planner.plan(account, "twice.ics", parsed, target, emptyList(), emptyList(), now)
        assertThat(plan.inserts.map { it.title to it.sequence }).containsExactly("Nuovo" to 2)
    }

    @Test
    fun `only events new to the calendar are checked against the university ones`() {
        val file = """
            BEGIN:VCALENDAR
            BEGIN:VEVENT
            UID:lab@example.com
            DTSTART;TZID=Europe/Rome:20261110T090000
            DTEND;TZID=Europe/Rome:20261110T110000
            SEQUENCE:%d
            SUMMARY:Laboratorio
            LOCATION:%s
            END:VEVENT
            END:VCALENDAR
            """
        val lesson = SystemEventKey(CalendarEventId("lesson_1"), "Laboratorio", LocalDate.of(2026, 11, 10), LocalTime.of(9, 0), LocalTime.of(11, 0))
        val first = planner.plan(account, "lab.ics", read(file.format(0, "U1")), target, emptyList(), listOf(lesson), now)
        assertThat(first.duplicates.map { it.matches }).containsExactly(lesson.id)
        val stored = planner.plan(account, "lab.ics", read(file.format(0, "U1")), target, emptyList(), emptyList(), now).inserts
        val again = planner.plan(account, "lab.ics", read(file.format(1, "U6")), target, stored, listOf(lesson), now)
        assertThat(again.duplicates).isEmpty()
        assertThat(again.updates.map { it.location }).containsExactly("U6")
    }
}
