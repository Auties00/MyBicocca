package it.attendance100.mybicocca.ui.component.button

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenuGroup
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.DropdownMenuPopup
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.Spacer
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.rememberHapticManager

/**
 * A sheet's list filter in its header: a small tonal button naming the current choice, opening an
 * M3 Expressive menu with one selectable item per choice and its count on the trailing side.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun <T> SheetFilterDropdown(
    options: List<T>,
    selected: T,
    onSelect: (T) -> Unit,
    label: @Composable (T) -> String,
    count: (T) -> Int,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    var open by remember { mutableStateOf(false) }
    val arrowTurn by animateFloatAsState(
        targetValue = if (open) 180f else 0f,
        animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(),
        label = "filter_arrow",
    )
    Box(modifier) {
        FilledTonalButton(
            onClick = { haptic.tap(); open = true },
            shapes = ButtonDefaults.shapes(),
            colors = ButtonDefaults.filledTonalButtonColors(
                containerColor = scheme.surfaceContainerHighest,
                contentColor = scheme.onSurface,
            ),
            contentPadding = ButtonDefaults.SmallContentPadding,
            modifier = Modifier
                .heightIn(min = 40.dp)
                .semantics { role = Role.DropdownList },
        ) {
            Text(label(selected), style = MaterialTheme.typography.labelLarge)
            Spacer(Modifier.width(ButtonDefaults.IconSpacing))
            Icon(
                imageVector = Icons.Outlined.KeyboardArrowDown,
                contentDescription = null,
                modifier = Modifier
                    .size(ButtonDefaults.SmallIconSize)
                    .rotate(arrowTurn),
            )
        }
        DropdownMenuPopup(expanded = open, onDismissRequest = { open = false }) {
            DropdownMenuGroup(shapes = MenuDefaults.groupShape(0, 1)) {
                options.forEachIndexed { index, option ->
                    val isSelected = option == selected
                    DropdownMenuItem(
                        selected = isSelected,
                        onClick = {
                            haptic.tap()
                            open = false
                            onSelect(option)
                        },
                        text = { Text(label(option)) },
                        shapes = MenuDefaults.itemShape(index, options.size),
                        leadingIcon = if (isSelected) {
                            { Icon(Icons.Outlined.Check, contentDescription = null) }
                        } else {
                            null
                        },
                        trailingIcon = { Text(count(option).toString()) },
                    )
                }
            }
        }
    }
}
