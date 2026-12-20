package it.attendance100.mybicocca.domain.model.courseselection

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** The Moodle family of a course, by exact short name. */
class MoodleSpacesTest {

    private fun family(
        names: List<String>,
        year: Int,
        code: String,
        courseYear: Int? = null,
        units: Set<String> = emptySet(),
        stream: String? = null,
    ) = MoodleSpaces.family(names, { it }, year, code, courseYear, units, stream)

    @Test
    fun `the base space has nothing after the course code`() {
        val spaces = family(listOf("2627-3-E3101Q128", "2526-3-E3101Q128"), 2026, "E3101Q128")
        assertThat(spaces.map { it.shortName }).containsExactly("2627-3-E3101Q128")
        assertThat(spaces.single().role).isEqualTo(MoodleSpaceRole.Base)
        assertThat(spaces.single().courseYear).isEqualTo(3)
        assertThat(spaces.single().belongsToStudent).isTrue()
    }

    @Test
    fun `a suffix that is one of the course's own units is a module`() {
        val spaces = family(
            names = listOf("2627-1-F1802Q151-F1802Q15101", "2627-1-F1802Q151-F1802Q15102", "2627-1-F1802Q151"),
            year = 2026,
            code = "F1802Q151",
            units = setOf("F1802Q15101", "F1802Q15102"),
        )
        assertThat(spaces.map { it.role })
            .containsExactly(MoodleSpaceRole.Base, MoodleSpaceRole.Module, MoodleSpaceRole.Module).inOrder()
        assertThat(spaces[1].unitCode).isEqualTo("F1802Q15101")
        assertThat(spaces[1].variant).isNull()
    }

    @Test
    fun `any other suffix is a variant, marked only when it is the chosen stream`() {
        val names = listOf("2425-2-E3101Q103-T1", "2425-2-E3101Q103-T2", "2425-2-E3101Q103-AL", "2425-2-E3101Q103")
        val spaces = family(names, 2024, "E3101Q103", stream = "T1")
        val t1 = spaces.first { it.shortName.endsWith("-T1") }
        assertThat(t1.role).isEqualTo(MoodleSpaceRole.Variant)
        assertThat(t1.variant).isEqualTo("T1")
        assertThat(t1.studentsOwn).isTrue()
        assertThat(spaces.first { it.shortName.endsWith("-T2") }.studentsOwn).isFalse()
        assertThat(spaces.first { it.shortName.endsWith("-T2") }.belongsToStudent).isFalse()
    }

    @Test
    fun `suffixes that are not a stream code are never mapped to one`() {
        // A-L cannot be told from AL: the space is listed, unmarked.
        val spaces = family(listOf("2425-2-E3101Q103-AL", "2425-2-E3101Q103-TA"), 2024, "E3101Q103", stream = "A-L")
        assertThat(spaces).hasSize(2)
        assertThat(spaces.none { it.studentsOwn }).isTrue()
    }

    @Test
    fun `a course code inside another short name does not match`() {
        // 2627-3-E3303M021-E3303M024M contains E3303M024 and is another course.
        val names = listOf("2627-3-E3303M021-E3303M024M", "2627-3-E3303M0245", "X2627-3-E3303M024", "2627-3-E3303M024")
        val spaces = family(names, 2026, "E3303M024")
        assertThat(spaces.map { it.shortName }).containsExactly("2627-3-E3303M024")
        assertThat(family(listOf("2627-3-E3303M021-E3303M024M"), 2026, "E3303M024")).isEmpty()
    }

    @Test
    fun `the family is of one academic year`() {
        assertThat(family(listOf("2425-2-E3101Q130", "2526-2-E3101Q130"), 2025, "E3101Q130").map { it.shortName })
            .containsExactly("2526-2-E3101Q130")
        assertThat(MoodleSpaces.pattern(2099, "X").pattern).startsWith("^9900-")
    }

    @Test
    fun `the course's own year of course wins when the family exists under several`() {
        val names = listOf("2627-1-E3101Q142", "2627-2-E3101Q142", "2627-2-E3101Q142-T1")
        assertThat(family(names, 2026, "E3101Q142", courseYear = 2).map { it.shortName })
            .containsExactly("2627-2-E3101Q142", "2627-2-E3101Q142-T1").inOrder()
        // A year the family does not have, or none as for a host course, keeps every number.
        assertThat(family(names, 2026, "E3101Q142", courseYear = 3)).hasSize(3)
        assertThat(family(names, 2026, "E3101Q142", courseYear = null)).hasSize(3)
    }

    @Test
    fun `a module of a stream is a variant that names both`() {
        val space = family(
            names = listOf("2627-1-F1802Q151-F1802Q15101-T2"),
            year = 2026,
            code = "F1802Q151",
            units = setOf("F1802Q15101"),
            stream = "T2",
        ).single()
        assertThat(space.role).isEqualTo(MoodleSpaceRole.Variant)
        assertThat(space.unitCode).isEqualTo("F1802Q15101")
        assertThat(space.variant).isEqualTo("T2")
        assertThat(space.studentsOwn).isTrue()
    }

    @Test
    fun `academic years are written as Moodle and students write them`() {
        assertThat(moodleYearTag(2026)).isEqualTo("2627")
        assertThat(moodleYearTag(2024)).isEqualTo("2425")
        assertThat(academicYearLabel(2024)).isEqualTo("2024/25")
    }
}
