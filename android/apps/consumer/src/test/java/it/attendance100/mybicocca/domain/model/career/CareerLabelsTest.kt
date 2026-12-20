package it.attendance100.mybicocca.domain.model.career

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.elearning.course.CourseLevel
import org.junit.Test

class CareerLabelsTest {

    private fun career(
        id: Long,
        name: String = "INFORMATICA",
        year: Int = 2023,
        status: CareerStatus = CareerStatus.ACTIVE,
        type: String? = "L2",
        level: CourseLevel? = null,
    ) = Career(
        id = CareerId(id),
        enrollmentTraitId = id,
        programId = id,
        easyStaffProgramCode = null,
        academicYearEnrollmentId = 0,
        studentNumber = "914656",
        description = name,
        academicYear = year,
        status = status,
        level = level,
        courseTypeCode = type,
    )

    @Test
    fun `the short name is the programme in title case and its level`() {
        assertThat(career(1, type = "L2").shortName()).isEqualTo("Informatica L")
        assertThat(career(1, type = "L1").shortName()).isEqualTo("Informatica L")
        assertThat(career(1, type = "LM").shortName()).isEqualTo("Informatica LM")
        assertThat(career(1, name = "MEDICINA E CHIRURGIA", type = "LM6").shortName()).isEqualTo("Medicina e Chirurgia LMCU")
        assertThat(career(1, type = "LM5").shortName()).isEqualTo("Informatica LMCU")
        assertThat(career(1, type = "M1").shortName()).isEqualTo("Informatica")
    }

    @Test
    fun `a career cached without its course type falls back to its level`() {
        assertThat(career(1, type = null, level = CourseLevel.Master).shortName()).isEqualTo("Informatica LM")
        assertThat(career(1, type = null, level = null).shortName()).isEqualTo("Informatica")
    }

    @Test
    fun `two careers that would read the same get their enrolment year`() {
        val careers = listOf(career(1, year = 2020), career(2, year = 2023), career(3, type = "LM", year = 2026))
        assertThat(careers.shortNames()).containsExactly(
            CareerId(1), "Informatica L 2020",
            CareerId(2), "Informatica L 2023",
            CareerId(3), "Informatica LM",
        )
    }

    @Test
    fun `open careers come first, each group newest enrolment first`() {
        val closedOld = career(1, year = 2019, status = CareerStatus.OTHER)
        val closedNew = career(2, year = 2022, status = CareerStatus.GRADUATED)
        val openOld = career(3, year = 2023, status = CareerStatus.SUSPENDED)
        val openNew = career(4, year = 2026, status = CareerStatus.PROVISIONAL)
        assertThat(listOf(closedOld, openOld, closedNew, openNew).inDisplayOrder())
            .containsExactly(openNew, openOld, closedNew, closedOld).inOrder()
    }
}
