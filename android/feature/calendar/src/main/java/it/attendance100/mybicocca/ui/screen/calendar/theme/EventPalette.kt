package it.attendance100.mybicocca.ui.screen.calendar.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/**
 * One event swatch: [accent] paints the leading stripe and indicator marks, [container]
 * fills the card, [onContainer] is the readable content color on that fill. [containerHover] is
 * the fill one step stronger (the web's `--sw-container-hover`: 2.8% darker and a quarter more
 * chroma in light theme, 3.5% lighter and a sixth more in dark), for a "+N" that continues its
 * stack yet stands out from the cards over it.
 */
@Immutable
data class EventColorVariant(
    val accent: Color,
    val container: Color,
    val onContainer: Color,
    val containerHover: Color,
)

/**
 * Swatch set for calendar events. [variants] is the hash pool lessons rotate through for
 * variety; the named variants are fixed identities so exams, deadlines, appointments and
 * library seats stay recognizable at a glance — red is deliberately absent from the pool
 * to keep exams unmistakable. [inProgress] overrides every kind while an event is
 * actually running.
 */
@Immutable
data class EventPalette(
    val variants: List<EventColorVariant>,
    val inProgress: EventColorVariant,
    val exam: EventColorVariant,
    val deadline: EventColorVariant,
    val appointment: EventColorVariant,
    val library: EventColorVariant,
)

private fun variantOf(accent: Long, container: Long, onContainer: Long, containerHover: Long) =
    EventColorVariant(Color(accent), Color(container), Color(onContainer), Color(containerHover))

val LightEventPalette = EventPalette(
    variants = listOf(
        variantOf(accent = 0xFFEA580C, container = 0xFFFED7AA, onContainer = 0xFF9A3412, containerHover = 0xFFFCCC93),
        variantOf(accent = 0xFFD97706, container = 0xFFFDE68A, onContainer = 0xFF92400E, containerHover = 0xFFF9DC63),
        variantOf(accent = 0xFFCA8A04, container = 0xFFFEF08A, onContainer = 0xFF854D0E, containerHover = 0xFFF9E75F),
        variantOf(accent = 0xFF65A30D, container = 0xFFD9F99D, onContainer = 0xFF3F6212, containerHover = 0xFFCCF27D),
        variantOf(accent = 0xFF16A34A, container = 0xFFBBF7D0, onContainer = 0xFF166534, containerHover = 0xFFA6F1C1),
        variantOf(accent = 0xFF0D9488, container = 0xFF99F6E4, onContainer = 0xFF115E59, containerHover = 0xFF77F1DC),
        variantOf(accent = 0xFF0891B2, container = 0xFFA5F3FC, onContainer = 0xFF155E75, containerHover = 0xFF88EDF8),
        variantOf(accent = 0xFF0284C7, container = 0xFFBAE6FD, onContainer = 0xFF075985, containerHover = 0xFFA7DEFB),
        variantOf(accent = 0xFF2563EB, container = 0xFFBFDBFE, onContainer = 0xFF1E40AF, containerHover = 0xFFB0D2FD),
        variantOf(accent = 0xFF4F46E5, container = 0xFFC7D2FE, onContainer = 0xFF3730A3, containerHover = 0xFFBBC8FE),
        variantOf(accent = 0xFF7C3AED, container = 0xFFDDD6FE, onContainer = 0xFF5B21B6, containerHover = 0xFFD4CBFC),
        variantOf(accent = 0xFF9333EA, container = 0xFFE9D5FF, onContainer = 0xFF6B21A8, containerHover = 0xFFE2C9FD),
        variantOf(accent = 0xFFC026D3, container = 0xFFF5D0FE, onContainer = 0xFF86198F, containerHover = 0xFFF1C3FC),
        variantOf(accent = 0xFFDB2777, container = 0xFFFBCFE8, onContainer = 0xFF9D174D, containerHover = 0xFFF8C2E1),
        variantOf(accent = 0xFF57534E, container = 0xFFE7E5E4, onContainer = 0xFF44403C, containerHover = 0xFFDEDCDA),
        variantOf(accent = 0xFF52525B, container = 0xFFE4E4E7, onContainer = 0xFF3F3F46, containerHover = 0xFFDBDBDE),
    ),
    inProgress = variantOf(accent = 0xFF10B981, container = 0xFFD1FAE5, onContainer = 0xFF065F46, containerHover = 0xFFC0F3DA),
    exam = variantOf(accent = 0xFFDC2626, container = 0xFFFECACA, onContainer = 0xFF991B1B, containerHover = 0xFFFDBDBD),
    deadline = variantOf(accent = 0xFFB45309, container = 0xFFFEF3C7, onContainer = 0xFF78350F, containerHover = 0xFFF7EAB3),
    appointment = variantOf(accent = 0xFF4338CA, container = 0xFFE0E7FF, onContainer = 0xFF312E81, containerHover = 0xFFD5DEFB),
    library = variantOf(accent = 0xFF0F766E, container = 0xFFCCFBF1, onContainer = 0xFF134E4A, containerHover = 0xFFB9F4E8),
)

val DarkEventPalette = EventPalette(
    variants = listOf(
        variantOf(accent = 0xFFFB923C, container = 0xFF3B1A0E, onContainer = 0xFFFED7AA, containerHover = 0xFF482012),
        variantOf(accent = 0xFFFBBF24, container = 0xFF3F1D08, onContainer = 0xFFFDE68A, containerHover = 0xFF4C2309),
        variantOf(accent = 0xFFFACC15, container = 0xFF3F1F0E, onContainer = 0xFFFEF08A, containerHover = 0xFF4C2611),
        variantOf(accent = 0xFFA3E635, container = 0xFF1A2E05, onContainer = 0xFFD9F99D, containerHover = 0xFF203805),
        variantOf(accent = 0xFF4ADE80, container = 0xFF0A2E1E, onContainer = 0xFFBBF7D0, containerHover = 0xFF0C3825),
        variantOf(accent = 0xFF2DD4BF, container = 0xFF082F2E, onContainer = 0xFF99F6E4, containerHover = 0xFF083938),
        variantOf(accent = 0xFF22D3EE, container = 0xFF083344, onContainer = 0xFFA5F3FC, containerHover = 0xFF063D51),
        variantOf(accent = 0xFF38BDF8, container = 0xFF082F49, onContainer = 0xFFBAE6FD, containerHover = 0xFF073858),
        variantOf(accent = 0xFF60A5FA, container = 0xFF172554, onContainer = 0xFFBFDBFE, containerHover = 0xFF1C2D65),
        variantOf(accent = 0xFF818CF8, container = 0xFF1E1B4B, onContainer = 0xFFC7D2FE, containerHover = 0xFF26225C),
        variantOf(accent = 0xFFA78BFA, container = 0xFF2E1065, onContainer = 0xFFDDD6FE, containerHover = 0xFF38127A),
        variantOf(accent = 0xFFC084FC, container = 0xFF3B0764, onContainer = 0xFFE9D5FF, containerHover = 0xFF470478),
        variantOf(accent = 0xFFE879F9, container = 0xFF4A044E, onContainer = 0xFFF5D0FE, containerHover = 0xFF59005D),
        variantOf(accent = 0xFFF472B6, container = 0xFF500724, onContainer = 0xFFFBCFE8, containerHover = 0xFF60062C),
        variantOf(accent = 0xFFA8A29E, container = 0xFF1C1917, onContainer = 0xFFE7E5E4, containerHover = 0xFF25211F),
        variantOf(accent = 0xFFA1A1AA, container = 0xFF18181B, onContainer = 0xFFE4E4E7, containerHover = 0xFF202024),
    ),
    inProgress = variantOf(accent = 0xFF34D399, container = 0xFF064E3B, onContainer = 0xFFA7F3D0, containerHover = 0xFF005943),
    exam = variantOf(accent = 0xFFF87171, container = 0xFF450A0A, onContainer = 0xFFFECACA, containerHover = 0xFF540C0D),
    deadline = variantOf(accent = 0xFFFBBF24, container = 0xFF451A03, onContainer = 0xFFFDE68A, containerHover = 0xFF531F02),
    appointment = variantOf(accent = 0xFF818CF8, container = 0xFF1E1B4B, onContainer = 0xFFC7D2FE, containerHover = 0xFF26225C),
    library = variantOf(accent = 0xFF2DD4BF, container = 0xFF042F2E, onContainer = 0xFF99F6E4, containerHover = 0xFF033938),
)

val LocalEventPalette = staticCompositionLocalOf { LightEventPalette }

/**
 * The student's calendars, for the colours they picked. Null outside the calendar, where every
 * event keeps its default colour.
 */
val LocalCalendarTree = compositionLocalOf<CalendarTree?> { null }

/**
 * Installs the light or dark [EventPalette] into [LocalEventPalette], and the student's
 * calendars, [tree], into [LocalCalendarTree], for the calendar screen and its sub-screens. The
 * event swatch set has no consumers outside the calendar, so the provider stays screen-scoped
 * and the app-wide theme stays narrow.
 */
@Composable
fun ProvideEventPalette(
    dark: Boolean = LocalDarkTheme.current,
    tree: CalendarTree? = null,
    content: @Composable () -> Unit,
) {
    val palette = if (dark) DarkEventPalette else LightEventPalette
    CompositionLocalProvider(
        LocalEventPalette provides palette,
        LocalCalendarTree provides tree,
        content = content,
    )
}
