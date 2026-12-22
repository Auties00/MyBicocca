package it.attendance100.mybicocca.ui.screen.calendar.component

import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import androidx.compose.ui.unit.dp
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.Alignment
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.background
import android.content.res.Configuration
import androidx.compose.material.icons.Icons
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
    expanded: Boolean = true,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    ExtendedFloatingActionButton(
        onClick = { haptic.tap(); onClick() },
        containerColor = scheme.primaryContainer,
        contentColor = scheme.onPrimaryContainer,
        expanded = expanded,
        icon = { CalendarSettingsIcon(badgeColor = scheme.primaryContainer) },
        text = { Text(stringResource(R.string.calendars_edit)) },
        modifier = modifier.testTag(CalendarTestTags.CALENDARS_FAB),
    )
}

/** A calendar with a small gear in its corner: the calendars' settings, not a single event. */
@Composable
private fun CalendarSettingsIcon(badgeColor: Color) {
    Box(modifier = Modifier.size(24.dp)) {
        Icon(imageVector = Icons.Outlined.CalendarToday, contentDescription = stringResource(R.string.calendars_edit), modifier = Modifier.size(22.dp))
        Box(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .offset(x = 3.dp, y = 3.dp)
                .size(14.dp)
                .background(badgeColor, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(imageVector = Icons.Outlined.Settings, contentDescription = null, modifier = Modifier.size(12.dp))
        }
    }
}

@Preview(name = "Calendars FAB, extended")
@Preview(name = "Calendars FAB, collapsed, dark", uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun CalendarsFabPreview() {
    val dark = (LocalConfiguration.current.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    BicoccaTheme(dark = dark) {
        Box(modifier = Modifier.padding(16.dp)) { CalendarsFab(onClick = {}, expanded = !dark) }
    }
}
