package it.attendance100.mybicocca.domain.model.courseselection

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** Split labels, the choices an edition offers and the trailing control of a course row. */
class CourseSplitsTest {

    private fun partition(code: String, description: String? = null, areaId: Long? = null, factor: String? = null) =
        CoursePartition(code = code, description = description, areaId = areaId, factorCode = factor)

    private fun edition(vararg partitions: CoursePartition, published: PublishedLessons? = null) =
        CourseEdition(2025, partitions.toList(), published)

    private fun course(edition: CourseEdition) = SelectableCourse(
        course = PlanCourse("E3101Q117", "RICERCA OPERATIVA", 3, 2025, "E3101Q", CourseStatus.Planned),
        editions = mapOf(edition.academicYear to edition),
    )

    @Test
    fun `labels are read from the partition description`() {
        assertThat(partition("T1", "T1 FRONTALE TURNO 1").label()).isEqualTo(SplitLabel.Stream("T1"))
        assertThat(partition("A-L", "Cognomi A-L", factor = "A1").label()).isEqualTo(SplitLabel.Surnames("A-L"))
        assertThat(partition("BER_T5", "BERGAMO--T5").label()).isEqualTo(SplitLabel.Site("Bergamo"))
        assertThat(partition("CAR_T6", "CARATE BRIANZA--T6").label()).isEqualTo(SplitLabel.Site("Carate Brianza"))
        assertThat(partition("T1GEA", "T1GEA ESER TURNO 1 GRUPPO A").label())
            .isEqualTo(SplitLabel.Group(PartitionGroupKind.Exercise, "A"))
        assertThat(partition("TUGLB", "TUGLB LAB TURNO UNICO GRUPPO B").label())
            .isEqualTo(SplitLabel.Group(PartitionGroupKind.Lab, "B"))
        assertThat(partition("TU", "TU FRONTALE TURNO UNICO").label()).isEqualTo(SplitLabel.SingleStream)
        assertThat(partition("N0", "Nessun partizionamento").label()).isEqualTo(SplitLabel.NoSplit)
    }

    @Test
    fun `a label falls back to the code`() {
        assertThat(partition("T2", "T2").label()).isEqualTo(SplitLabel.Stream("T2"))
        assertThat(partition("A-L", "A-L").label()).isEqualTo(SplitLabel.Surnames("A-L"))
        assertThat(partition("TUDID1", "TUDID1 TURNO DIDATTICO GRUPPO 1").label()).isEqualTo(SplitLabel.Code("TUDID1"))
        assertThat(partition("T1A", null).label()).isEqualTo(SplitLabel.Code("T1A"))
    }

    @Test
    fun `a course that is not split has nothing to choose`() {
        val unsplit = SplitOptions.of(edition(partition("N0")))
        assertThat(unsplit.hasChoice).isFalse()
        assertThat(course(edition(partition("N0"))).splitControl(2025, SplitChoice.None)).isEqualTo(SplitControl.Single)
        assertThat(SplitOptions.of(null).hasChoice).isFalse()
    }

    @Test
    fun `a course with no partitions has no lessons and no control`() {
        val course = course(edition())
        assertThat(course.hasLessons).isFalse()
        assertThat(course.splitControl(2025, SplitChoice.None)).isEqualTo(SplitControl.NoLessons)
    }

    @Test
    fun `two lecture streams ask for the stream, and its groups only once it is chosen`() {
        val options = SplitOptions.of(
            edition(
                partition("T1", "T1 FRONTALE TURNO 1"),
                partition("T2", "T2 FRONTALE TURNO 2"),
                partition("T1GEA"), partition("T1GEB"),
                partition("T2GEA"),
            ),
        )
        assertThat(options.streams.map { it.code }).containsExactly("T1", "T2").inOrder()
        assertThat(options.exerciseGroups(null)).isEmpty()
        assertThat(options.exerciseGroups("T1").map { it.code }).containsExactly("T1GEA", "T1GEB").inOrder()
        // One group is not a choice.
        assertThat(options.exerciseGroups("T2")).isEmpty()
        assertThat(options.labGroups("T1")).isEmpty()
    }

    @Test
    fun `a single stream with several lab groups asks for the lab group alone`() {
        val options = SplitOptions.of(edition(partition("TU"), partition("TUGLA"), partition("TUGLB"), partition("TUGEA")))
        assertThat(options.streams).isEmpty()
        assertThat(options.hasChoice).isTrue()
        assertThat(options.labGroups(null).map { it.code }).containsExactly("TUGLA", "TUGLB").inOrder()
        assertThat(options.exerciseGroups(null)).isEmpty()
    }

    @Test
    fun `only partitions with lessons are offered once the course has lessons published`() {
        // Ricerca Operativa: T1GLA has no lessons on EasyStaff.
        val partitions = arrayOf(
            partition("T1", areaId = 1), partition("T2", areaId = 2),
            partition("T1GEA", areaId = 3), partition("T1GEB", areaId = 4),
            partition("T1GLA", areaId = 5), partition("T1GLB", areaId = 6),
        )
        val published = SplitOptions.of(edition(*partitions, published = PublishedLessons(true, setOf(1L, 2L, 3L, 4L, 6L))))
        assertThat(published.labGroups("T1")).isEmpty()
        assertThat(published.exerciseGroups("T1")).hasSize(2)

        val nothingYet = SplitOptions.of(edition(*partitions, published = PublishedLessons(false, emptySet())))
        assertThat(nothingYet.labGroups("T1").map { it.code }).containsExactly("T1GLA", "T1GLB")
        val unknown = SplitOptions.of(edition(*partitions))
        assertThat(unknown.labGroups("T1")).hasSize(2)
    }

    @Test
    fun `the control reads Choose until something is chosen, then the chosen labels`() {
        val course = course(
            edition(
                partition("T1", "T1 FRONTALE TURNO 1"), partition("T2", "T2 FRONTALE TURNO 2"),
                partition("T1GEA", "T1GEA ESER TURNO 1 GRUPPO A"), partition("T1GEB", "T1GEB ESER TURNO 1 GRUPPO B"),
            ),
        )
        assertThat(course.splitControl(2025, SplitChoice.None)).isEqualTo(SplitControl.Choose)
        assertThat(course.splitControl(2025, SplitChoice(stream = "T1", exerciseGroup = "T1GEB"))).isEqualTo(
            SplitControl.Chosen(listOf(SplitLabel.Stream("T1"), SplitLabel.Group(PartitionGroupKind.Exercise, "B"))),
        )
        // A code the edition does not offer counts as not chosen.
        assertThat(course.splitControl(2025, SplitChoice(stream = "A-L"))).isEqualTo(SplitControl.Choose)
    }

    @Test
    fun `sanitize drops the parts an edition does not offer`() {
        val options = SplitOptions.of(edition(partition("T1"), partition("T2"), partition("T1GEA"), partition("T1GEB")))
        assertThat(options.sanitize(SplitChoice(stream = "T1", exerciseGroup = "T1GEA", labGroup = "T1GLA")))
            .isEqualTo(SplitChoice(stream = "T1", exerciseGroup = "T1GEA"))
        // The groups of another stream go with it.
        assertThat(options.sanitize(SplitChoice(stream = "T2", exerciseGroup = "T1GEA"))).isEqualTo(SplitChoice(stream = "T2"))
        assertThat(options.sanitize(SplitChoice(stream = "M-Z"))).isEqualTo(SplitChoice.None)
    }

    @Test
    fun `the edition shown is the current one when the course is taught this year`() {
        val past = CourseEdition(2024, listOf(partition("T1"), partition("T2")))
        val current = CourseEdition(2025, listOf(partition("N0")))
        val course = SelectableCourse(
            course = PlanCourse("E3101Q130", "FISICA", 2, 2024, "E3101Q", CourseStatus.Attended),
            editions = mapOf(2024 to past, 2025 to current),
        )
        assertThat(course.shownEdition(2025)).isEqualTo(current)
        assertThat(course.copy(editions = mapOf(2024 to past, 2025 to CourseEdition(2025, emptyList()))).shownEdition(2025))
            .isEqualTo(past)
    }
}
