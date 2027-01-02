package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.calendar.ext.visibleWeekDays
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.time.LocalDate
import java.time.format.TextStyle

/**
 * One week as a row of seven equal-width cells, each a narrow weekday initial over the
 * day number. Cells become individually tappable when [onSelect] is provided, and the
 * optional leading spacer keeps the row aligned with a timeline's hour gutter. The strip
 * paints no selection of its own — the day view slides its own highlight under it.
 *
 * @param highlightOf How much of the highlight lies under a day, from 0 to 1. The day's text takes
 *   the highlight's content color by that much. It is read while drawing, so it may follow a swipe.
 */
@Composable
fun DayStrip(
    modifier: Modifier = Modifier,
    weekStart: LocalDate,
    onSelect: ((LocalDate) -> Unit)? = null,
    contentPadding: PaddingValues = PaddingValues(horizontal = 14.dp),
    leadingSpacerWidth: Dp = 32.dp,
    highlightOf: (LocalDate) -> Float = { 0f },
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val onHighlight = if (LocalDarkTheme.current) scheme.onPrimaryContainer else scheme.onPrimary
    val days = remember(weekStart) { visibleWeekDays(weekStart) }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(contentPadding),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        if (leadingSpacerWidth > 0.dp) {
            Spacer(Modifier.width(leadingSpacerWidth))
        }
        days.forEach { day ->
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clip(CircleShape)
                    .then(if (onSelect != null) Modifier.clickable { haptic.tap(); onSelect(day) } else Modifier)
                    .padding(vertical = 4.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                BasicText(
                    text = dayShort(day),
                    style = LocalTextStyle.current.copy(
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Medium,
                        letterSpacing = 0.3.sp,
                    ),
                    color = { lerp(scheme.onSurfaceVariant, onHighlight, highlightOf(day)) },
                )
                Spacer(Modifier.height(4.dp))
                BasicText(
                    text = day.dayOfMonth.toString(),
                    style = LocalTextStyle.current.copy(fontSize = 14.sp, fontWeight = FontWeight.Medium),
                    color = { lerp(scheme.onSurface, onHighlight, highlightOf(day)) },
                )
            }
        }
    }
}

@Composable
private fun dayShort(day: LocalDate): String =
    day.dayOfWeek.getDisplayName(TextStyle.NARROW_STANDALONE, currentLocale())
        .uppercase(currentLocale())
