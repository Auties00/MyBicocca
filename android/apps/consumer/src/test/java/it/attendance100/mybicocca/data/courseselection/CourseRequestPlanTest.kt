package it.attendance100.mybicocca.data.courseselection

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.repository.RepositoryTestFixtures
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.util.Collections

/** Which Esse3 reads the course selection plans, before any is sent. */
class CourseRequestPlanTest {

    private fun career(enrolled: Long, courseYear: Int?) =
        RepositoryTestFixtures.career(easyStaffProgramCode = "E3101Q", academicYearEnrollmentId = enrolled).copy(courseYear = courseYear)

    private fun course(code: String, programme: String?, added: Boolean = false) =
        PlanCourse(code, code, 1, 2025, programme, CourseStatus.Planned, added = added)

    @Test
    fun `the years asked ahead are the ones the student has been enrolled in`() {
        assertThat(speculativeYears(career(enrolled = 2026, courseYear = 3), currentYear = 2026))
            .containsExactly(2026, 2025, 2024).inOrder()
        assertThat(speculativeYears(career(enrolled = 2026, courseYear = 1), currentYear = 2026)).containsExactly(2026)
    }

    @Test
    fun `a career last enrolled in an earlier year still asks for the current one`() {
        assertThat(speculativeYears(career(enrolled = 2024, courseYear = 2), currentYear = 2026))
            .containsExactly(2026, 2024, 2023).inOrder()
    }

    @Test
    fun `a career that does not say where it stands asks for the current year alone`() {
        assertThat(speculativeYears(career(enrolled = 0, courseYear = null), currentYear = 2026)).containsExactly(2026)
        // An enrolment year after the current one is not a year to read.
        assertThat(speculativeYears(career(enrolled = 2030, courseYear = 2), currentYear = 2026))
            .containsExactly(2026, 2025).inOrder()
    }

    @Test
    fun `a programme is read whole once two courses belong to it`() {
        val bulk = BulkLogistics.of(
            career(2026, 3),
            listOf(course("A", "E3101Q"), course("B", "E3101Q"), course("LING", "I0302D")),
            currentYear = 2026,
        )

        assertThat(bulk.programmes).containsExactly("E3101Q")
        assertThat(bulk.covers("E3101Q", 2025)).isTrue()
        assertThat(bulk.covers("I0302D", 2025)).isFalse()
        assertThat(bulk.covers(null, 2025)).isFalse()
    }

    @Test
    fun `a year that has not come is never read whole`() {
        val bulk = BulkLogistics.of(career(2026, 1), listOf(course("A", "E3101Q"), course("B", "E3101Q")), currentYear = 2026)

        assertThat(bulk.covers("E3101Q", 2026)).isTrue()
        assertThat(bulk.covers("E3101Q", 2027)).isFalse()
        assertThat(bulk.covers("E3101Q", 0)).isFalse()
    }

    @Test
    fun `a course without a programme counts under the career's, unless it was added`() {
        val career = career(2026, 1)

        assertThat(BulkLogistics.programmeOf(career, course("A", null))).isEqualTo("E3101Q")
        assertThat(BulkLogistics.programmeOf(career, course("B", null, added = true))).isNull()
        assertThat(BulkLogistics.programmeOf(career, course("C", "F1801Q", added = true))).isEqualTo("F1801Q")
        assertThat(BulkLogistics.of(career, listOf(course("A", null), course("D", "E3101Q")), 2026).programmes)
            .containsExactly("E3101Q")
    }

    @Test
    fun `the same course asked for two years counts once`() {
        val course = course("A", "E3101Q")

        assertThat(BulkLogistics.of(career(2026, 1), listOf(course, course), 2026).programmes).isEmpty()
    }

    private suspend fun read(total: Int, starts: MutableList<Int>): List<Int> = readAllPages(100) { start ->
        starts += start
        (start until minOf(start + 100, total)).toList()
    }

    @Test
    fun `a listing that fits one page takes one request`() = runTest {
        val starts = Collections.synchronizedList(ArrayList<Int>())

        assertThat(read(total = 37, starts)).hasSize(37)
        assertThat(starts).containsExactly(0)
    }

    @Test
    fun `the pages after a full one are read together, in order`() = runTest {
        val starts = Collections.synchronizedList(ArrayList<Int>())

        val rows = read(total = 477, starts)

        assertThat(rows).isEqualTo((0 until 477).toList())
        // One page, one more, two more, then up to four: the last wave ends on a short page.
        assertThat(starts).containsExactly(0, 100, 200, 300, 400, 500, 600, 700)
    }

    @Test
    fun `a listing that ends on a full page stops at the empty one after it`() = runTest {
        val starts = Collections.synchronizedList(ArrayList<Int>())

        assertThat(read(total = 100, starts)).hasSize(100)
        assertThat(starts).containsExactly(0, 100)
    }
}
