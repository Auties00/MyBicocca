package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.calendar.CalendarTestTags
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarViewMode
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

private val BottomEdgePadding = 16.dp
private val EndEdgePadding = 16.dp
private val SnackbarClearance = 80.dp

/**
 * "Nuovo evento" extended FAB of the calendar tab. It renders in its own popup window pinned to
 * the bottom-end corner above the navigation bar, floating over every view mode without being
 * clipped by their scrolling content; because a popup escapes all in-content covers, the caller
 * decides when it may show at all. In month mode it shrinks and fades with [agendaProgress], out
 * of the agenda sheet's way as the sheet expands.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun NewEventFab(
    viewMode: CalendarViewMode,
    agendaProgress: Float,
    bottomNavBarPadding: PaddingValues,
    onNewEvent: () -> Unit,
    modifier: Modifier = Modifier,
    snackbarShowing: Boolean = false,
) {
    val haptic = rememberHapticManager()
    val agendaInverse = if (viewMode == CalendarViewMode.MONTH) {
        (1f - agendaProgress).coerceIn(0f, 1f)
    } else 1f

    val density = LocalDensity.current
    // Rises above a snackbar instead of covering it.
    val lift by animateDpAsState(
        targetValue = if (snackbarShowing) SnackbarClearance else 0.dp,
        animationSpec = MaterialTheme.motionScheme.defaultSpatialSpec(),
        label = "fab_lift",
    )
    val bottomMarginPx = with(density) {
        (bottomNavBarPadding.calculateBottomPadding() + BottomEdgePadding + lift).toPx().toInt()
    }
    val endMarginPx = with(density) { EndEdgePadding.toPx().toInt() }
    val positionProvider = remember(bottomMarginPx, endMarginPx) {
        FabPositionProvider(endMarginPx, bottomMarginPx)
    }

    Popup(
        popupPositionProvider = positionProvider,
        properties = PopupProperties(focusable = false, clippingEnabled = false),
    ) {
        val scheme = MaterialTheme.colorScheme
        val dark = LocalDarkTheme.current
        ExtendedFloatingActionButton(
            onClick = { haptic.tap(); onNewEvent() },
            containerColor = if (dark) scheme.primaryContainer else scheme.primary,
            contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
            icon = { Icon(imageVector = Icons.Rounded.Add, contentDescription = null) },
            text = { Text(stringResource(R.string.calendar_new_event)) },
            modifier = modifier
                .graphicsLayer {
                    scaleX = agendaInverse
                    scaleY = agendaInverse
                    alpha = agendaInverse
                    transformOrigin = TransformOrigin(1f, 1f)
                }
                .testTag(CalendarTestTags.NEW_EVENT),
        )
    }
}

private class FabPositionProvider(
    private val endMarginPx: Int,
    private val bottomMarginPx: Int,
) : PopupPositionProvider {
    override fun calculatePosition(
        anchorBounds: IntRect,
        windowSize: IntSize,
        layoutDirection: LayoutDirection,
        popupContentSize: IntSize,
    ): IntOffset = IntOffset(
        x = windowSize.width - popupContentSize.width - endMarginPx,
        y = windowSize.height - popupContentSize.height - bottomMarginPx,
    )
}
