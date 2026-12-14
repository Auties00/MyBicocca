package it.attendance100.mybicocca.data.esse3public

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.Serializable
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

/** The public exam page's parser against `esse3-public/`, the pages and values the web parser is held to too. */
class PublicExamPageParserFixtureTest {

    @Serializable
    private data class Option(val id: Long, val code: String, val name: String)

    @Serializable
    private data class Departments(val departments: List<Option>)

    @Serializable
    private data class Exam(
        val code: String,
        val name: String,
        val enrolFrom: String?,
        val enrolTo: String?,
        val date: String,
        val time: String?,
        val type: String?,
        val teachers: List<String>,
        val enrolled: Int?,
        val adId: Long,
        val cdsId: Long,
        val appId: Long,
        val appLogId: Long,
    )

    @Serializable
    private data class Listing(val programmes: List<Option>, val exams: List<Exam>)

    private fun Option.toDomain() = PublicListingOption(id, code, name)

    private fun Exam.toDomain() = PublicExamRow(
        code = code,
        name = name,
        enrolFrom = enrolFrom?.let(LocalDate::parse),
        enrolTo = enrolTo?.let(LocalDate::parse),
        date = LocalDate.parse(date),
        time = time?.let(LocalTime::parse),
        type = type,
        teachers = teachers,
        enrolled = enrolled,
        adId = adId,
        cdsId = cdsId,
        appId = appId,
        appLogId = appLogId,
    )

    @Test
    fun `the departments are the page's FAC_ID options`() {
        val expected = Fixtures.decode<Departments>("$DIR/departments.json").departments.map { it.toDomain() }
        val parsed = PublicExamPageParser.departments(Fixtures.bytes("$DIR/departments.html").toString(Charsets.UTF_8))
        assertThat(parsed).isEqualTo(expected)
    }

    @Test
    fun `each listing gives its programmes and its calls, row by row`() {
        for (name in listOf("listing-E3101Q", "listing-E4102B")) {
            val expected = Fixtures.decode<Listing>("$DIR/$name.json")
            val parsed = PublicExamPageParser.listing(Fixtures.bytes("$DIR/$name.html").toString(Charsets.UTF_8))
            assertWithMessage(name).that(parsed.programmes).isEqualTo(expected.programmes.map { it.toDomain() })
            assertWithMessage(name).that(parsed.exams.size).isEqualTo(expected.exams.size)
            parsed.exams.zip(expected.exams.map { it.toDomain() }).forEachIndexed { index, (actual, wanted) ->
                assertWithMessage("$name row $index").that(actual).isEqualTo(wanted)
            }
        }
    }

    @Test
    fun `a page with no table of calls lists none`() {
        assertThat(PublicExamPageParser.listing(Fixtures.bytes("$DIR/departments.html").toString(Charsets.UTF_8)).exams).isEmpty()
    }

    private companion object {
        const val DIR = "esse3-public"
    }
}
