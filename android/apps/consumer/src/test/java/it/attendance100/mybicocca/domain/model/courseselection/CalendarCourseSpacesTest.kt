package it.attendance100.mybicocca.domain.model.courseselection

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import org.junit.Test
import java.time.LocalDate

/** A calendar event's e-learning courses, resolved among the enrolled ones. */
class CalendarCourseSpacesTest {

    private fun enrolled(id: Int, idNumber: String, hidden: Boolean = false) = EnrolledCourse(
        id = CourseId(id),
        shortName = idNumber,
        fullName = idNumber,
        displayName = idNumber,
        idNumber = idNumber,
        summary = null,
        courseImageUrl = null,
        format = null,
        language = null,
        categoryId = null,
        progress = null,
        completed = false,
        completionEnabled = false,
        startDate = null,
        endDate = null,
        lastAccessDate = null,
        isFavourite = false,
        hidden = hidden,
    )

    private val december2026 = LocalDate.of(2026, 12, 3)

    private fun List<CalendarCourseSpace>.ids() = map { it.course.id.value }

    @Test
    fun `an event opens the space of its own academic year`() {
        val spaces = CalendarCourseSpaces(
            enrolled = listOf(enrolled(1, "2526-2-E3101Q130"), enrolled(2, "2627-2-E3101Q130")),
            selection = null,
            editions = emptyMap(),
        )
        assertThat(spaces.spacesFor("E3101Q130", december2026).ids()).containsExactly(2)
        assertThat(spaces.spacesFor("E3101Q130", LocalDate.of(2026, 3, 1)).ids()).containsExactly(1)
    }

    @Test
    fun `an exam of a course followed earlier falls back to the latest earlier edition`() {
        val spaces = CalendarCourseSpaces(
            enrolled = listOf(enrolled(1, "2425-2-E3101Q130"), enrolled(2, "2526-2-E3101Q130")),
            selection = null,
            editions = emptyMap(),
        )
        assertThat(spaces.spacesFor("E3101Q130", december2026).ids()).containsExactly(2)
        assertThat(spaces.spacesFor("E3101Q999", december2026)).isEmpty()
    }

    @Test
    fun `another course whose short name contains the code is not opened`() {
        val spaces = CalendarCourseSpaces(listOf(enrolled(1, "2627-3-E3303M021-E3303M024M")), null, emptyMap())
        assertThat(spaces.spacesFor("E3303M024", december2026)).isEmpty()
    }

    @Test
    fun `the chosen stream leaves the other streams out`() {
        val enrolled = listOf(
            enrolled(1, "2627-2-E3101Q130"),
            enrolled(2, "2627-2-E3101Q130-T1"),
            enrolled(3, "2627-2-E3101Q130-T2"),
        )
        val chosen = CalendarCourseSpaces(
            enrolled = enrolled,
            selection = CourseSelection(listOf(SelectedCourse("E3101Q130", SplitChoice(stream = "T1")))),
            editions = emptyMap(),
        )
        assertThat(chosen.spacesFor("E3101Q130", december2026).ids()).containsExactly(2, 1).inOrder()
        // With no stream chosen every space is offered, the base first.
        val undecided = CalendarCourseSpaces(enrolled, null, emptyMap())
        assertThat(undecided.spacesFor("E3101Q130", december2026).ids()).containsExactly(1, 2, 3).inOrder()
    }

    @Test
    fun `a shared course opens its host's space first`() {
        val edition = CourseEdition(
            academicYear = 2026,
            partitions = listOf(
                CoursePartition(
                    code = "N0",
                    units = listOf(
                        TeachingUnit("ESM02Q005", "ESM02Q005M", master = true),
                        TeachingUnit("E3101Q142", "E3101Q142M", master = false),
                    ),
                ),
            ),
        )
        val enrolled = listOf(enrolled(1, "2627-2-E3101Q142"), enrolled(2, "2627-1-ESM02Q005"))
        val spaces = CalendarCourseSpaces(
            enrolled = enrolled,
            selection = null,
            editions = mapOf(CourseEditionKey("E3101Q142", 2026) to edition),
        ).spacesFor("E3101Q142", december2026)
        assertThat(spaces.ids()).containsExactly(2, 1).inOrder()
        assertThat(spaces.first().host).isTrue()
        // Without the edition the host is unknown: the course's own space still opens.
        val unknown = CalendarCourseSpaces(enrolled, null, emptyMap())
        assertThat(unknown.spacesFor("E3101Q142", december2026).ids()).containsExactly(1)
    }

    @Test
    fun `modules are told from variants by the edition's own units`() {
        val edition = CourseEdition(
            academicYear = 2026,
            partitions = listOf(
                CoursePartition(code = "N0", units = listOf(TeachingUnit("F1802Q151", "F1802Q15101", master = true))),
            ),
        )
        val spaces = CalendarCourseSpaces(
            enrolled = listOf(enrolled(1, "2627-1-F1802Q151-F1802Q15101"), enrolled(2, "2627-1-F1802Q151", hidden = true)),
            selection = null,
            editions = mapOf(CourseEditionKey("F1802Q151", 2026) to edition),
        ).spacesFor("F1802Q151", december2026)
        assertThat(spaces.first().role).isEqualTo(MoodleSpaceRole.Module)
        // A course the student hid on e-learning goes last.
        assertThat(spaces.ids()).containsExactly(1, 2).inOrder()
    }
}
