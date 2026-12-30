package it.attendance100.mybicocca.ui.theme

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import com.google.common.truth.Truth.assertWithMessage
import io.mockk.mockk
import it.attendance100.mybicocca.core.os.LocalHapticManager
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.ui.component.button.PrimaryActionButton
import it.attendance100.mybicocca.ui.screen.calendar.component.DayView
import it.attendance100.mybicocca.ui.screen.calendar.component.MonthGrid
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.forum.component.AuthorAvatar
import it.attendance100.mybicocca.ui.screen.elearning.theme.CourseDetailTheme
import it.attendance100.mybicocca.ui.screen.elearning.theme.LightCourseAccentPalette
import it.attendance100.mybicocca.ui.screen.elearning.theme.ProvideCourseAccentPalette
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import kotlin.math.abs

/** Text on the accent color can be read in every palette, light and dark: at least 4.5:1 (WCAG AA). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class AccentContrastTest {

    @get:Rule
    val compose = createComposeRule()

    private var palette by mutableStateOf(AppTheme.Default to false)
    private lateinit var scheme: ColorScheme

    private fun show(content: @Composable () -> Unit) = compose.setContent {
        CompositionLocalProvider(LocalHapticManager provides mockk(relaxed = true)) {
            key(palette) {
                BicoccaTheme(dark = palette.second, appTheme = palette.first) {
                    scheme = MaterialTheme.colorScheme
                    Surface(content = content)
                }
            }
        }
    }

    private fun inEveryPalette(check: (String) -> Unit) = AppTheme.entries.forEach { theme ->
        listOf(false, true).forEach { dark ->
            palette = theme to dark
            compose.waitForIdle()
            check("$theme ${if (dark) "dark" else "light"}")
        }
    }

    @Test
    fun `every role is readable on its own color`() {
        show {}
        inEveryPalette(::assertRolesReadable)
    }

    private fun assertRolesReadable(name: String) {
        mapOf(
            "primary" to (scheme.onPrimary to scheme.primary),
            "primaryContainer" to (scheme.onPrimaryContainer to scheme.primaryContainer),
            "secondary" to (scheme.onSecondary to scheme.secondary),
            "secondaryContainer" to (scheme.onSecondaryContainer to scheme.secondaryContainer),
            "tertiary" to (scheme.onTertiary to scheme.tertiary),
            "tertiaryContainer" to (scheme.onTertiaryContainer to scheme.tertiaryContainer),
            "error" to (scheme.onError to scheme.error),
            "errorContainer" to (scheme.onErrorContainer to scheme.errorContainer),
        ).forEach { (role, pair) -> assertReadable("$name, $role", contrast(pair.first, pair.second)) }
    }

    @Test
    fun `the chosen day is readable, and stays so when another one is chosen`() {
        var chosen by mutableStateOf(THURSDAY)
        show { DayView(selectedDay = chosen, eventsByDay = emptyMap(), onSelectDay = { chosen = it }, onEventClick = {}) }
        inEveryPalette { name ->
            listOf(THURSDAY, THURSDAY.plusDays(1), THURSDAY.plusDays(7)).forEach { day ->
                chosen = day
                compose.waitForIdle()
                val picture = draw()
                listOf(THURSDAY, THURSDAY.plusDays(1), THURSDAY.plusDays(7)).forEach { shown ->
                    // The strip holds the weeks before and after too, out of sight.
                    val number = nodes(shown.dayOfMonth.toString()).singleOrNull { it.isOnScreen() }
                    if (number == null) {
                        assertWithMessage("$name, $day chosen, on screen").that(shown).isNotEqualTo(day)
                        return@forEach
                    }
                    val initial = nodes(initialOf(shown)).filter { it.isOnScreen() }.minBy { node ->
                        abs(node.boundsInRoot.center.x - number.boundsInRoot.center.x)
                    }
                    assertReadable("$name, $day chosen, number of $shown", picture.contrastOf(number))
                    assertReadable("$name, $day chosen, initial of $shown", picture.contrastOf(initial))
                }
            }
        }
    }

    @Test
    fun `every tint of the month is readable`() {
        val month = YearMonth.of(2026, 6)
        val busy = (1L..4L).associate { step -> THURSDAY.plusDays(step) to listOf(event(THURSDAY.plusDays(step), hours = step * 2)) }
        show { MonthGrid(yearMonth = month, selectedDay = THURSDAY, eventsByDay = busy, onDayClick = {}) }
        inEveryPalette { name ->
            val picture = draw()
            (0L..4L).map(THURSDAY::plusDays).forEach { day ->
                assertReadable("$name, $day", picture.contrastOf(nodes(day.dayOfMonth.toString()).single()))
            }
        }
    }

    @Test
    fun `the initials of an author and the text of the main button are readable`() {
        show { AuthorsAndButton() }
        inEveryPalette(::assertAuthorsAndButtonReadable)
    }

    @Test
    fun `so they are on the pages of a course, which have the course's accents`() {
        var course by mutableStateOf(CourseId(0))
        show {
            ProvideCourseAccentPalette {
                CourseDetailTheme(course) {
                    scheme = MaterialTheme.colorScheme
                    AuthorsAndButton()
                }
            }
        }
        inEveryPalette { name ->
            LightCourseAccentPalette.accents.indices.forEach { id ->
                course = CourseId(id)
                compose.waitForIdle()
                assertRolesReadable("$name, course $id")
                assertAuthorsAndButtonReadable("$name, course $id")
            }
        }
    }

    @Composable
    private fun AuthorsAndButton() = Column {
        AUTHORS.forEach { AuthorAvatar(it) }
        PrimaryActionButton("Continua", onClick = {})
    }

    private fun assertAuthorsAndButtonReadable(name: String) {
        // All three accents are among them.
        assertWithMessage("accents").that(AUTHORS.map { abs(it.hashCode()) % 3 }.toSet()).hasSize(3)
        val picture = draw()
        AUTHORS.map { it.split(" ").joinToString("") { word -> word.take(1) } }.plus("Continua").forEach { text ->
            assertReadable("$name, $text", picture.contrastOf(nodes(text).single()))
        }
    }

    private fun assertReadable(what: String, contrast: Float) =
        assertWithMessage("contrast of $what").that(contrast).isAtLeast(4.5f)

    private fun nodes(text: String): List<SemanticsNode> =
        compose.onAllNodes(hasText(text), useUnmergedTree = true).fetchSemanticsNodes()

    private fun SemanticsNode.isOnScreen() = boundsInRoot.width > 0 && boundsInRoot.height > 0

    private fun initialOf(day: LocalDate) = if (day.dayOfWeek == THURSDAY.dayOfWeek) "G" else "V"

    private fun draw(): Bitmap = compose.runOnUiThread {
        val view = (compose.onAllNodes(isRoot()).fetchSemanticsNodes().single().root as ViewRootForTest).view
        Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
    }

    /** The strongest contrast between the color around a text and the text's own pixels. */
    private fun Bitmap.contrastOf(node: SemanticsNode): Float {
        val box = node.boundsInRoot
        val pixels = (box.left.toInt() until box.right.toInt()).flatMap { x ->
            (box.top.toInt() until box.bottom.toInt()).map { y -> getPixel(x, y) }
        }
        val background = pixels.groupingBy { it }.eachCount().maxBy { it.value }.key
        return pixels.toSet().maxOf { contrast(Color(it), Color(background)) }
    }

    private fun contrast(a: Color, b: Color): Float {
        val (dark, light) = listOf(a.luminance(), b.luminance()).sorted()
        return (light + 0.05f) / (dark + 0.05f)
    }

    private fun event(day: LocalDate, hours: Long): CalendarEvent = CalendarEvent.Appointment(
        id = CalendarEventId("$day"),
        scope = CalendarScope.Account,
        date = day,
        start = LocalTime.of(8, 0),
        end = LocalTime.of(8, 0).plusHours(hours),
        title = "Sportello",
        shortLabel = null,
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        serviceGroup = null,
        webConferenceUrl = null,
    )

    private companion object {
        val AUTHORS = listOf("Ada A", "Dea D", "Eva E")

        /** No hour of the timeline has the same number. */
        val THURSDAY: LocalDate = LocalDate.of(2026, 6, 25)
    }
}
