package it.attendance100.mybicocca.demo.repository

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.demo.DemoClock
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.domain.model.career.CareerId
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.time.Clock
import java.time.YearMonth

/** The demo calendar merges the demo student's own events with the university timetable. */
class DemoCalendarRepositoryTest {

    private val careerId = CareerId(1L)
    private val today = DemoClock.now.toLocalDate()

    @Before
    fun setUp() {
        AppClock.clock = DemoClock.fixed
    }

    @After
    fun tearDown() {
        AppClock.clock = Clock.systemDefaultZone()
    }

    @Test
    fun `the month holds the seeded personal events, all-day ones first on their day`() = runBlocking<Unit> {
        val repository = DemoCalendarRepository(DemoCourseSelectionRepository(), DemoUserCalendarRepository())

        val events = repository.observeMonth(careerId, YearMonth.from(today)).first().valueOrNull().orEmpty()

        val personal = events.filterIsInstance<CalendarEvent.UserEvent>()
        assertThat(personal.map { it.title }.toSet()).containsExactly("Studio Algoritmi", "Palestra", "Consegna tesina")
        val essay = personal.single { it.title == "Consegna tesina" }
        assertThat(essay.isAllDay).isTrue()
        assertThat(events.first { it.date == essay.date }).isEqualTo(essay)
        assertThat(personal.filter { it.date == today }.map { it.title }).containsExactly("Studio Algoritmi")
    }
}
