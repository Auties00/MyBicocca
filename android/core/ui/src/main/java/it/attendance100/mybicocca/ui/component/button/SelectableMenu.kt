package it.attendance100.mybicocca.ui.component.button

import android.content.res.Configuration
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.DropdownMenuGroup
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.MenuItemColors
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/** Matches the 4.dp Material leaves beside each item; its own default leaves 2.dp above and below. */
val SelectableMenuPadding = PaddingValues(vertical = 4.dp)

/** Fills the 48.dp touch target, which would otherwise show as extra space around a shorter item. */
val SelectableMenuItemMinHeight = 48.dp

/** Accent tint for a picked option, softer in dark, where filter chips use the full primaryContainer. */
val softAccentContainer: Color
    @Composable get() {
        val scheme = MaterialTheme.colorScheme
        return if (LocalDarkTheme.current) {
            scheme.primaryContainer.copy(alpha = 0.5f).compositeOver(scheme.surfaceContainerHighest)
        } else {
            scheme.primaryContainer
        }
    }

/** Menu item colours that mark the picked option with the accent rather than Material's tertiary. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun selectableMenuItemColors(): MenuItemColors {
    val content = MaterialTheme.colorScheme.onPrimaryContainer
    return MenuDefaults.selectableItemColors(
        selectedContainerColor = softAccentContainer,
        selectedTextColor = content,
        selectedLeadingIconColor = content,
        selectedTrailingIconColor = content,
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Preview(name = "Selectable menu", showBackground = true)
@Preview(name = "Selectable menu, dark", showBackground = true, uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun SelectableMenuPreview() {
    val dark = (LocalConfiguration.current.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    val options = listOf("Informatica L", "Matematica L")
    BicoccaTheme(dark = dark) {
        Box(Modifier.padding(16.dp).width(160.dp)) {
            DropdownMenuGroup(shapes = MenuDefaults.groupShape(0, 1), contentPadding = SelectableMenuPadding) {
                options.forEachIndexed { index, option ->
                    DropdownMenuItem(
                        selected = index == options.lastIndex,
                        onClick = {},
                        text = { Text(option) },
                        shapes = MenuDefaults.itemShape(index, options.size),
                        colors = selectableMenuItemColors(),
                        modifier = Modifier.heightIn(min = SelectableMenuItemMinHeight),
                    )
                }
            }
        }
    }
}
