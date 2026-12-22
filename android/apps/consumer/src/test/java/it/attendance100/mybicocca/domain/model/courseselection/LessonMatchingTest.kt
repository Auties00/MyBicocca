package it.attendance100.mybicocca.domain.model.courseselection

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** The two keys that tie EasyStaff cells to a course, and the split filter. */
class LessonMatchingTest {

    private val lecture1 = CoursePartition(code = "T1", areaId = 498586L, units = listOf(unit("E3101Q130M")))
    private val lecture2 = CoursePartition(code = "T2", areaId = 498587L, units = listOf(unit("E3101Q130M")))
    private val exerciseA = CoursePartition(code = "T1GEA", areaId = 509287L)
    private val exerciseB = CoursePartition(code = "T1GEB", areaId = 509288L)
    private val lab = CoursePartition(code = "T1GLA", areaId = 499730L)
    private val keys = LessonKeys("E3101Q130", listOf(lecture1, lecture2, exerciseA, exerciseB, lab))

    private fun unit(code: String) = TeachingUnit(activityCode = "E3101Q130", unitCode = code, master = true)

    @Test
    fun `a subject code names its uGovArId, with or without a suffix`() {
        assertThat(easyStaffAreaId("EC498586")).isEqualTo(498586L)
        assertThat(easyStaffAreaId("EC509287-GR1")).isEqualTo(509287L)
        assertThat(easyStaffAreaId("EC499730_2")).isEqualTo(499730L)
        assertThat(easyStaffAreaId("EC499730")).isEqualTo(499730L)
        assertThat(easyStaffAreaId("E3101Q130")).isNull()
        assertThat(easyStaffAreaId("EC498586-XX")).isNull()
        assertThat(easyStaffAreaId("XEC498586")).isNull()
    }

    @Test
    fun `key A matches a cell to its partition`() {
        assertThat(keys.partitionOf("EC498586")).isEqualTo(lecture1)
        assertThat(keys.partitionOf("EC509287-GR1")).isEqualTo(exerciseA)
        assertThat(keys.matches("EC509287-GR1", generalCode = null)).isTrue()
        assertThat(keys.matches("EC111111", generalCode = null)).isFalse()
    }

    @Test
    fun `key B matches by the course code or a unit code of its partitions`() {
        // 2025-26 timetables carry the adCod, 2024-25 ones the udCod.
        assertThat(keys.matches("EC499999", generalCode = "E3101Q130")).isTrue()
        assertThat(keys.matches("EC499999", generalCode = "E3101Q130M")).isTrue()
        assertThat(keys.matches("EC499999", generalCode = "E3101Q131")).isFalse()
        assertThat(keys.partitionOf("EC499999")).isNull()
    }

    @Test
    fun `key B never matches by substring`() {
        assertThat(keys.matches("EC1", generalCode = "E3101Q13")).isFalse()
        assertThat(keys.matches("EC1", generalCode = "E3101Q1301")).isFalse()
    }

    @Test
    fun `with no split chosen every lesson is kept`() {
        listOf("EC498586", "EC498587", "EC509287-GR1", "EC509288", "EC499730").forEach { code ->
            assertThat(keys.keeps(code, null, SplitChoice.None)).isTrue()
        }
    }

    @Test
    fun `a chosen stream keeps its lectures and groups and drops the other stream`() {
        val split = SplitChoice(stream = "T1")
        assertThat(keys.keeps("EC498586", null, split)).isTrue()
        assertThat(keys.keeps("EC498587", null, split)).isFalse()
        assertThat(keys.keeps("EC509287-GR1", null, split)).isTrue()
        assertThat(keys.keeps("EC509288", null, split)).isTrue()
        assertThat(keys.keeps("EC499730", null, split)).isTrue()
    }

    @Test
    fun `a chosen group keeps only that group of its kind`() {
        val split = SplitChoice(stream = "T1", exerciseGroup = "T1GEA")
        assertThat(keys.keeps("EC509287-GR1", null, split)).isTrue()
        assertThat(keys.keeps("EC509288", null, split)).isFalse()
        // The lab is another kind: nothing was chosen for it.
        assertThat(keys.keeps("EC499730", null, split)).isTrue()
        assertThat(keys.keeps("EC499730", null, split.copy(labGroup = "T1GLB"))).isFalse()
    }

    @Test
    fun `a lesson matched by key B alone is always kept`() {
        val split = SplitChoice(stream = "T2", exerciseGroup = "T2GEA", labGroup = "T2GLA")
        assertThat(keys.keeps("EC499999", "E3101Q130", split)).isTrue()
    }

    @Test
    fun `lessons of N0 and TU partitions are kept whatever the stream`() {
        val split = SplitChoice(stream = "T1")
        assertThat(split.keeps(CoursePartition(code = "N0"))).isTrue()
        assertThat(split.keeps(CoursePartition(code = "TU"))).isTrue()
        assertThat(split.keeps(CoursePartition(code = "TUGLB"))).isTrue()
        assertThat(split.keeps(CoursePartition(code = "T2GLB"))).isFalse()
        assertThat(split.copy(labGroup = "TUGLA").keeps(CoursePartition(code = "TUGLB"))).isFalse()
    }

    @Test
    fun `a cell of another course is never kept`() {
        assertThat(keys.keeps("EC111111", "E3101Q999", SplitChoice.None)).isFalse()
    }

    @Test
    fun `published lessons name the partitions that have cells`() {
        val published = publishedLessons(
            activityCode = "E3101Q130",
            partitions = listOf(lecture1, lecture2, exerciseA, lab),
            cells = sequenceOf("EC498586" to "E3101Q130", "EC509287-GR1" to null, "EC499999" to "E3101Q130", "EC1" to "OTHER"),
        )
        assertThat(published.anyLessons).isTrue()
        assertThat(published.areaIds).containsExactly(498586L, 509287L)

        val none = publishedLessons("E3101Q130", listOf(lecture1), sequenceOf("EC1" to "OTHER"))
        assertThat(none.anyLessons).isFalse()
        assertThat(none.areaIds).isEmpty()
    }
}
