package it.attendance100.mybicocca.domain.model.calendar

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.Serializable
import org.junit.Test

/** The share link against `calendar/calendar-link/`, the files the web app's codec is held to too. */
class ExternalCalendarLinkCodecFixtureTest {

    @Serializable
    private data class Include(val lessons: Boolean, val exams: Boolean)

    @Serializable
    private data class Course(
        val adCod: String,
        val name: String,
        val offerYear: Int,
        val courseYear: Int,
        val programCode: String?,
        val stream: String?,
        val exerciseGroup: String?,
        val labGroup: String?,
        val unitIds: List<Long>,
    )

    @Serializable
    private data class Calendar(
        val name: String,
        val academicYear: Int,
        val programCode: String,
        val include: Include,
        val courses: List<Course>,
    )

    @Serializable
    private data class Case(val calendar: Calendar, val canonical: String)

    @Serializable
    private data class Invalid(val link: String, val error: String)

    private fun Calendar.toDomain() = ExternalCalendarDefinition(
        name = name,
        academicYear = academicYear,
        programmeCode = programCode,
        include = ExternalCalendarInclude(include.lessons, include.exams),
        courses = courses.map {
            ExternalCalendarCourse(it.adCod, it.name, it.offerYear, it.courseYear, it.programCode, it.stream, it.exerciseGroup, it.labGroup, it.unitIds)
        },
    )

    @Test
    fun `each calendar writes its canonical JSON byte for byte and reads back from its link`() {
        for (name in CASES) {
            val case = Fixtures.decode<Case>("$DIR/$name.json")
            val calendar = case.calendar.toDomain()
            val canonical = ExternalCalendarLinkCodec.canonical(calendar)
            assertWithMessage(name).that(canonical).isEqualTo(case.canonical)
            assertWithMessage(name).that(canonical.toByteArray(Charsets.UTF_8)).isEqualTo(case.canonical.toByteArray(Charsets.UTF_8))

            val link = Fixtures.text("$DIR/$name.link.txt").trim()
            assertWithMessage(name).that(ExternalCalendarLinkCodec.decode(link)).isEqualTo(CalendarLinkResult.Decoded(calendar))
            val encoded = ExternalCalendarLinkCodec.encode(calendar)
            assertWithMessage(name).that(encoded).startsWith("${ExternalCalendarLinkCodec.BASE}#")
            assertWithMessage(name).that(ExternalCalendarLinkCodec.decode(encoded)).isEqualTo(CalendarLinkResult.Decoded(calendar))
        }
    }

    @Test
    fun `legacy cartella links with mybicocca folder format still decode cleanly`() {
        val expected = Fixtures.decode<Case>("$DIR/lessons-only.json").calendar.toDomain()
        val legacyLink = Fixtures.text("$DIR/legacy-cartella.link.txt").trim()
        assertThat(ExternalCalendarLinkCodec.isCalendarLink(legacyLink)).isTrue()
        assertThat(ExternalCalendarLinkCodec.decode(legacyLink)).isEqualTo(CalendarLinkResult.Decoded(expected))
    }

    @Test
    fun `a link with padding reads as one without`() {
        val link = Fixtures.text("$DIR/lessons-only.link.txt").trim()
        val payload = link.substringAfter('#')
        val padded = link + "=".repeat((4 - payload.length % 4) % 4)
        assertThat(ExternalCalendarLinkCodec.decode(padded)).isEqualTo(ExternalCalendarLinkCodec.decode(link))
    }

    @Test
    fun `each invalid link reads as its error`() {
        val cases = Fixtures.decode<Map<String, Invalid>>("$DIR/invalid/cases.json")
        assertThat(cases).isNotEmpty()
        for ((name, case) in cases) {
            val result = ExternalCalendarLinkCodec.decode(case.link)
            assertWithMessage(name).that(result).isInstanceOf(CalendarLinkResult.Invalid::class.java)
            assertWithMessage(name).that((result as CalendarLinkResult.Invalid).error.code).isEqualTo(case.error)
        }
    }

    @Test
    fun `a link is told from any other text`() {
        assertThat(ExternalCalendarLinkCodec.isCalendarLink(Fixtures.text("$DIR/lessons-only.link.txt"))).isTrue()
        assertThat(ExternalCalendarLinkCodec.isCalendarLink(Fixtures.text("$DIR/legacy-cartella.link.txt"))).isTrue()
        assertThat(ExternalCalendarLinkCodec.isCalendarLink("https://web.mybicocca.it/calendario")).isFalse()
        assertThat(ExternalCalendarLinkCodec.isCalendarLink("https://web.mybicocca.it/cartella")).isFalse()
        assertThat(ExternalCalendarLinkCodec.isCalendarLink("https://example.com/calendario#abc")).isFalse()
        assertThat(ExternalCalendarLinkCodec.isCalendarLink("ABC123")).isFalse()
    }

    @Test
    fun `a long name is cut, and a calendar of too many courses is refused`() {
        val case = Fixtures.decode<Case>("$DIR/lessons-only.json").calendar.toDomain()
        val long = case.copy(name = "x".repeat(120))
        val read = ExternalCalendarLinkCodec.decode(ExternalCalendarLinkCodec.encode(long)) as CalendarLinkResult.Decoded
        assertThat(read.calendar.name).hasLength(ExternalCalendarDefinition.NAME_MAX)

        val many = case.copy(courses = List(ExternalCalendarDefinition.COURSES_MAX + 1) { case.courses.first().copy(activityCode = "E4102B$it") })
        assertThat(ExternalCalendarLinkCodec.decode(ExternalCalendarLinkCodec.encode(many)))
            .isEqualTo(CalendarLinkResult.Invalid(CalendarLinkError.MALFORMED))
    }

    @Test
    fun `the courses of a stored calendar read back as written`() {
        val calendar = Fixtures.decode<Case>("$DIR/lessons-and-exams.json").calendar.toDomain()
        assertThat(ExternalCalendarLinkCodec.parseCourses(ExternalCalendarLinkCodec.coursesJson(calendar.courses))).isEqualTo(calendar.courses)
    }

    private companion object {
        const val DIR = "calendar/calendar-link"
        val CASES = listOf("lessons-and-exams", "lessons-only")
    }
}
