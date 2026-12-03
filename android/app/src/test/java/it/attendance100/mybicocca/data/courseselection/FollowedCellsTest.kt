package it.attendance100.mybicocca.data.courseselection

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.remote.easystaff.dto.EasyStaffScheduleCell
import it.attendance100.mybicocca.data.remote.easystaff.dto.EasyStaffScheduleCellType
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.LessonKeys
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import org.junit.Test

class FollowedCellsTest {

    private val partitions = listOf(
        CoursePartition(code = "T1", areaId = 10L),
        CoursePartition(code = "T2", areaId = 20L),
        CoursePartition(code = "T1GEA", areaId = 11L),
        CoursePartition(code = "T1GEB", areaId = 12L),
        CoursePartition(code = "T2GEA", areaId = 21L),
        CoursePartition(code = "T2GEB", areaId = 22L),
    )
    private val keys = LessonKeys("E3101Q132", partitions)

    private fun cell(id: String, areaId: Long) =
        EasyStaffScheduleCell(type = EasyStaffScheduleCellType.Lesson, id = id, subjectCode = "EC$areaId")

    /** One exercise session held for four groups at once, as a week and a whole year list it. */
    private val weekOrder = listOf(cell("1253035", 22L), cell("1253035", 12L), cell("1253035", 21L), cell("1253035", 11L))
    private val yearOrder = weekOrder.reversed()

    @Test
    fun `a joint session shows once, whichever of its groups the student chose`() {
        val split = SplitChoice(stream = "T1", exerciseGroup = "T1GEA")
        listOf(weekOrder, yearOrder).forEach { cells ->
            assertThat(followedCells(cells, keys, split).map { it.subjectCode }).containsExactly("EC11")
        }
    }

    @Test
    fun `with no split chosen it reads as its first partition by code, in any order of the answer`() {
        listOf(weekOrder, yearOrder).forEach { cells ->
            assertThat(followedCells(cells, keys, SplitChoice.None).map { it.subjectCode }).containsExactly("EC11")
        }
    }

    @Test
    fun `a session of other groups only stays hidden`() {
        val others = listOf(cell("7", 22L), cell("7", 21L))
        assertThat(followedCells(others, keys, SplitChoice(stream = "T1", exerciseGroup = "T1GEA"))).isEmpty()
    }

    @Test
    fun `separate events are all kept, and cells without an id dropped`() {
        val cells = listOf(cell("1", 10L), cell("2", 10L), EasyStaffScheduleCell(type = EasyStaffScheduleCellType.Lesson, subjectCode = "EC10"))
        assertThat(followedCells(cells, keys, SplitChoice.None).map { it.id }).containsExactly("1", "2").inOrder()
    }
}
