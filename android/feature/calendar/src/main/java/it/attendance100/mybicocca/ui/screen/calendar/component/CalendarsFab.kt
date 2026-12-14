package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.calendar.CalendarTestTags

/**
 * The calendar tab's primary action, opening Calendari so the student can choose which
 * calendars show, recolour sources, share or add folders, and manage courses. Matches the
 * standard extended FAB used on E-learning and Map so every tab shares one look and shadow.
 */
@Composable
fun CalendarsFab(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    ExtendedFloatingActionButton(
        onClick = { haptic.tap(); onClick() },
        containerColor = scheme.primaryContainer,
        contentColor = scheme.onPrimaryContainer,
        icon = {
            Icon(
                imageVector = Icons.Outlined.Edit,
                contentDescription = null,
            )
        },
        text = { Text(stringResource(R.string.calendars_edit)) },
        modifier = modifier.testTag(CalendarTestTags.CALENDARS_FAB),
    )
}
