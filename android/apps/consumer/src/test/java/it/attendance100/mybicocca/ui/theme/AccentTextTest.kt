package it.attendance100.mybicocca.ui.theme

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.DatePickerColors
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.TextFieldColors
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasText
import androidx.compose.ui.unit.dp
import androidx.core.graphics.ColorUtils
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.attendance.ClassroomAttendance
import it.attendance100.mybicocca.domain.model.attendance.ClassroomAttendanceStatus
import it.attendance100.mybicocca.domain.model.attendance.CourseAttendance
import it.attendance100.mybicocca.domain.model.elearning.course.CourseDetails
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import it.attendance100.mybicocca.domain.model.elearning.forum.Discussion
import it.attendance100.mybicocca.domain.model.elearning.forum.DiscussionId
import it.attendance100.mybicocca.domain.model.elearning.forum.Forum
import it.attendance100.mybicocca.domain.model.elearning.forum.ForumId
import it.attendance100.mybicocca.domain.model.elearning.forum.ForumType
import it.attendance100.mybicocca.domain.model.elearning.forum.PostId
import it.attendance100.mybicocca.domain.model.studyplan.Semester
import it.attendance100.mybicocca.domain.model.studyplan.StudyYear
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.input.accentDatePickerColors
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.shape.ShapeDecorations
import it.attendance100.mybicocca.ui.component.text.HtmlBody
import it.attendance100.mybicocca.ui.screen.elearning.component.CardEdition
import it.attendance100.mybicocca.ui.screen.elearning.component.NotebookCard
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.component.AnnouncementsCard
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.component.CourseHero
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.component.CourseTabBar
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.component.SectionTitle
import it.attendance100.mybicocca.ui.screen.elearning.theme.LightCourseAccentPalette
import it.attendance100.mybicocca.ui.screen.elearning.theme.heroShapesFor
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.component.AttendanceCourseCard
import it.attendance100.mybicocca.ui.screen.registry.theme.RegistryAccent
import it.attendance100.mybicocca.ui.screen.registry.theme.registryAccent
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.abs

/**
 * An accent can be read as text and seen as an icon on the page: 4.5:1 for text, 3:1 for large text
 * and icons (WCAG AA), in every palette, light and dark, and with the accents of every course.
 */
@OptIn(ExperimentalMaterial3Api::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class AccentTextTest : DrawnContrastTest() {

    /** The green and the orange of a state, which are no roles of Material. */
    private var states = emptyMap<String, Color>()

    @Test
    fun `every accent has a tone for text and one for icons on every ground of the page`() {
        show { states = RegistryAccent.entries.associate { it.name to registryAccent(it) } }
        inEveryPalette(::assertTonesReadable)
        inEveryCourse(::assertTonesReadable)
    }

    private fun assertTonesReadable(name: String) = (ACCENTS.mapValues { (_, of) -> scheme.of() } + states).forEach { (role, accent) ->
        listOf(0f, 0.1f, 0.12f, 0.16f).forEach { tint ->
            val text = scheme.accentText(accent, tint)
            val mark = scheme.accentMark(accent, tint)
            GROUNDS.forEach { (ground, on) ->
                val behind = accent.copy(alpha = tint).compositeOver(scheme.on())
                assertReadable("$name, $role as text on $ground, tint $tint", contrast(text, behind))
                assertReadable("$name, $role as icon on $ground, tint $tint", contrast(mark, behind), atLeast = 3f)
            }
            listOf(text, mark).forEach { assertSameHue("$name, $role, tint $tint", it, accent) }
        }
    }

    /** A course is recognised by its color, so black or gray would not do. */
    private fun assertSameHue(what: String, tone: Color, accent: Color) {
        if (tone == accent) return
        val (hue, chroma) = tone.hct()
        val (accentHue, accentChroma) = accent.hct()
        val apart = abs(hue - accentHue)
        assertWithMessage("hue of $what").that(minOf(apart, 360 - apart)).isLessThan(8f)
        assertWithMessage("chroma of $what").that(chroma).isAtLeast(accentChroma * 0.4f)
    }

    private fun Color.hct() = FloatArray(3).also { ColorUtils.colorToM3HCT(toArgb(), it) }

    @Test
    fun `an accent that can be read already stays as it is`() {
        show {}
        inEveryPalette { name ->
            ACCENTS.forEach { (role, of) ->
                val accent = scheme.of()
                val worst = GROUNDS.values.minOf { on -> contrast(accent, scheme.on()) }
                if (worst >= 4.5f) assertWithMessage("$name, $role").that(scheme.accentText(accent)).isEqualTo(accent)
                // Outside the courses the accents themselves do for icons, so those keep them.
                assertReadable("$name, $role as icon", worst, atLeast = 3f)
            }
        }
    }

    @Test
    fun `the accents on the page of a course are readable`() {
        show { CoursePage() }
        inEveryCourse { name ->
            val picture = draw()
            val texts = texts()
            assertThat(texts.keys).containsAtLeast(YEAR, TITLE, "Scheda", "✿ MATERIALI", "✦ BACHECA AVVISI", "ULTIMO AVVISO", "Programma", "Vedi tutto")
            texts.minus(TITLE).forEach { (text, node) -> assertReadable("$name, $text", picture.contrastOf(node)) }
            assertReadable("$name, title", picture.leastContrastOf(texts.getValue(TITLE)), atLeast = 3f)
        }
    }

    private fun texts() = compose.onAllNodes(hasText("", substring = true), useUnmergedTree = true).fetchSemanticsNodes()
        .associateBy { it.config[SemanticsProperties.Text].single().text }

    @Composable
    private fun CoursePage() = Column {
        CourseHero(COURSE, continueWatching = null, shapes = heroShapesFor(CourseId(0)), isLoading = false, onResume = {}, onGoToLesson = {})
        CourseTabBar(rememberPagerState { 5 }, onSelect = {}, pinProgress = { 1f })
        SectionTitle(title = "Materiali")
        AnnouncementsCard(NEWS, Loadable.Loaded(LATEST), onOpenForum = {}, onOpenDiscussion = {})
        HtmlBody("<a href=\"https://example.org\">Programma</a>")
        TextButton(onClick = {}) { Text("Vedi tutto") }
    }

    @Test
    fun `text buttons, fields and date pickers use the readable tones`() {
        lateinit var field: TextFieldColors
        lateinit var date: DatePickerColors
        show {
            field = accentFieldColors()
            date = accentDatePickerColors()
            TextButton(onClick = {}) { Text("Vedi tutto") }
        }
        val check = { name: String ->
            assertReadable("$name, text button", draw().contrastOf(nodes("Vedi tutto").single()))
            GROUNDS.forEach { (ground, on) ->
                val behind = scheme.on()
                assertReadable("$name, label of a field on $ground", contrast(field.focusedLabelColor, behind))
                assertReadable("$name, border of a field on $ground", contrast(field.focusedIndicatorColor, behind), atLeast = 3f)
                assertReadable("$name, cursor of a field on $ground", contrast(field.cursorColor, behind), atLeast = 3f)
                assertReadable("$name, today on $ground", contrast(date.todayContentColor, behind))
                assertReadable("$name, this year on $ground", contrast(date.currentYearContentColor, behind))
            }
        }
        inEveryPalette(check)
        inEveryCourse(check)
    }

    @Test
    fun `the percentages and the states of the attendance list are readable`() {
        show { AttendanceList() }
        inEveryPalette { name ->
            val picture = draw()
            assertThat(texts().keys).containsAtLeastElementsIn(PERCENTAGES.map { "$it%" })
            texts().forEach { (text, node) -> assertReadable("$name, $text", picture.contrastOf(node)) }
        }
    }

    @Composable
    private fun AttendanceList() = Column {
        PERCENTAGES.forEach { AttendanceCourseCard(attendance(it), shape = RoundedCornerShape(16.dp), onClick = {}) }
    }

    @Test
    fun `the star of a course can be seen, and its shape tells a favourite`() {
        var accent by mutableStateOf(LightCourseAccentPalette.accents.first())
        val covered = listOf(ShapeDecorations.Placement(1f, 0.5f, 8f, 0f))
        show {
            Column {
                listOf(emptyList(), covered).forEach { shapes ->
                    listOf(true, false).forEach { CourseCard(accent, favourite = it, shapes) }
                }
            }
        }
        LightCourseAccentPalette.accents.forEachIndexed { id, color ->
            accent = color
            inEveryPalette { name ->
                val picture = draw()
                val stars = compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.ContentDescription), useUnmergedTree = true)
                    .fetchSemanticsNodes().map { it.boundsInRoot }
                assertThat(stars).hasSize(4)
                val (middle, ground) = listOf<(Rect) -> Offset>(Rect::center, Rect::topLeft).map { at ->
                    stars.map { star -> at(star).let { Color(picture.getPixel(it.x.toInt(), it.y.toInt())) } }
                }
                assertWithMessage("shapes behind the stars").that(ground[2]).isNotEqualTo(ground[0])
                listOf(0, 2).forEach { assertReadable("$name, filled star $it, course $id", contrast(middle[it], ground[it]), atLeast = 3f) }
                listOf(1, 3).forEach {
                    assertWithMessage("$name, middle of empty star $it, course $id").that(middle[it]).isEqualTo(ground[it])
                    assertReadable("$name, empty star $it, course $id", picture.contrastOf(stars[it]), atLeast = 3f)
                }
            }
        }
    }

    @Composable
    private fun CourseCard(accent: Color, favourite: Boolean, shapes: List<ShapeDecorations.Placement>) = NotebookCard(
        title = TITLE,
        code = null,
        editions = listOf(CardEdition(CourseId(0), YEAR, accent, null)),
        activeEditionId = CourseId(0),
        isFavourite = favourite,
        deadlines = emptyList(),
        onClick = {},
        onSelectEdition = {},
        onToggleFavourite = {},
        onDeadlineClick = {},
        forcedHeroPlacements = shapes,
    )

    /** What is drawn above are examples; this looks at all the places where an accent is taken. */
    @Test
    fun `no text takes an accent itself, and no icon on the pages of a course`() {
        val sources = File("../..").walkTopDown().onEnter { it.name !in setOf("build", "test", "androidTest") }
            .filter { it.extension == "kt" }.toList()
        assertThat(sources.size).isGreaterThan(400)
        assertThat(sources.flatMap(::accentsTaken)).isEmpty()
    }

    private fun accentsTaken(file: File): List<String> {
        val source = file.readText()
        val inCourse = "/screen/elearning/" in file.invariantSeparatorsPath
        val colored = COLORED.findAll(source).filter { inCourse || it.groupValues[1] in setOf("Text", "SpanStyle") }.flatMap { call ->
            val arguments = source.upTo(')', call.range.last + 1)
            COLOR.findAll(arguments).map { arguments.upTo(',', it.range.last + 1).withoutTones() }.filter { ACCENT.containsMatchIn(it) }
        }
        val plain = MATERIAL.findAll(source).filter { "colors = " !in source.upTo(')', it.range.last + 1) }.map { it.value }
        val button = listOf("import androidx.compose.material3.TextButton").filter { it in source.lines() }
        val states = STATE.findAll(source.withoutTones().replace(STATE_FILL, "")).map { it.value }
        return (colored + plain + button + states).map { "${file.name}: ${it.trim()}" }.toList()
    }

    private fun String.withoutTones(): String {
        val call = TONE.find(this) ?: return this
        val arguments = call.range.last + 1
        return removeRange(call.range.first, arguments + upTo(')', arguments).length).withoutTones()
    }

    private fun String.upTo(end: Char, from: Int): String {
        var depth = 0
        for (i in from until length) {
            if (depth == 0 && this[i] == end) return substring(from, i)
            if (this[i] in "([{") depth++
            if (this[i] in ")]}" && --depth < 0) return substring(from, i)
        }
        return substring(from)
    }

    /** The contrast of a large text with every color it runs over, not only with the most common one. */
    private fun Bitmap.leastContrastOf(node: SemanticsNode): Float {
        val box = node.boundsInRoot
        val pixels = (box.left.toInt() until box.right.toInt()).flatMap { x ->
            (box.top.toInt() until box.bottom.toInt()).map { y -> Color(getPixel(x, y)) }
        }
        val common = pixels.groupingBy { it }.eachCount().filterValues { it > pixels.size / 50 }.keys
        val ground = common.maxBy { color -> pixels.count { it == color } }
        val text = common.maxBy { contrast(it, ground) }
        return (common - text).minOf { contrast(it, text) }
    }

    private fun attendance(percent: Int) = CourseAttendance(
        name = "Analisi $percent",
        code = null,
        year = StudyYear(1),
        semester = Semester.entries.first(),
        credits = 8f,
        teacherName = null,
        classroomAttendance = ClassroomAttendance(percent.toDouble(), percent, percent, percent.toDouble(), stateAt(percent)),
        sessionAttendance = emptyList(),
    )

    private fun stateAt(percent: Int) = when {
        percent < 30 -> ClassroomAttendanceStatus.NotAttending
        percent < 70 -> ClassroomAttendanceStatus.InProgress
        else -> ClassroomAttendanceStatus.Attending
    }

    private companion object {
        const val YEAR = "2025/26"

        /** Long enough to run over the shapes behind it. */
        const val TITLE = "Biotecnologie"

        val PERCENTAGES = listOf(0, 12, 25, 37, 50, 62, 75, 87, 100)

        val ACCENTS = mapOf<String, ColorScheme.() -> Color>(
            "primary" to { primary },
            "secondary" to { secondary },
            "tertiary" to { tertiary },
        )

        val GROUNDS = mapOf<String, ColorScheme.() -> Color>(
            "background" to { background },
            "surface" to { surface },
            "surfaceContainerLowest" to { surfaceContainerLowest },
            "surfaceContainerLow" to { surfaceContainerLow },
            "surfaceContainer" to { surfaceContainer },
            "surfaceContainerHigh" to { surfaceContainerHigh },
            "surfaceContainerHighest" to { surfaceContainerHighest },
        )

        val COLORED = Regex("""(?<![\w.])(Text|SpanStyle|Icon|HtmlBody|\w+Indicator)\(""")
        val COLOR = Regex("""\b(color|tint|linkColor) = """)
        val TONE = Regex("""\.accent(Text|Mark)\(""")
        val ACCENT = Regex("""[sS]cheme\.(primary|secondary|tertiary)\b""")
        val STATE = Regex("""(?<!fun )registryAccent\(.*""")
        val STATE_FILL = Regex("""registryAccent\([^)]*\)\.copy\(alpha""")
        val MATERIAL = Regex("""(?<![\w.])OutlinedTextField\(\s*\n""")

        val NEWS = Forum(
            id = ForumId(1),
            courseId = CourseId(0),
            cmId = null,
            name = "Avvisi",
            intro = null,
            type = ForumType.News,
            discussionCount = 3,
            postCount = 3,
            canCreateDiscussions = false,
            canSubscribe = false,
            canAttachFiles = false,
        )

        val LATEST = Discussion(
            id = DiscussionId(1),
            forumId = NEWS.id,
            firstPostId = PostId(1),
            subject = "Aula cambiata",
            authorUserId = null,
            authorName = "Ada A",
            authorAvatarUrl = null,
            createdAt = null,
            timeModified = null,
            isPinned = false,
            isLocked = false,
            unreadCount = 0,
            replyCount = 0,
            lastPostAuthorName = null,
            messagePreview = "La lezione di domani si tiene in aula U6-08",
            hasAttachments = false,
            canReply = false,
            isFavourite = false,
            canFavourite = false,
        )

        val COURSE = CourseDetails(
            enrolled = EnrolledCourse(
                id = CourseId(0),
                shortName = TITLE,
                fullName = TITLE,
                displayName = TITLE,
                idNumber = "2526-1-E0000",
                summary = null,
                courseImageUrl = null,
                format = null,
                language = null,
                categoryId = null,
                progress = null,
                completed = false,
                completionEnabled = false,
                startDate = null,
                endDate = null,
                lastAccessDate = null,
                isFavourite = false,
                hidden = false,
            ),
            sections = emptyList(),
            staff = emptyList(),
            syllabus = null,
        )
    }
}
