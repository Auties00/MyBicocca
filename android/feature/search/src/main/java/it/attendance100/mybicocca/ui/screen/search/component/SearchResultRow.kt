package it.attendance100.mybicocca.ui.screen.search.component

import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.animation.graphics.ExperimentalAnimationGraphicsApi
import androidx.compose.animation.graphics.res.animatedVectorResource
import androidx.compose.animation.graphics.res.rememberAnimatedVectorPainter
import androidx.compose.animation.graphics.vector.AnimatedImageVector
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.withFrameNanos
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.search.matchHighlightRanges
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.search.SearchPreview
import it.attendance100.mybicocca.domain.model.search.SearchToggleId
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.ui.component.shape.OrganicShapes
import it.attendance100.mybicocca.ui.theme.LocalThemeReveal
import it.attendance100.mybicocca.ui.theme.accentText
import it.attendance100.mybicocca.ui.theme.prepareThemeReveal

/**
 * One result segment of a category group. Supports the 3-tier expressive preview system:
 * - Inline right Material shape stamp or dual-zone interactive [Switch] (Tier 1)
 * - Inline right tonal live-value pill (Tier 2)
 * - Full-width below-text rich preview card when [expandTier3] is true (Tier 3)
 */
@Composable
fun SearchResultRow(
    icon: ImageVector,
    title: String,
    subtitle: String?,
    query: String,
    shape: Shape,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    accent: Boolean = false,
    isDirectAction: Boolean = false,
    preview: SearchPreview? = null,
    expandTier3: Boolean = false,
    wholeRowToggle: Boolean = false,
    onTogglePreference: ((SearchToggleId, Boolean) -> Unit)? = null,
    onPromptInteractiveToggle: (() -> Unit)? = null,
    studentBadgeSlot: (@Composable (CareerId, BadgeCardTheme, it.attendance100.mybicocca.domain.model.search.BadgeField?) -> Unit)? = null,
    themePreviewSlot: (@Composable (it.attendance100.mybicocca.domain.model.settings.AppTheme, Boolean) -> Unit)? = null,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val isPaletteRow = preview is SearchPreview.PaletteShapesPill
    val isActivePalette = (preview as? SearchPreview.PaletteShapesPill)?.isActive == true
    val directAction = isDirectAction ||
        isPaletteRow ||
        preview is SearchPreview.ToggleSwitch ||
        preview is SearchPreview.BadgeFieldCard ||
        (preview as? SearchPreview.Pill)?.copyPayload != null
    val context = LocalContext.current
    val copiedMessage = stringResource(R.string.search_preview_copied)
    val tapState = rememberSearchRowTapState()
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val iconBedShape: Shape = if (directAction) OrganicShapes.SmoothCookie6 else RoundedCornerShape(14.dp)
    val iconBedColor = if (directAction || accent || isActivePalette) {
        scheme.primaryContainer
    } else {
        scheme.surfaceContainerHigh
    }
    val iconTint = if (directAction || accent || isActivePalette) {
        scheme.onPrimaryContainer
    } else {
        scheme.onSurfaceVariant
    }
    val reveal = if (isPaletteRow) LocalThemeReveal.current else null
    val view = LocalView.current
    var rowCenter by remember { mutableStateOf(Offset.Zero) }
    val actionClickLabel = if (directAction) {
        stringResource(R.string.search_badge_palette_apply)
    } else {
        null
    }

    Surface(
        onClick = {
            haptic.tap()
            if (isPaletteRow && !isActivePalette && reveal != null) {
                if (reveal.acceptChange()) {
                    reveal.reveal(view, rowCenter) { onClick() }
                }
            } else if (!tapState.handleInPlaceTap(preview, wholeRowToggle, context, copiedMessage)) {
                onClick()
            }
        },
        interactionSource = interactionSource,
        shape = shape,
        color = scheme.surfaceContainerLow,
        modifier = modifier
            .fillMaxWidth()
            .then(
                if (actionClickLabel != null) {
                    Modifier.semantics { onClick(label = actionClickLabel, action = null) }
                } else {
                    Modifier
                },
            )
            .onGloballyPositioned { rowCenter = it.boundsInWindow().center }
            .then(if (isPaletteRow) Modifier.prepareThemeReveal(reveal, view) else Modifier),
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .background(iconBedColor, iconBedShape),
                    contentAlignment = Alignment.Center,
                ) {
                    val hapticToggle = (preview as? SearchPreview.ToggleSwitch)
                        ?.takeIf { it.toggleId == SearchToggleId.Haptics }
                    if (hapticToggle != null) {
                        HapticToggleIcon(checked = hapticToggle.checked, tint = iconTint)
                    } else {
                        Icon(
                            imageVector = icon,
                            contentDescription = null,
                            tint = iconTint,
                            modifier = Modifier.size(21.dp),
                        )
                    }
                }
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .padding(start = 16.dp),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            text = highlightedTitle(title, query, scheme.accentText()),
                            style = MaterialTheme.typography.bodyLarge,
                            color = scheme.onSurface,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        if (isActivePalette) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(100))
                                    .background(scheme.primaryContainer)
                                    .padding(horizontal = 8.dp, vertical = 2.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = stringResource(R.string.search_badge_palette_active),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = scheme.onPrimaryContainer,
                                    textAlign = TextAlign.Center,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                    if (subtitle != null) {
                        Text(
                            text = highlightedTitle(subtitle, query, scheme.accentText()),
                            style = MaterialTheme.typography.bodyMedium,
                            color = scheme.onSurfaceVariant,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                SearchInlinePreviewSlot(
                    preview = preview,
                    expandTier3 = expandTier3,
                    animateMorphOnEntry = false,
                    tapState = tapState,
                    wholeRowToggle = wholeRowToggle,
                    onTogglePreference = onTogglePreference,
                    onPromptInteractiveToggle = onPromptInteractiveToggle,
                    themePreviewSlot = themePreviewSlot,
                )
            }
            SearchBelowTextPreviewSlot(
                preview = preview,
                expandTier3 = expandTier3,
                studentBadgeSlot = studentBadgeSlot,
                tapState = tapState,
                pressed = pressed,
            )
        }
    }
}

/**
 * The haptics row icon: when the setting flips, the phone tilts and buzzes while its vibration
 * waves ripple out (on) or fold back in (off), then it settles upright.
 */
@OptIn(ExperimentalAnimationGraphicsApi::class)
@Composable
internal fun HapticToggleIcon(checked: Boolean, tint: Color, size: Dp = 21.dp) {
    var shownChecked by remember { mutableStateOf(checked) }
    var atEnd by remember { mutableStateOf(true) }
    LaunchedEffect(checked) {
        if (checked == shownChecked) return@LaunchedEffect
        shownChecked = checked
        atEnd = false
        withFrameNanos { }
        atEnd = true
    }
    val avd = AnimatedImageVector.animatedVectorResource(
        if (shownChecked) R.drawable.avd_haptic_on else R.drawable.avd_haptic_off,
    )
    Icon(
        painter = rememberAnimatedVectorPainter(avd, atEnd),
        contentDescription = null,
        tint = tint,
        modifier = Modifier.size(size),
    )
}

/**
 * Text whose query-matched chars light up (bold + primary) so the user sees WHY the row matched
 * across both titles and secondary subtitles/codes.
 */
@Composable
fun highlightedTitle(title: String, query: String, highlightColor: Color): AnnotatedString =
    remember(title, query, highlightColor) {
        val ranges = if (query.isBlank()) null else matchHighlightRanges(query, title)
        if (ranges.isNullOrEmpty()) {
            AnnotatedString(title)
        } else {
            buildAnnotatedString {
                append(title)
                val style = SpanStyle(fontWeight = FontWeight.Bold, color = highlightColor)
                for (range in ranges) {
                    val start = range.first.coerceIn(0, title.length)
                    val end = (range.last + 1).coerceIn(start, title.length)
                    if (end > start) addStyle(style, start, end)
                }
            }
        }
    }
