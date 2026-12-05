package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FloatingActionButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MediumFloatingActionButton
import androidx.compose.material3.PlainTooltip
import androidx.compose.material3.Text
import androidx.compose.material3.TooltipAnchorPosition
import androidx.compose.material3.TooltipBox
import androidx.compose.material3.TooltipDefaults
import androidx.compose.material3.rememberTooltipState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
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

private val BottomEdgePadding = 16.dp
private val EndEdgePadding = 16.dp

/**
 * The calendar tab's FAB, opening Calendari. It renders in its own popup pinned bottom-end above
 * the navigation bar, so no view mode's scrolling content clips it; because a popup escapes every
 * in-content cover, the caller decides when it may show at all. In month mode it shrinks and fades
 * with [agendaProgress] to get out of the agenda sheet's way. A badge dot says some calendars are
 * hidden, which explains missing events.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun CalendarsFab(
    viewMode: CalendarViewMode,
    anyHidden: Boolean,
    agendaProgress: Float,
    bottomNavBarPadding: PaddingValues,
    onClick: () -> Unit,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val title = stringResource(R.string.calendars_title)
    val label = if (anyHidden) "$title, ${stringResource(R.string.calendars_some_hidden)}" else title
    val agendaInverse = if (viewMode == CalendarViewMode.MONTH) {
        (1f - agendaProgress).coerceIn(0f, 1f)
    } else 1f

    val density = LocalDensity.current
    val bottomMarginPx = with(density) {
        (bottomNavBarPadding.calculateBottomPadding() + BottomEdgePadding).toPx().toInt()
    }
    val endMarginPx = with(density) { EndEdgePadding.toPx().toInt() }
    val positionProvider = remember(bottomMarginPx, endMarginPx) {
        FabPositionProvider(endMarginPx, bottomMarginPx)
    }

    Popup(
        popupPositionProvider = positionProvider,
        properties = PopupProperties(focusable = false, clippingEnabled = false),
    ) {
        TooltipBox(
            positionProvider = TooltipDefaults.rememberTooltipPositionProvider(TooltipAnchorPosition.Above),
            tooltip = { PlainTooltip { Text(title) } },
            state = rememberTooltipState(),
            modifier = Modifier.graphicsLayer {
                scaleX = agendaInverse
                scaleY = agendaInverse
                alpha = agendaInverse
            },
        ) {
            MediumFloatingActionButton(
                onClick = { haptic.tap(); onClick() },
                containerColor = scheme.primaryContainer,
                contentColor = scheme.onPrimaryContainer,
                modifier = Modifier
                    .semantics { contentDescription = label }
                    .testTag(CalendarTestTags.CALENDARS_FAB),
            ) {
                BadgedBox(
                    badge = {
                        if (anyHidden) Badge(containerColor = scheme.primary)
                    },
                ) {
                    Icon(
                        imageVector = Icons.Outlined.Tune,
                        contentDescription = null,
                        modifier = Modifier.size(FloatingActionButtonDefaults.MediumIconSize),
                    )
                }
            }
        }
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
