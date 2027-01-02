package it.attendance100.mybicocca.ui.screen.search.component

import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.search.SearchPreview
import it.attendance100.mybicocca.domain.model.search.SearchToggleId
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.ui.theme.accentText

/**
 * Hero treatment for a confident best match: bigger frame, expressive corner, colored icon bed,
 * "Miglior risultato" overline, live Tier 1/2/3 preview (always expanding Tier-3 visual cards!),
 * and trailing action or forward arrow.
 */
@Composable
fun TopHitCard(
    icon: ImageVector,
    title: String,
    subtitle: String?,
    query: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    preview: SearchPreview? = null,
    wholeRowToggle: Boolean = false,
    onTogglePreference: ((SearchToggleId, Boolean) -> Unit)? = null,
    onPromptInteractiveToggle: (() -> Unit)? = null,
    studentBadgeSlot: (@Composable (CareerId, BadgeCardTheme, it.attendance100.mybicocca.domain.model.search.BadgeField?) -> Unit)? = null,
    themePreviewSlot: (@Composable (it.attendance100.mybicocca.domain.model.settings.AppTheme, Boolean) -> Unit)? = null,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val context = LocalContext.current
    val copiedMessage = stringResource(R.string.search_preview_copied)
    val tapState = rememberSearchRowTapState()
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    Surface(
        onClick = {
            haptic.tap()
            if (!tapState.handleInPlaceTap(preview, wholeRowToggle, context, copiedMessage)) onClick()
        },
        interactionSource = interactionSource,
        shape = RoundedCornerShape(24.dp),
        color = scheme.surfaceContainer,
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(56.dp)
                        .background(scheme.primaryContainer, RoundedCornerShape(18.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    val hapticToggle = (preview as? SearchPreview.ToggleSwitch)
                        ?.takeIf { it.toggleId == SearchToggleId.Haptics }
                    if (hapticToggle != null) {
                        HapticToggleIcon(checked = hapticToggle.checked, tint = scheme.onPrimaryContainer, size = 28.dp)
                    } else {
                        Icon(
                            imageVector = icon,
                            contentDescription = null,
                            tint = scheme.onPrimaryContainer,
                            modifier = Modifier.size(28.dp),
                        )
                    }
                }
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .padding(start = 16.dp, end = 8.dp),
                ) {
                    Text(
                        text = stringResource(R.string.search_top_hit),
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = scheme.accentText(),
                    )
                    Text(
                        text = highlightedTitle(title, query, scheme.accentText()),
                        style = MaterialTheme.typography.titleMedium,
                        color = scheme.onSurface,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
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
                    expandTier3 = true,
                    animateMorphOnEntry = true,
                    tapState = tapState,
                    wholeRowToggle = wholeRowToggle,
                    onTogglePreference = onTogglePreference,
                    onPromptInteractiveToggle = onPromptInteractiveToggle,
                    themePreviewSlot = themePreviewSlot,
                )
                if (preview !is SearchPreview.ToggleSwitch &&
                    preview !is SearchPreview.InlineThemePhone &&
                    preview !is SearchPreview.PaletteShapesPill &&
                    preview !is SearchPreview.DrawableBadge &&
                    preview !is SearchPreview.CoffeecAppFob &&
                    preview !is SearchPreview.UnpaidTaxesCard &&
                    preview !is SearchPreview.BadgeFieldCard
                ) {
                    Spacer(Modifier.width(8.dp))
                    Icon(
                        imageVector = Icons.AutoMirrored.Outlined.ArrowForward,
                        contentDescription = null,
                        tint = scheme.onSurfaceVariant,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
            SearchBelowTextPreviewSlot(
                preview = preview,
                expandTier3 = true,
                studentBadgeSlot = studentBadgeSlot,
                tapState = tapState,
                pressed = pressed,
            )
        }
    }
}
