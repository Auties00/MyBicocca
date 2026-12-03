package it.attendance100.mybicocca.domain.model.courseselection

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.career.CareerId
import org.junit.Test
import java.time.LocalDate
import java.time.YearMonth

/** The academic year, the default selection and the draft the screens edit. */
class CourseSelectionDefaultsTest {

    private val today = LocalDate.of(2026, 12, 3)
    private val current = 2026

    private fun partition(code: String, start: LocalDate?, period: String? = "S1") =
        CoursePartition(code = code, start = start, periodCode = period)

    private fun course(
        code: String,
        offerYear: Int,
        status: CourseStatus,
        editions: Map<Int, List<CoursePartition>>,
        year: Int = 1,
        name: String = code,
        own: Map<Int, List<String>> = emptyMap(),
    ) = SelectableCourse(
        course = PlanCourse(code, name, year, offerYear, "E3101Q", status),
        editions = editions.mapValues { CourseEdition(it.key, it.value) },
        ownPartitionCodes = own,
    )

    private val started = listOf(partition("N0", LocalDate.of(2026, 10, 1)))
    private val startedLastYear = listOf(partition("N0", LocalDate.of(2025, 10, 1)))
    private val nextSemester = listOf(partition("N0", LocalDate.of(2027, 3, 1), period = "S2"))

    @Test
    fun `the academic year starts in September`() {
        assertThat(academicYearOf(LocalDate.of(2026, 8, 31))).isEqualTo(2025)
        assertThat(academicYearOf(LocalDate.of(2026, 9, 1))).isEqualTo(2026)
        assertThat(academicYearOf(LocalDate.of(2027, 1, 15))).isEqualTo(2026)
        assertThat(academicYearOf(YearMonth.of(2027, 6))).isEqualTo(2026)
        assertThat(academicYearOf(YearMonth.of(2026, 10))).isEqualTo(2026)
    }

    @Test
    fun `a passed course is never checked`() {
        val passed = course("A", 2025, CourseStatus.Passed, mapOf(2025 to startedLastYear))
        assertThat(passed.isSelectedByDefault(current, today)).isFalse()
    }

    @Test
    fun `a course with no partitions in any edition is never checked`() {
        val exam = course("A", 2025, CourseStatus.Planned, mapOf(2025 to emptyList(), 2026 to emptyList()))
        assertThat(exam.hasLessons).isFalse()
        assertThat(exam.isSelectedByDefault(current, today)).isFalse()
    }

    @Test
    fun `an overdue course of an earlier year is checked`() {
        val overdue = course("A", 2025, CourseStatus.Attended, mapOf(2025 to startedLastYear, 2026 to nextSemester))
        assertThat(overdue.isSelectedByDefault(current, today)).isTrue()
    }

    @Test
    fun `a course of this year is checked once a partition has started or starts within two weeks`() {
        fun thisYear(partitions: List<CoursePartition>) =
            course("A", 2026, CourseStatus.Planned, mapOf(2026 to partitions)).isSelectedByDefault(current, today)

        assertThat(thisYear(started)).isTrue()
        assertThat(thisYear(listOf(partition("N0", today.plusDays(14))))).isTrue()
        assertThat(thisYear(listOf(partition("N0", today.plusDays(15))))).isFalse()
        assertThat(thisYear(nextSemester)).isFalse()
    }

    @Test
    fun `a semester of this year that is already over still counts`() {
        val over = listOf(CoursePartition(code = "N0", start = LocalDate.of(2026, 10, 1), end = LocalDate.of(2026, 11, 20)))
        assertThat(course("A", 2026, CourseStatus.Attended, mapOf(2026 to over)).isSelectedByDefault(current, today)).isTrue()
    }

    @Test
    fun `a course of a later year is not checked`() {
        val later = course("A", 2027, CourseStatus.NotStarted, mapOf(2026 to started))
        assertThat(later.isSelectedByDefault(current, today)).isFalse()
    }

    @Test
    fun `a partition without dates has not started`() {
        val undated = course("A", 2026, CourseStatus.Planned, mapOf(2026 to listOf(partition("N0", null))))
        assertThat(undated.isSelectedByDefault(current, today)).isFalse()
    }

    private val catalog = CourseCatalog(
        careerId = CareerId(1L),
        currentAcademicYear = current,
        today = today,
        courses = listOf(
            course("PASSED", 2025, CourseStatus.Passed, mapOf(2025 to startedLastYear), year = 1, name = "Zeta"),
            course("OVERDUE", 2025, CourseStatus.Attended, mapOf(2025 to startedLastYear), year = 1, name = "Alfa"),
            course(
                code = "SPLIT",
                offerYear = 2026,
                status = CourseStatus.Planned,
                editions = mapOf(
                    2026 to listOf(partition("T1", LocalDate.of(2026, 10, 1)), partition("T2", LocalDate.of(2026, 10, 1))),
                ),
                year = 2,
                name = "Beta",
                own = mapOf(2026 to listOf("T2")),
            ),
            course("SECOND", 2026, CourseStatus.Planned, mapOf(2026 to nextSemester), year = 2, name = "Alfa"),
            course("THESIS", 2026, CourseStatus.NotStarted, mapOf(2026 to emptyList()), year = 2, name = "Aaa"),
        ),
    )

    @Test
    fun `the default selection has no split chosen`() {
        assertThat(catalog.defaultSelection()).isEqualTo(
            CourseSelection(listOf(SelectedCourse("OVERDUE"), SelectedCourse("SPLIT"))),
        )
    }

    @Test
    fun `a split Esse3 names is preselected where the student chooses`() {
        assertThat(catalog.defaultSelection(withPresetSplits = true).find("SPLIT")?.split)
            .isEqualTo(SplitChoice(stream = "T2"))
        // Esse3 naming the only partition of an unsplit course is not a choice.
        val unsplit = course("N", 2026, CourseStatus.Planned, mapOf(2026 to started), own = mapOf(2026 to listOf("N0")))
        assertThat(unsplit.presetSplit(current)).isEqualTo(SplitChoice.None)
    }

    @Test
    fun `years are ordered, and courses within a year by teaching period and then name`() {
        val years = catalog.years
        assertThat(years.map { it.courseYear }).containsExactly(1, 2).inOrder()
        assertThat(years[0].academicYear).isEqualTo(2025)
        assertThat(years[0].courses.map { it.activityCode }).containsExactly("OVERDUE", "PASSED").inOrder()
        // First semester, then second, then the course with no lessons.
        assertThat(years[1].courses.map { it.activityCode }).containsExactly("SPLIT", "SECOND", "THESIS").inOrder()
    }

    @Test
    fun `the draft saves the checked courses in catalog order with the splits the edition offers`() {
        val draft = CourseSelectionDraft.defaultOf(catalog)
            .toggle("SECOND")
            .toggle("OVERDUE")
            .withSplit("SPLIT", SplitChoice(stream = "T1", labGroup = "T1GLA"))
            .withSplit("SECOND", SplitChoice(stream = "T1"))
        assertThat(draft.toSelection(catalog)).isEqualTo(
            CourseSelection(listOf(SelectedCourse("SPLIT", SplitChoice(stream = "T1")), SelectedCourse("SECOND"))),
        )
    }

    @Test
    fun `a draft made of a saved selection saves back the same`() {
        val saved = CourseSelection(listOf(SelectedCourse("OVERDUE"), SelectedCourse("SPLIT", SplitChoice(stream = "T2"))))
        assertThat(CourseSelectionDraft.of(saved).toSelection(catalog)).isEqualTo(saved)
        // Unchecking keeps the split for when the course is checked again.
        val toggled = CourseSelectionDraft.of(saved).toggle("SPLIT")
        assertThat(toggled.toSelection(catalog).activityCodes).containsExactly("OVERDUE")
        assertThat(toggled.toggle("SPLIT").toSelection(catalog)).isEqualTo(saved)
    }

    @Test
    fun `a checked course the catalog does not list is kept`() {
        val saved = CourseSelection(listOf(SelectedCourse("GONE", SplitChoice(stream = "T1"))))
        assertThat(CourseSelectionDraft.of(saved).toSelection(catalog)).isEqualTo(saved)
        assertThat(CourseSelectionDraft.of(saved).toSelection(null)).isEqualTo(saved)
    }
}
