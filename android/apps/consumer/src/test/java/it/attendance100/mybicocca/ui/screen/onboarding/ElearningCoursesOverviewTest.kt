package it.attendance100.mybicocca.ui.screen.onboarding

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.ElearningEnrolment
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.MoodleSpaceRole
import org.junit.Test

class ElearningCoursesOverviewTest {

    private fun space(
        id: Int,
        role: MoodleSpaceRole = MoodleSpaceRole.Base,
        enrolment: ElearningEnrolment = ElearningEnrolment.Open,
        variant: String? = null,
        studentsOwn: Boolean = false,
        host: Boolean = false,
    ) = ElearningSpace(
        courseId = id,
        shortName = "2627-1-C$id",
        name = "Space $id",
        role = role,
        variant = variant,
        studentsOwn = studentsOwn,
        host = host,
        enrolment = enrolment,
        url = "",
    )

    private fun stateOf(vararg courses: CourseElearningSpaces) = ElearningCoursesStepState(courses = courses.toList())

    @Test
    fun `there is no overview until the spaces are known`() {
        assertThat(ElearningCoursesStepState(loading = true).overview()).isNull()
    }

    @Test
    fun `the student's stream is theirs and the other streams are not`() {
        val base = space(1)
        val own = space(2, MoodleSpaceRole.Variant, variant = "T1", studentsOwn = true)
        val other = space(3, MoodleSpaceRole.Variant, variant = "T2")

        val group = stateOf(CourseElearningSpaces("A", "A", listOf(other, own, base))).overview()!!.groups.single()

        assertThat(group.own.map { it.space }).containsExactly(base, own).inOrder()
        assertThat(group.others.map { it.space }).containsExactly(other)
        assertThat(group.own.map { it.toFollow }).containsExactly(false, true).inOrder()
    }

    @Test
    fun `the host of a shared course comes first and is the one to follow`() {
        val shell = space(1)
        val host = space(2, host = true)
        val hostOtherStream = space(3, MoodleSpaceRole.Variant, variant = "T2", host = true)

        val group = stateOf(CourseElearningSpaces("A", "A", listOf(shell, host, hostOtherStream))).overview()!!.groups.single()

        assertThat(group.own.map { it.space }).containsExactly(host, shell).inOrder()
        assertThat(group.own.first().toFollow).isTrue()
        assertThat(group.others.single().toFollow).isFalse()
    }

    @Test
    fun `a space shows the subscription in flight and the one that failed`() {
        val enrolled = space(1, enrolment = ElearningEnrolment.Enrolled)
        val busy = space(2)
        val failed = space(3)
        val open = space(4)
        val closed = space(5, enrolment = ElearningEnrolment.Closed)
        val state = stateOf(CourseElearningSpaces("A", "A", listOf(enrolled, busy, failed, open, closed)))
            .copy(subscribing = setOf(2), failed = setOf(3))

        assertThat(state.overview()!!.groups.single().own.map { it.status }).containsExactly(
            ElearningSpaceStatus.Enrolled,
            ElearningSpaceStatus.Subscribing,
            ElearningSpaceStatus.Failed,
            ElearningSpaceStatus.Open,
            ElearningSpaceStatus.Closed,
        ).inOrder()
    }

    @Test
    fun `the counts are of the student's own spaces, a shared host counted once`() {
        val host = space(9, host = true)
        val overview = stateOf(
            CourseElearningSpaces("A", "A", listOf(space(1, enrolment = ElearningEnrolment.Enrolled), host)),
            CourseElearningSpaces("B", "B", listOf(space(2, enrolment = ElearningEnrolment.Closed), host)),
            CourseElearningSpaces("C", "C", listOf(space(3, MoodleSpaceRole.Variant, variant = "T2"))),
            CourseElearningSpaces("D", "D", emptyList()),
        ).overview()!!

        assertThat(overview.groups).hasSize(4)
        assertThat(overview.ownTotal).isEqualTo(3)
        assertThat(overview.ownEnrolled).isEqualTo(1)
        assertThat(overview.ownOpen).isEqualTo(1)
    }
}
