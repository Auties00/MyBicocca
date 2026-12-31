package it.attendance100.mybicocca.ui.theme

import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsNode
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.ui.component.button.PrimaryActionButton
import it.attendance100.mybicocca.ui.screen.calendar.component.DayView
import it.attendance100.mybicocca.ui.screen.calendar.component.MonthGrid
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.forum.component.AuthorAvatar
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
class AccentContrastTest : DrawnContrastTest() {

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
        show { AuthorsAndButton() }
        inEveryCourse { name ->
            assertRolesReadable(name)
            assertAuthorsAndButtonReadable(name)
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

    private fun SemanticsNode.isOnScreen() = boundsInRoot.width > 0 && boundsInRoot.height > 0

    private fun initialOf(day: LocalDate) = if (day.dayOfWeek == THURSDAY.dayOfWeek) "G" else "V"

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
