package it.attendance100.mybicocca.data.courseselection

import com.google.common.truth.Truth.assertThat
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.IOException

/** Reading the subject codes out of a timetable's list view. */
class EasyStaffSubjectListTest {

    @Test
    fun `each subject code is kept once, and cells without one are left out`() {
        val body = """
            {"anno": "2026", "celle": [
              {"codice_insegnamento": "EC516079", "nome_insegnamento": "RICERCA OPERATIVA", "tipo": "Lezione"},
              {"codice_insegnamento": "EC516079", "tipo": "Lezione"},
              {"codice_insegnamento": "EC516080-GR1", "tipo": "Lezione"},
              {"codice_insegnamento": "", "tipo": "Evento"},
              {"codice_insegnamento": null},
              {"nome": "Open day"}
            ]}
        """.trimIndent()

        assertThat(EasyStaffSubjectList.parseSubjectCodes(body)).containsExactly("EC516079", "EC516080-GR1")
    }

    @Test
    fun `a timetable with no lessons lists no subject`() {
        assertThat(EasyStaffSubjectList.parseSubjectCodes("""{"celle": []}""")).isEmpty()
    }

    @Test
    fun `an answer without cells is not a timetable`() {
        assertThrows(IOException::class.java) { EasyStaffSubjectList.parseSubjectCodes("""{"error": "x"}""") }
    }
}
