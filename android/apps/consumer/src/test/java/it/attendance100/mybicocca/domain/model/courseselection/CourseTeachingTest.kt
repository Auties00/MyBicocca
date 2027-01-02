package it.attendance100.mybicocca.domain.model.courseselection

import com.google.common.truth.Truth.assertThat
import org.junit.Test

class CourseTeachingTest {

    private fun partition(code: String, period: String, vararg lecturers: Lecturer) =
        CoursePartition(code = code, periodCode = period, lecturers = lecturers.toList())

    private val edition = CourseEdition(
        academicYear = 2026,
        partitions = listOf(
            partition("T1", "S1", Lecturer("Ada Rossi", 16f), Lecturer("Bruno Verdi", 32f)),
            partition("T2", "S1", Lecturer("Carla Neri", 48f)),
            partition("T1GEA", "S1", Lecturer("Dino Gialli", 60f, lecture = false)),
            partition("T2GEA", "S2", Lecturer("Carla Neri", 10f, lecture = false)),
        ),
    )

    @Test
    fun `lecturers of lectures come first, by hours, then the others`() {
        assertThat(edition.teaching().lecturers)
            .containsExactly("Carla Neri", "Bruno Verdi", "Ada Rossi", "Dino Gialli").inOrder()
    }

    @Test
    fun `a chosen stream leaves out the other streams' partitions`() {
        val teaching = edition.teaching(SplitChoice(stream = "T1"))
        assertThat(teaching.lecturers).containsExactly("Bruno Verdi", "Ada Rossi", "Dino Gialli").inOrder()
        assertThat(teaching.periodCodes).containsExactly("S1")
    }

    @Test
    fun `the periods of every followed partition are listed in order`() {
        assertThat(edition.teaching().periodCodes).containsExactly("S1", "S2").inOrder()
    }

    @Test
    fun `a split the edition does not offer narrows nothing`() {
        assertThat(edition.teaching(SplitChoice(stream = "T9")).lecturers).hasSize(4)
    }
}
