package it.attendance100.mybicocca.domain.model.courseselection

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.career.CareerId
import org.junit.Test
import java.time.LocalDate

/** Which courses still have their timetable to read, and how what was read joins the list. */
class CourseCatalogSplitsTest {

    private fun course(code: String, status: CourseStatus, vararg partitions: String, published: PublishedLessons? = null) =
        SelectableCourse(
            course = PlanCourse(code, code, 1, 2026, "E3101Q", status),
            editions = mapOf(
                2026 to CourseEdition(2026, partitions.mapIndexed { index, it -> CoursePartition(code = it, areaId = 100L + index) }, published),
            ),
        )

    private val catalog = CourseCatalog(
        careerId = CareerId(1L),
        currentAcademicYear = 2026,
        today = LocalDate.of(2026, 12, 3),
        courses = listOf(
            course("UNSPLIT", CourseStatus.Planned, "N0"),
            course("SPLIT", CourseStatus.Attended, "T1", "T2"),
            course("GROUPS", CourseStatus.Planned, "TU", "TUGLA", "TUGLB"),
            course("PASSED", CourseStatus.Passed, "T1", "T2"),
            course("KNOWN", CourseStatus.Planned, "T1", "T2", published = PublishedLessons(true, setOf(100L))),
        ),
    )

    @Test
    fun `an edition may be split with two streams or two groups of a kind`() {
        fun edition(vararg codes: String) = CourseEdition(2026, codes.map { CoursePartition(code = it) })

        assertThat(edition("N0").mayBeSplit).isFalse()
        assertThat(edition("TU", "TUGEA", "TUGLA").mayBeSplit).isFalse()
        assertThat(edition("T1", "T2").mayBeSplit).isTrue()
        assertThat(edition("TU", "TUGLA", "TUGLB").mayBeSplit).isTrue()
        assertThat(edition().mayBeSplit).isFalse()
    }

    @Test
    fun `only a course that may be split and is not marked yet has a timetable to read`() {
        assertThat(catalog.needsSplits("UNSPLIT")).isFalse()
        assertThat(catalog.needsSplits("SPLIT")).isTrue()
        assertThat(catalog.needsSplits("KNOWN")).isFalse()
        assertThat(catalog.needsSplits("MISSING")).isFalse()
        assertThat(catalog.copy(outline = true).needsSplits("SPLIT")).isFalse()
        assertThat(catalog.awaitingSplits(setOf("SPLIT")).needsSplits("SPLIT")).isFalse()
    }

    @Test
    fun `the timetables read first are those of the courses still to pass and of the checked ones`() {
        assertThat(catalog.splitsToLoad(checked = emptySet())).containsExactly("SPLIT", "GROUPS")
        assertThat(catalog.splitsToLoad(checked = setOf("PASSED", "UNSPLIT"))).containsExactly("SPLIT", "GROUPS", "PASSED")
    }

    @Test
    fun `what the timetables say joins the list, and the courses stop being pending`() {
        val asked = setOf("SPLIT", "GROUPS")
        val pending = catalog.awaitingSplits(asked)
        val marks = PublishedLessons(anyLessons = true, areaIds = setOf(100L))
        val loaded = catalog.copy(
            courses = catalog.courses.map { if (it.activityCode == "SPLIT") course("SPLIT", CourseStatus.Attended, "T1", "T2", published = marks) else it },
        )

        val merged = pending.withSplits(loaded, asked)

        assertThat(merged.pendingSplits).isEmpty()
        assertThat(merged.find("SPLIT")?.editions?.get(2026)?.published).isEqualTo(marks)
        // GROUPS came back unmarked: its timetable could not be read, so it stays as it was.
        assertThat(merged.find("GROUPS")).isEqualTo(catalog.find("GROUPS"))
        assertThat(merged.needsSplits("GROUPS")).isTrue()
    }

    @Test
    fun `a course listed since the timetables were asked for is kept`() {
        val added = course("ADDED", CourseStatus.Planned, "N0")
        val listed = catalog.copy(courses = catalog.courses + added).awaitingSplits(setOf("SPLIT"))

        val merged = listed.withSplits(catalog, setOf("SPLIT"))

        assertThat(merged.find("ADDED")).isEqualTo(added)
    }

    @Test
    fun `timetables that could not be read leave the list as it was`() {
        val pending = catalog.awaitingSplits(setOf("SPLIT"))

        assertThat(pending.withSplits(null, setOf("SPLIT"))).isEqualTo(catalog)
    }
}
