package it.attendance100.mybicocca.domain.model.courseselection

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** The text sent to Esse3 for a search, and how its results are ordered and filtered. */
class CourseSearchTest {

    private fun offered(code: String, name: String, programme: String = "INFORMATICA") =
        OfferedCourse(code, name, 2026, programme.take(3), programme, listOf("S1"))

    @Test
    fun `the pattern is upper case, between wildcards`() {
        assertThat(CourseSearch.pattern("basi")).isEqualTo("*BASI*")
        assertThat(CourseSearch.pattern("  Basi di Dati ")).isEqualTo("*BASI*DI*DATI*")
    }

    @Test
    fun `accents are dropped and apostrophes kept, as Esse3 spells names`() {
        assertThat(CourseSearch.pattern("attività")).isEqualTo("*ATTIVITA*")
        assertThat(CourseSearch.pattern("dell'informatica")).isEqualTo("*DELL'INFORMATICA*")
    }

    @Test
    fun `wildcards and punctuation the student types only separate words`() {
        assertThat(CourseSearch.pattern("ba*si%_dati")).isEqualTo("*BA*SI*DATI*")
        assertThat(CourseSearch.pattern("***")).isNull()
    }

    @Test
    fun `a text under three letters is not searched`() {
        assertThat(CourseSearch.pattern("")).isNull()
        assertThat(CourseSearch.pattern("ba")).isNull()
        assertThat(CourseSearch.pattern("b a")).isNull()
        assertThat(CourseSearch.pattern("a b c")).isEqualTo("*A*B*C*")
    }

    @Test
    fun `names starting with the text come first, then by name and programme`() {
        val ranked = CourseSearch.ranked(
            listOf(
                offered("C", "COMPLEMENTI DI BASI DI DATI"),
                offered("B2", "BASI DI DATI", "STATISTICA"),
                offered("B1", "BASI DI DATI", "INFORMATICA"),
                offered("A", "BASI DEL MOVIMENTO"),
            ),
            "basi",
        )
        assertThat(ranked.map { it.activityCode }).containsExactly("A", "B1", "B2", "C").inOrder()
    }

    @Test
    fun `courses already listed are left out of a result`() {
        val result = CourseSearchResult(listOf(offered("A", "ALFA"), offered("B", "BETA")), truncated = true)
        assertThat(result.without(setOf("A"))).isEqualTo(CourseSearchResult(listOf(offered("B", "BETA")), truncated = true))
    }

    @Test
    fun `an offered course is added to the year it was searched in`() {
        assertThat(offered("A", "ALFA").toAdded()).isEqualTo(AddedCourse("A", "ALFA", 2026, "INF", "INFORMATICA"))
    }
}
