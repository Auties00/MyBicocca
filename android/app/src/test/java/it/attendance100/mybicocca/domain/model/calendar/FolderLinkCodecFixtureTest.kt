package it.attendance100.mybicocca.domain.model.calendar

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.Serializable
import org.junit.Test

/** The share link against `calendar/folder-link/`, the files the web app's codec is held to too. */
class FolderLinkCodecFixtureTest {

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
    private data class Folder(
        val name: String,
        val academicYear: Int,
        val programCode: String,
        val include: Include,
        val courses: List<Course>,
    )

    @Serializable
    private data class Case(val folder: Folder, val canonical: String)

    @Serializable
    private data class Invalid(val link: String, val error: String)

    private fun Folder.toDomain() = FolderDefinition(
        name = name,
        academicYear = academicYear,
        programmeCode = programCode,
        include = FolderInclude(include.lessons, include.exams),
        courses = courses.map {
            FolderCourse(it.adCod, it.name, it.offerYear, it.courseYear, it.programCode, it.stream, it.exerciseGroup, it.labGroup, it.unitIds)
        },
    )

    @Test
    fun `each folder writes its canonical JSON byte for byte and reads back from its link`() {
        for (name in CASES) {
            val case = Fixtures.decode<Case>("$DIR/$name.json")
            val folder = case.folder.toDomain()
            val canonical = FolderLinkCodec.canonical(folder)
            assertWithMessage(name).that(canonical).isEqualTo(case.canonical)
            assertWithMessage(name).that(canonical.toByteArray(Charsets.UTF_8)).isEqualTo(case.canonical.toByteArray(Charsets.UTF_8))

            val link = Fixtures.text("$DIR/$name.link.txt").trim()
            assertWithMessage(name).that(FolderLinkCodec.decode(link)).isEqualTo(FolderLinkResult.Decoded(folder))
            assertWithMessage(name).that(FolderLinkCodec.decode(FolderLinkCodec.encode(folder))).isEqualTo(FolderLinkResult.Decoded(folder))
        }
    }

    @Test
    fun `a link with padding reads as one without`() {
        val link = Fixtures.text("$DIR/lessons-only.link.txt").trim()
        val payload = link.substringAfter('#')
        val padded = link + "=".repeat((4 - payload.length % 4) % 4)
        assertThat(FolderLinkCodec.decode(padded)).isEqualTo(FolderLinkCodec.decode(link))
    }

    @Test
    fun `each invalid link reads as its error`() {
        val cases = Fixtures.decode<Map<String, Invalid>>("$DIR/invalid/cases.json")
        assertThat(cases).isNotEmpty()
        for ((name, case) in cases) {
            val result = FolderLinkCodec.decode(case.link)
            assertWithMessage(name).that(result).isInstanceOf(FolderLinkResult.Invalid::class.java)
            assertWithMessage(name).that((result as FolderLinkResult.Invalid).error.code).isEqualTo(case.error)
        }
    }

    @Test
    fun `a link is told from any other text`() {
        assertThat(FolderLinkCodec.isFolderLink(Fixtures.text("$DIR/lessons-only.link.txt"))).isTrue()
        assertThat(FolderLinkCodec.isFolderLink("https://web.mybicocca.it/calendario")).isFalse()
        assertThat(FolderLinkCodec.isFolderLink("ABC123")).isFalse()
    }

    @Test
    fun `a long name is cut, and a folder of too many courses is refused`() {
        val case = Fixtures.decode<Case>("$DIR/lessons-only.json").folder.toDomain()
        val long = case.copy(name = "x".repeat(120))
        val read = FolderLinkCodec.decode(FolderLinkCodec.encode(long)) as FolderLinkResult.Decoded
        assertThat(read.folder.name).hasLength(FolderDefinition.NAME_MAX)

        val many = case.copy(courses = List(FolderDefinition.COURSES_MAX + 1) { case.courses.first().copy(activityCode = "E4102B$it") })
        assertThat(FolderLinkCodec.decode(FolderLinkCodec.encode(many))).isEqualTo(FolderLinkResult.Invalid(FolderLinkError.MALFORMED))
    }

    @Test
    fun `the courses of a stored folder read back as written`() {
        val folder = Fixtures.decode<Case>("$DIR/lessons-and-exams.json").folder.toDomain()
        assertThat(FolderLinkCodec.parseCourses(FolderLinkCodec.coursesJson(folder.courses))).isEqualTo(folder.courses)
    }

    private companion object {
        const val DIR = "calendar/folder-link"
        val CASES = listOf("lessons-and-exams", "lessons-only")
    }
}
