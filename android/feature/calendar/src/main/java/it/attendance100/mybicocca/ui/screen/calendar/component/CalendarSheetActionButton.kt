package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/** Height of the calendar sheets' bottom actions. */
private val CalendarSheetActionHeight = 56.dp

/**
 * The calendar sheets' primary bottom action, as the event detail sheet ends: a 56dp filled button
 * in the brand colour (primary in light theme, the softer primary container in dark), a 20dp
 * leading icon, an 8dp gap and the label in SemiBold, with a haptic tap. The event sheet and the
 * stack list ("Apri giorno") share it so the calendar's modals read as one family; [shape] and
 * [contentPadding] let the event sheet set it as the trailing half of a connected pair; a lone
 * action there lets its label wrap ([singleLine] false).
 */
@Composable
fun CalendarSheetActionButton(
    text: String,
    icon: ImageVector,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    shape: Shape = ButtonDefaults.shape,
    contentPadding: PaddingValues = ButtonDefaults.ContentPadding,
    singleLine: Boolean = true,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    Button(
        onClick = { haptic.tap(); onClick() },
        modifier = modifier.height(CalendarSheetActionHeight),
        shape = shape,
        colors = ButtonDefaults.buttonColors(
            containerColor = if (dark) scheme.primaryContainer else scheme.primary,
            contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
        ),
        contentPadding = contentPadding,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            modifier = Modifier.size(20.dp),
        )
        Spacer(Modifier.width(8.dp))
        if (singleLine) {
            Text(text, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        } else {
            Text(text, fontWeight = FontWeight.SemiBold)
        }
    }
}
