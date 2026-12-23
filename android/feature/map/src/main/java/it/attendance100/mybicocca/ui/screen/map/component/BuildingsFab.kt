package it.attendance100.mybicocca.ui.screen.map.component

import android.content.res.Configuration
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Apartment
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.theme.BicoccaTheme

/** The map tab's primary action, opening the list of buildings. */
@Composable
internal fun BuildingsFab(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    expanded: Boolean = true,
) {
    val label = stringResource(R.string.map_view_buildings)
    ExtendedFloatingActionButton(
        onClick = onClick,
        expanded = expanded,
        icon = { Icon(Icons.Outlined.Apartment, contentDescription = label) },
        text = { Text(label) },
        modifier = modifier,
    )
}

@Preview(name = "Buildings FAB, extended")
@Preview(name = "Buildings FAB, collapsed, dark", uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun BuildingsFabPreview() {
    val dark = (LocalConfiguration.current.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    BicoccaTheme(dark = dark) {
        Box(modifier = Modifier.padding(16.dp)) { BuildingsFab(onClick = {}, expanded = !dark) }
    }
}
