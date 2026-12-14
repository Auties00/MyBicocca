package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarShare

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.calendar.CalendarLinkResult
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarCourse
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarLinkCodec
import org.junit.Test

class CalendarShareStateTest {

    private val csGroup = ShareCareerGroup(
        id = "700001",
        name = "Informatica",
        open = true,
        academicYear = 2025,
        programmeCode = "E3101Q",
        courses = listOf(
            ExternalCalendarCourse("E3101Q107", "Algoritmi", 2025, 2),
            ExternalCalendarCourse("SHARED001", "Calcolo", 2025, 1, programmeCode = "E3501Q"),
        ),
    )

    private val mathGroup = ShareCareerGroup(
        id = "700000",
        name = "Matematica",
        open = false,
        academicYear = 2024,
        programmeCode = "E3501Q",
        courses = listOf(
            ExternalCalendarCourse("E3501Q101", "Analisi I", 2024, 1),
            ExternalCalendarCourse("SHARED001", "Calcolo (Mat)", 2024, 1),
        ),
    )

    @Test
    fun `combining multiple careers annotates cross-career programme codes and deduplicates courses`() {
        val state = CalendarShareState(
            session = "s1",
            scope = CalendarScope.Account,
            loading = false,
            title = "Marco Rossi",
            groups = listOf(csGroup, mathGroup),
            chosen = setOf(
                ShareCourseKey("700001", "E3101Q107"),
                ShareCourseKey("700001", "SHARED001"),
                ShareCourseKey("700000", "E3501Q101"),
                ShareCourseKey("700000", "SHARED001"),
            ),
            exams = true,
        )

        val shared = checkNotNull(state.shared)
        assertThat(shared.name).isEqualTo("Marco Rossi")
        assertThat(shared.academicYear).isEqualTo(2025)
        assertThat(shared.programmeCode).isEqualTo("E3101Q")
        assertThat(shared.courses.map { it.activityCode to it.programmeCode }).containsExactly(
            "E3101Q107" to null,
            "SHARED001" to "E3501Q",
            "E3501Q101" to "E3501Q",
        ).inOrder()

        val decoded = ExternalCalendarLinkCodec.decode(checkNotNull(state.link))
        assertThat(decoded).isEqualTo(CalendarLinkResult.Decoded(shared))
    }

    @Test
    fun `choosing only secondary career uses its academic year and programme as primary`() {
        val state = CalendarShareState(
            session = "s1",
            scope = CalendarScope.Account,
            loading = false,
            title = "Marco Rossi",
            groups = listOf(csGroup, mathGroup),
            chosen = setOf(ShareCourseKey("700000", "E3501Q101")),
            exams = false,
        )

        val shared = checkNotNull(state.shared)
        assertThat(shared.academicYear).isEqualTo(2024)
        assertThat(shared.programmeCode).isEqualTo("E3501Q")
        assertThat(shared.include.exams).isFalse()
        assertThat(shared.courses.single().programmeCode).isNull()
    }

    @Test
    fun `choosing no courses produces null shared definition and link`() {
        val state = CalendarShareState(
            session = "s1",
            scope = CalendarScope.Account,
            loading = false,
            title = "Marco Rossi",
            groups = listOf(csGroup, mathGroup),
            chosen = emptySet(),
        )

        assertThat(state.shared).isNull()
        assertThat(state.link).isNull()
    }
}
