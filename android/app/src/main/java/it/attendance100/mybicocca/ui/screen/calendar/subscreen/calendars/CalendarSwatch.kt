package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Assignment
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.SupportAgent
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
import it.attendance100.mybicocca.ui.screen.calendar.theme.EventColorVariant
import it.attendance100.mybicocca.ui.screen.calendar.theme.EventPalette
import it.attendance100.mybicocca.ui.screen.calendar.theme.LocalEventPalette

/** The name a calendar is listed under: the university's in the app's language, the student's own as they named it. */
@Composable
@ReadOnlyComposable
fun CatalogCalendar.displayName(): String = when (this) {
    is CatalogCalendar.System -> stringResource(calendar.nameRes())
    is CatalogCalendar.User -> calendar.name
}

@StringRes
fun SystemCalendar.nameRes(): Int = when (this) {
    SystemCalendar.LESSONS -> R.string.calendars_lessons
    SystemCalendar.EXAMS -> R.string.calendars_exams
    SystemCalendar.DEADLINES -> R.string.calendars_deadlines
    SystemCalendar.APPOINTMENTS -> R.string.calendars_appointments
    SystemCalendar.LIBRARY -> R.string.calendars_library
}

/** The glyph a calendar's chip carries, the one the services directory uses for the same feed. */
fun CatalogCalendar.icon(): ImageVector = when ((this as? CatalogCalendar.System)?.calendar) {
    SystemCalendar.LESSONS -> Icons.Outlined.School
    SystemCalendar.EXAMS -> Icons.Outlined.EventAvailable
    SystemCalendar.DEADLINES -> Icons.AutoMirrored.Outlined.Assignment
    SystemCalendar.APPOINTMENTS -> Icons.Outlined.SupportAgent
    SystemCalendar.LIBRARY -> Icons.Outlined.LocalLibrary
    null -> Icons.Outlined.CalendarMonth
}

@StringRes
fun CalendarColorKey.labelRes(): Int = when (this) {
    CalendarColorKey.ORANGE -> R.string.calendars_color_orange
    CalendarColorKey.AMBER -> R.string.calendars_color_amber
    CalendarColorKey.YELLOW -> R.string.calendars_color_yellow
    CalendarColorKey.LIME -> R.string.calendars_color_lime
    CalendarColorKey.GREEN -> R.string.calendars_color_green
    CalendarColorKey.TEAL -> R.string.calendars_color_teal
    CalendarColorKey.CYAN -> R.string.calendars_color_cyan
    CalendarColorKey.SKY -> R.string.calendars_color_sky
    CalendarColorKey.BLUE -> R.string.calendars_color_blue
    CalendarColorKey.INDIGO -> R.string.calendars_color_indigo
    CalendarColorKey.VIOLET -> R.string.calendars_color_violet
    CalendarColorKey.PURPLE -> R.string.calendars_color_purple
    CalendarColorKey.FUCHSIA -> R.string.calendars_color_fuchsia
    CalendarColorKey.PINK -> R.string.calendars_color_pink
    CalendarColorKey.STONE -> R.string.calendars_color_stone
    CalendarColorKey.ZINC -> R.string.calendars_color_zinc
}

fun EventPalette.swatchOf(key: CalendarColorKey): EventColorVariant = variants[key.poolIndex]

/**
 * The swatch a calendar's events take when it has no colour of its own: the fixed one of a
 * university feed, or null where every course has its own (lessons, the student's calendars).
 */
fun EventPalette.defaultSwatchOf(system: SystemCalendar?): EventColorVariant? = when (system) {
    SystemCalendar.EXAMS -> exam
    SystemCalendar.DEADLINES -> deadline
    SystemCalendar.APPOINTMENTS -> appointment
    SystemCalendar.LIBRARY -> library
    SystemCalendar.LESSONS, null -> null
}

/** The swatch [entry] shows in, or null where its events take their courses' colours. */
fun EventPalette.swatchOf(entry: CatalogCalendar): EventColorVariant? =
    entry.colorKey?.let(::swatchOf) ?: defaultSwatchOf((entry as? CatalogCalendar.System)?.calendar)

/** A few pool colours side by side, standing for "one colour per course". */
private fun EventPalette.courseColors(pick: (EventColorVariant) -> Color): Brush =
    Brush.sweepGradient(COURSE_MIX.map { pick(variants[it]) } + pick(variants[COURSE_MIX.first()]))

private val COURSE_MIX = listOf(0, 4, 8, 12)

/**
 * The rounded-square chip leading a calendar's row: its glyph on the calendar's colour, or on the
 * course colours mixed where it has none of its own.
 */
@Composable
fun CalendarChip(entry: CatalogCalendar, modifier: Modifier = Modifier, size: Dp = 44.dp) {
    val palette = LocalEventPalette.current
    val swatch = palette.swatchOf(entry)
    val shape = RoundedCornerShape(14.dp)
    Box(
        modifier = modifier
            .size(size)
            .clip(shape)
            .then(
                if (swatch != null) Modifier.background(swatch.container)
                else Modifier.background(palette.courseColors { it.container }),
            ),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = entry.icon(),
            contentDescription = null,
            tint = swatch?.onContainer ?: MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.size(22.dp),
        )
    }
}

/** A small dot in [entry]'s colour, or in the course colours mixed where it has none, for chips naming a calendar. */
@Composable
fun CalendarDot(entry: CatalogCalendar, modifier: Modifier = Modifier, size: Dp = 18.dp) {
    val palette = LocalEventPalette.current
    val swatch = palette.swatchOf(entry)
    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .then(
                if (swatch != null) Modifier.background(swatch.accent)
                else Modifier.background(palette.courseColors { it.accent }),
            ),
    )
}

/**
 * The colour choice of the calendar editor: the calendar's default ([defaultLabel], previewed with
 * [defaultSwatch], or with the course colours when null) above the 16 colours of the pool. Each
 * colour is a dot, the chosen one ringed and checked.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ColorSwatchPicker(
    selected: CalendarColorKey?,
    defaultLabel: String,
    defaultSwatch: EventColorVariant?,
    onSelect: (CalendarColorKey?) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val palette = LocalEventPalette.current
    val haptic = rememberHapticManager()
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        FilterChip(
            selected = selected == null,
            onClick = { haptic.tap(); onSelect(null) },
            enabled = enabled,
            label = { Text(defaultLabel) },
            leadingIcon = {
                Box(
                    modifier = Modifier
                        .size(18.dp)
                        .clip(CircleShape)
                        .then(
                            if (defaultSwatch != null) Modifier.background(defaultSwatch.accent)
                            else Modifier.background(palette.courseColors { it.accent }),
                        ),
                )
            },
            modifier = Modifier.testTag(CalendarsTestTags.COLOR_DEFAULT),
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            CalendarColorKey.entries.forEach { key ->
                val swatch = palette.swatchOf(key)
                val label = stringResource(key.labelRes())
                val chosen = key == selected
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .selectable(
                            selected = chosen,
                            enabled = enabled,
                            role = Role.RadioButton,
                            onClick = { haptic.tap(); onSelect(key) },
                        )
                        .semantics { contentDescription = label }
                        .testTag(CalendarsTestTags.color(key)),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .then(
                                if (chosen) Modifier.border(2.dp, MaterialTheme.colorScheme.onSurface, CircleShape)
                                else Modifier,
                            )
                            .padding(if (chosen) 5.dp else 3.dp)
                            .background(swatch.accent, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (chosen) {
                            Icon(
                                imageVector = Icons.Rounded.Check,
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}
