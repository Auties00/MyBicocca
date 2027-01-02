package it.attendance100.mybicocca.ui.screen.search.component

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Article
import androidx.compose.material.icons.automirrored.outlined.Assignment
import androidx.compose.material.icons.automirrored.outlined.InsertDriveFile
import androidx.compose.material.icons.outlined.Book
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.FolderZip
import androidx.compose.material.icons.outlined.Forum
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.MusicNote
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material.icons.outlined.Quiz
import androidx.compose.material.icons.outlined.Slideshow
import androidx.compose.material.icons.outlined.TableChart
import androidx.compose.material.icons.outlined.Videocam
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.DarkMode
import androidx.compose.material.icons.outlined.FileOpen
import androidx.compose.material.icons.outlined.LightMode
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.SettingsBrightness
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.Stable
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.State
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.Matrix
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asComposePath
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.graphics.shapes.Morph
import androidx.graphics.shapes.toPath
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.search.BadgeField
import it.attendance100.mybicocca.domain.model.search.CourseMaterialKind
import it.attendance100.mybicocca.domain.model.search.SearchPreview
import it.attendance100.mybicocca.domain.model.search.SearchStampGlyph
import it.attendance100.mybicocca.domain.model.search.SearchStampShape
import it.attendance100.mybicocca.domain.model.search.SearchStampTone
import it.attendance100.mybicocca.domain.model.search.SearchToggleId
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.domain.model.settings.ThemeMode
import it.attendance100.mybicocca.ui.component.brand.CoffeecAppFobArt
import it.attendance100.mybicocca.ui.component.code.ReadOnlyCodeBoxes
import it.attendance100.mybicocca.ui.component.image.MensaBarcodeImage
import it.attendance100.mybicocca.ui.component.shape.DynamicCard
import it.attendance100.mybicocca.ui.component.shape.OrganicShapes
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.LocalThemeReveal
import it.attendance100.mybicocca.ui.theme.colorScheme
import it.attendance100.mybicocca.ui.theme.prepareThemeReveal
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * Renders the right-inline preview slot (Tier 1 ShapeStamp, Tier 1 Dual-Zone Switch, Tier 2 Pill,
 * or the compact density-gated fallback pill of a Tier 3 preview).
 */
/** Draws a language's flag for a [SearchPreview.LanguageFlag]; the app provides the artwork. */
val LocalSearchLanguageFlag = staticCompositionLocalOf<(@Composable (String) -> Unit)?> { null }

/**
 * Routes a result row's tap when it acts in place rather than navigating: a copy row copies its
 * value, and an action row whose switch is its whole purpose toggles it.
 */
@Stable
class SearchRowTapState {
    /** Bumped on every copy, so the preview can replay its copied feedback. */
    var copyToken by mutableIntStateOf(0)
        private set
    internal var toggle: (() -> Unit)? = null

    /** Handles the tap in place when [preview] calls for it; returns whether it did. */
    fun handleInPlaceTap(
        preview: SearchPreview?,
        wholeRowToggle: Boolean,
        context: Context,
        copiedMessage: String,
    ): Boolean {
        if (preview is SearchPreview.BadgeFieldCard) {
            val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cb.setPrimaryClip(ClipData.newPlainText(preview.field.name, preview.value))
            Toast.makeText(context, copiedMessage, Toast.LENGTH_SHORT).show()
            copyToken++
            return true
        }
        val toggleNow = toggle
        if (wholeRowToggle && preview is SearchPreview.ToggleSwitch && toggleNow != null) {
            toggleNow()
            return true
        }
        return false
    }
}

@Composable
fun rememberSearchRowTapState(): SearchRowTapState = remember { SearchRowTapState() }

@Composable
fun SearchInlinePreviewSlot(
    preview: SearchPreview?,
    expandTier3: Boolean,
    animateMorphOnEntry: Boolean = false,
    tapState: SearchRowTapState? = null,
    wholeRowToggle: Boolean = false,
    onTogglePreference: ((SearchToggleId, Boolean) -> Unit)? = null,
    onPromptInteractiveToggle: (() -> Unit)? = null,
    themePreviewSlot: (@Composable (it.attendance100.mybicocca.domain.model.settings.AppTheme, Boolean) -> Unit)? = null,
) {
    when (preview) {
        null -> Unit
        is SearchPreview.ShapeStamp -> {
            Spacer(Modifier.width(10.dp))
            SearchShapeStampBadge(
                stamp = preview,
                animateMorphOnEntry = animateMorphOnEntry,
            )
        }

        is SearchPreview.ToggleSwitch -> {
            Spacer(Modifier.width(10.dp))
            SearchSplitActionSwitch(
                toggle = preview,
                onTogglePreference = onTogglePreference,
                onPromptInteractiveToggle = onPromptInteractiveToggle,
                tapState = tapState,
                wholeRow = wholeRowToggle,
            )
        }

        is SearchPreview.Pill -> {
            Spacer(Modifier.width(10.dp))
            SearchValuePill(pill = preview)
        }

        is SearchPreview.DrawableBadge -> {
            Spacer(Modifier.width(10.dp))
            SearchDrawableBadge(
                drawableRes = preview.drawableRes,
                tintWithPrimary = preview.tintWithPrimary,
            )
        }

        is SearchPreview.LanguageFlag -> {
            val flag = LocalSearchLanguageFlag.current
            if (flag != null) {
                Spacer(Modifier.width(10.dp))
                Box(contentAlignment = Alignment.BottomEnd) {
                    flag(preview.languageTag)
                    if (preview.isActive) {
                        Box(
                            modifier = Modifier
                                .offset(x = 5.dp, y = 5.dp)
                                .size(18.dp)
                                .clip(CircleShape)
                                .background(MaterialTheme.colorScheme.primary),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Check,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.onPrimary,
                                modifier = Modifier.size(12.dp),
                            )
                        }
                    }
                }
            }
        }

        is SearchPreview.CoffeecAppFob -> {
            Spacer(Modifier.width(10.dp))
            CoffeecAppFobArt(modifier = Modifier.height(46.dp))
        }

        is SearchPreview.PaletteShapesPill -> {
            Spacer(Modifier.width(10.dp))
            SearchPaletteShapesPill(appTheme = preview.appTheme)
        }

        is SearchPreview.InlineThemePhone -> {
            Spacer(Modifier.width(10.dp))
            SearchInlineThemePhone(
                appTheme = preview.appTheme,
                themeMode = preview.themeMode,
                themePreviewSlot = themePreviewSlot,
            )
        }

        is SearchPreview.UnpaidTaxesCard -> {
            if (preview.receipts.isNotEmpty()) {
                Spacer(Modifier.width(10.dp))
                SearchInlineTaxReceipts(card = preview)
            }
        }

        is SearchPreview.CourseMaterial -> {
            Spacer(Modifier.width(10.dp))
            CourseMaterialBadge(kind = preview.kind, highlighted = preview.highlighted)
        }

        is SearchPreview.CourseResourceCard -> {
            if (!expandTier3) {
                Spacer(Modifier.width(10.dp))
                CourseMaterialBadge(kind = preview.kind, highlighted = preview.isDirectOpen)
            }
        }

        is SearchPreview.Tier3 -> {
            if (!expandTier3 && !preview.compactFallbackText.isNullOrBlank()) {
                Spacer(Modifier.width(10.dp))
                SearchValuePill(
                    pill = SearchPreview.Pill(
                        text = preview.compactFallbackText!!,
                        monospace = preview is SearchPreview.SupportCodeCard ||
                            preview is SearchPreview.StudentBadgeCard,
                        tone = SearchStampTone.Secondary,
                    ),
                )
            }
        }
    }
}

/**
 * Renders the full-width below-text Tier-3 visual preview card when [expandTier3] is true.
 */
@Composable
fun SearchBelowTextPreviewSlot(
    preview: SearchPreview?,
    expandTier3: Boolean,
    studentBadgeSlot: (@Composable (CareerId, BadgeCardTheme, BadgeField?) -> Unit)? = null,
    tapState: SearchRowTapState? = null,
    pressed: Boolean = false,
) {
    if (!expandTier3 || preview !is SearchPreview.Tier3) return
    Spacer(Modifier.height(10.dp))
    when (preview) {
        is SearchPreview.ThemeCard -> ThemePreviewCard(preview)
        is SearchPreview.SupportCodeCard -> SupportCodePreviewCard(preview)
        is SearchPreview.StudentBadgeCard -> StudentBadgePreviewCard(preview, studentBadgeSlot)
        is SearchPreview.BadgeFieldCard -> BadgeFieldPreviewCard(
            card = preview,
            copyToken = tapState?.copyToken ?: 0,
            pressed = pressed,
            studentBadgeSlot = studentBadgeSlot,
        )
        is SearchPreview.CourseResourceCard -> CourseResourcePreviewCard(preview)
        is SearchPreview.StaffContactCard -> StaffContactPreviewCard(preview)
        is SearchPreview.MensaOrderCard -> MensaOrderPreviewCard(preview)
        is SearchPreview.EventDetailCard -> EventDetailPreviewCard(preview)
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun SearchShapeStampBadge(
    stamp: SearchPreview.ShapeStamp,
    animateMorphOnEntry: Boolean,
) {
    val (container, onContainer) = stamp.tone.colors()
    val morphProgress = remember { Animatable(if (animateMorphOnEntry) 0f else 1f) }
    LaunchedEffect(animateMorphOnEntry, stamp.shape) {
        if (animateMorphOnEntry) {
            morphProgress.snapTo(0f)
            morphProgress.animateTo(
                targetValue = 1f,
                animationSpec = spring(
                    dampingRatio = Spring.DampingRatioMediumBouncy,
                    stiffness = Spring.StiffnessMediumLow,
                ),
            )
        }
    }

    val shape: Shape = when (stamp.shape) {
        SearchStampShape.Sunny -> {
            if (animateMorphOnEntry) {
                val morph = remember { Morph(MaterialShapes.Circle, MaterialShapes.Sunny) }
                remember(morphProgress.value) { NormalizedMorphShape(morph, morphProgress.value) }
            } else {
                val morph = remember { Morph(MaterialShapes.Sunny, MaterialShapes.Sunny) }
                remember { NormalizedMorphShape(morph, 1f) }
            }
        }

        SearchStampShape.Cookie6 -> OrganicShapes.SmoothCookie6
        SearchStampShape.Cookie4 -> OrganicShapes.SmoothCookie4
        SearchStampShape.Puffy -> OrganicShapes.Puffy
        SearchStampShape.Circle -> CircleShape
    }

    Box(
        modifier = Modifier
            .size(40.dp)
            .clip(shape)
            .background(container),
        contentAlignment = Alignment.Center,
    ) {
        if (!stamp.text.isNullOrBlank()) {
            Text(
                text = stamp.text!!,
                style = if (stamp.text!!.length >= 3) {
                    MaterialTheme.typography.labelMedium
                } else {
                    MaterialTheme.typography.labelLarge
                },
                fontWeight = FontWeight.Bold,
                color = onContainer,
                maxLines = 1,
            )
        } else if (stamp.glyph != null) {
            Icon(
                imageVector = stamp.glyph!!.icon(),
                contentDescription = null,
                tint = onContainer,
                modifier = Modifier.size(19.dp),
            )
        }
    }
}

/**
 * Trailing switch of a boolean setting hit. On a setting the row body navigates to it and a thin
 * divider sets the switch apart as its own tap target; on an action row ([wholeRow]) the whole
 * row toggles, so the switch only shows the state. The dark mode switch carries a moon or sun.
 */
@Composable
private fun SearchSplitActionSwitch(
    toggle: SearchPreview.ToggleSwitch,
    onTogglePreference: ((SearchToggleId, Boolean) -> Unit)?,
    onPromptInteractiveToggle: (() -> Unit)?,
    tapState: SearchRowTapState? = null,
    wholeRow: Boolean = false,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val isDarkModeToggle = toggle.toggleId == SearchToggleId.DarkMode
    val reveal = if (isDarkModeToggle) LocalThemeReveal.current else null
    val view = LocalView.current
    var switchCenter by remember { mutableStateOf(Offset.Zero) }

    val perform: (Boolean) -> Unit = { next ->
        // Turning haptics on should be felt, though the setting is still off at this tap.
        haptic.tap(force = toggle.toggleId == SearchToggleId.Haptics && next)
        if (toggle.requiresInteractivePrompt) {
            onPromptInteractiveToggle?.invoke()
        } else if (isDarkModeToggle && reveal != null) {
            if (reveal.acceptChange()) {
                reveal.reveal(view, switchCenter) {
                    onTogglePreference?.invoke(toggle.toggleId, next)
                }
            }
        } else {
            onTogglePreference?.invoke(toggle.toggleId, next)
        }
    }
    if (wholeRow && tapState != null) {
        SideEffect { tapState.toggle = { perform(!toggle.checked) } }
    }

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier
            .onGloballyPositioned { switchCenter = it.boundsInWindow().center }
            .then(if (isDarkModeToggle) Modifier.prepareThemeReveal(reveal, view) else Modifier),
    ) {
        if (!wholeRow) {
            VerticalDivider(
                modifier = Modifier.height(26.dp),
                thickness = 1.dp,
                color = scheme.outlineVariant,
            )
        }
        Switch(
            checked = toggle.checked,
            onCheckedChange = if (wholeRow) null else perform,
            thumbContent = if (isDarkModeToggle) {
                {
                    Icon(
                        imageVector = if (toggle.checked) Icons.Outlined.DarkMode else Icons.Outlined.LightMode,
                        contentDescription = null,
                        modifier = Modifier.size(SwitchDefaults.IconSize),
                    )
                }
            } else {
                null
            },
        )
    }
}

@Composable
private fun SearchValuePill(
    pill: SearchPreview.Pill,
) {
    val context = LocalContext.current
    val haptic = rememberHapticManager()
    val copiedMsg = stringResource(R.string.search_preview_copied)
    var justCopied by remember { mutableStateOf(false) }

    LaunchedEffect(justCopied) {
        if (justCopied) {
            delay(1_100L)
            justCopied = false
        }
    }

    val (baseContainer, baseContent) = pill.tone.colors()
    val container by animateColorAsState(
        targetValue = if (justCopied) MaterialTheme.colorScheme.primary else baseContainer,
        label = "pillContainer",
    )
    val content by animateColorAsState(
        targetValue = if (justCopied) MaterialTheme.colorScheme.onPrimary else baseContent,
        label = "pillContent",
    )

    val clickMod = if (pill.copyPayload != null) {
        Modifier.clickable {
            haptic.tap()
            val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cb.setPrimaryClip(ClipData.newPlainText(pill.text, pill.copyPayload))
            justCopied = true
            Toast.makeText(context, copiedMsg, Toast.LENGTH_SHORT).show()
        }
    } else {
        Modifier
    }

    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(100))
            .background(container)
            .then(clickMod)
            .padding(horizontal = 11.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        if (justCopied) {
            Icon(
                imageVector = Icons.Rounded.Check,
                contentDescription = null,
                tint = content,
                modifier = Modifier.size(14.dp),
            )
        }
        Text(
            text = pill.text,
            style = MaterialTheme.typography.labelMedium,
            fontFamily = if (pill.monospace) FontFamily.Monospace else null,
            fontWeight = FontWeight.SemiBold,
            color = content,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ThemePreviewCard(
    card: SearchPreview.ThemeCard,
) {
    val dark = LocalDarkTheme.current
    val targetScheme = card.appTheme.colorScheme(dark)
    val scheme = MaterialTheme.colorScheme
    val modeLabel = when (card.themeMode) {
        ThemeMode.System -> stringResource(R.string.settings_language_system)
        ThemeMode.Light -> stringResource(R.string.settings_theme_mode_light)
        ThemeMode.Dark -> stringResource(R.string.settings_theme_mode_dark)
    }
    val modeIcon = when (card.themeMode) {
        ThemeMode.System -> Icons.Outlined.SettingsBrightness
        ThemeMode.Light -> Icons.Outlined.LightMode
        ThemeMode.Dark -> Icons.Outlined.DarkMode
    }
    val sunnyShape = remember {
        NormalizedMorphShape(Morph(MaterialShapes.Sunny, MaterialShapes.Sunny), 1f)
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(scheme.surfaceContainerHigh)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            listOf(
                targetScheme.primary to sunnyShape,
                targetScheme.secondary to OrganicShapes.SmoothCookie6,
                targetScheme.tertiary to OrganicShapes.SmoothCookie4,
                targetScheme.primaryContainer to CircleShape,
            ).forEach { (swatchColor, shape) ->
                Box(
                    modifier = Modifier
                        .size(24.dp)
                        .clip(shape)
                        .background(swatchColor)
                        .border(1.dp, scheme.outlineVariant.copy(alpha = 0.45f), shape),
                )
            }
            Spacer(Modifier.width(4.dp))
            Text(
                text = card.appTheme.displayName,
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.SemiBold,
                color = scheme.onSurface,
            )
        }

        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(100))
                .background(scheme.surfaceContainerHighest)
                .padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Icon(
                imageVector = modeIcon,
                contentDescription = null,
                tint = scheme.primary,
                modifier = Modifier.size(14.dp),
            )
            Text(
                text = modeLabel,
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.SemiBold,
                color = scheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun SupportCodePreviewCard(
    card: SearchPreview.SupportCodeCard,
) {
    val context = LocalContext.current
    val title = stringResource(R.string.settings_security_support_code_title)
    val copiedMessage = stringResource(R.string.settings_security_support_code_copied)
    val scheme = MaterialTheme.colorScheme

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(scheme.surfaceContainer)
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        ReadOnlyCodeBoxes(
            code = card.code,
            clipboardLabel = title,
            compact = true,
            onCopied = {
                Toast.makeText(context, copiedMessage, Toast.LENGTH_SHORT).show()
            },
        )
        Text(
            text = stringResource(R.string.search_preview_tap_to_copy),
            style = MaterialTheme.typography.labelSmall,
            color = scheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun StudentBadgePreviewCard(
    card: SearchPreview.StudentBadgeCard,
    studentBadgeSlot: (@Composable (CareerId, BadgeCardTheme, BadgeField?) -> Unit)?,
) {
    if (studentBadgeSlot != null) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp)),
        ) {
            studentBadgeSlot(card.careerId, card.badgeTheme, null)
        }
    } else {
        val scheme = MaterialTheme.colorScheme
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(scheme.primaryContainer)
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = card.degreeName,
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.SemiBold,
                color = scheme.onPrimaryContainer,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(8.dp))
            Text(
                text = card.studentNumber,
                style = MaterialTheme.typography.labelLarge,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.Bold,
                color = scheme.onPrimaryContainer,
            )
        }
    }
}

/**
 * Shrinks while [pressed] and bounces back on release. A quick tap is over before the shrink can be
 * seen, so a copy ([copyToken] going up) plays the whole of it by itself.
 */
@Composable
private fun rememberCopyPressScale(pressed: Boolean, copyToken: Int): State<Float> {
    val scale = remember { Animatable(1f) }
    var playedToken by remember { mutableIntStateOf(copyToken) }
    LaunchedEffect(pressed, copyToken) {
        if (pressed) {
            scale.animateTo(COPY_PRESSED_SCALE, spring(stiffness = Spring.StiffnessMedium))
            return@LaunchedEffect
        }
        if (playedToken != copyToken) {
            if (scale.value > COPY_VISIBLE_SCALE) scale.animateTo(COPY_PRESSED_SCALE, tween(COPY_TAP_SHRINK_MS))
            playedToken = copyToken
        }
        scale.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMedium))
    }
    return scale.asState()
}

private const val COPY_PRESSED_SCALE = 0.95f

/** Above this the shrink has barely started, so it would go unnoticed. */
private const val COPY_VISIBLE_SCALE = 0.965f
private const val COPY_TAP_SHRINK_MS = 90

/**
 * The copy row's preview: a 50 dp strip of the student badge centred on the copied line, or code
 * boxes for the fiscal code. A press shrinks it slightly and each copy pops a checkmark.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun BadgeFieldPreviewCard(
    card: SearchPreview.BadgeFieldCard,
    copyToken: Int,
    pressed: Boolean,
    studentBadgeSlot: (@Composable (CareerId, BadgeCardTheme, BadgeField?) -> Unit)?,
) {
    val pressScale by rememberCopyPressScale(pressed = pressed, copyToken = copyToken)
    if (card.field == BadgeField.FiscalCode || studentBadgeSlot == null) {
        ReadOnlyCodeBoxes(
            code = card.value,
            clipboardLabel = card.field.name,
            compact = true,
            columns = 16,
            rows = 1,
            externalCopyTrigger = copyToken,
            modifier = Modifier.graphicsLayer {
                scaleX = pressScale
                scaleY = pressScale
            },
        )
        return
    }
    val checkScale = remember { Animatable(0f) }
    LaunchedEffect(copyToken) {
        if (copyToken == 0) return@LaunchedEffect
        checkScale.snapTo(0.2f)
        checkScale.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMediumLow))
        delay(1_050L)
        checkScale.animateTo(0f, tween(210))
    }
    val scheme = MaterialTheme.colorScheme
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .graphicsLayer {
                scaleX = pressScale
                scaleY = pressScale
            },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .widthIn(max = BadgeFieldStripMaxWidth)
                .fillMaxWidth()
                .height(BadgeFieldStripHeight)
                .clip(RoundedCornerShape(14.dp)),
        ) {
            studentBadgeSlot(card.careerId, card.badgeTheme, card.field)
        }
        if (checkScale.value > 0.01f) {
            val sunny = remember { NormalizedMorphShape(Morph(MaterialShapes.Sunny, MaterialShapes.Sunny), 1f) }
            Box(
                modifier = Modifier
                    .graphicsLayer {
                        scaleX = checkScale.value
                        scaleY = checkScale.value
                    }
                    .size(40.dp)
                    .clip(sunny)
                    .background(scheme.primary),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Check,
                    contentDescription = null,
                    tint = scheme.onPrimary,
                    modifier = Modifier.size(22.dp),
                )
            }
        }
    }
}

/** The order's pickup barcode on white, as on its detail page. */
@Composable
private fun MensaOrderPreviewCard(card: SearchPreview.MensaOrderCard) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Color.White)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        MensaBarcodeImage(
            value = card.barcodeValue,
            modifier = Modifier
                .fillMaxWidth()
                .height(64.dp),
        )
        Text(
            text = card.barcodeValue,
            style = MaterialTheme.typography.labelLarge,
            fontFamily = FontFamily.Monospace,
            fontWeight = FontWeight.Bold,
            color = Color(0xFF1A1A1A),
        )
    }
}

/** A professor's email under their row: tapping it copies the address. */
@Composable
private fun StaffContactPreviewCard(card: SearchPreview.StaffContactCard) {
    val context = LocalContext.current
    val haptic = rememberHapticManager()
    val copiedMsg = stringResource(R.string.search_preview_copied)
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(scheme.surfaceContainerHigh)
            .clickable {
                haptic.tap()
                val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cb.setPrimaryClip(ClipData.newPlainText(card.email, card.email))
                Toast.makeText(context, copiedMsg, Toast.LENGTH_SHORT).show()
            }
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(
            imageVector = Icons.Outlined.AlternateEmail,
            contentDescription = null,
            tint = scheme.primary,
            modifier = Modifier.size(18.dp),
        )
        Text(
            text = card.email,
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Icon(
            imageVector = Icons.Outlined.ContentCopy,
            contentDescription = stringResource(R.string.search_preview_tap_to_copy),
            tint = scheme.onSurfaceVariant,
            modifier = Modifier.size(16.dp),
        )
    }
}

/** Height of the badge strip a copy row shows. */
val BadgeFieldStripHeight = 50.dp

/** The strip zooms with its width, so a wider one would crop the line's height on wide rows. */
private val BadgeFieldStripMaxWidth = 360.dp

internal val PalettePillMinWidth = 76.dp

/** Renders an actual vector drawable (Mensa dish artwork or CoffeecApp NFC fob) inline on the right. */
@Composable
private fun SearchDrawableBadge(
    drawableRes: Int,
    tintWithPrimary: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    Box(
        modifier = Modifier
            .size(44.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(if (tintWithPrimary) scheme.primaryContainer else scheme.surfaceContainerHigh)
            .padding(5.dp),
        contentAlignment = Alignment.Center,
    ) {
        Image(
            painter = painterResource(drawableRes),
            contentDescription = null,
            contentScale = ContentScale.Fit,
            colorFilter = if (tintWithPrimary) ColorFilter.tint(scheme.onPrimaryContainer) else null,
            modifier = Modifier.size(34.dp),
        )
    }
}

/**
 * Right-inline pill in a slightly lighter container holding 3 overlapping Material 3 Expressive
 * organic shapes (Sunny, SmoothCookie6, SmoothCookie4) rotating slowly at different speeds and
 * alternating directions.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun SearchPaletteShapesPill(
    appTheme: it.attendance100.mybicocca.domain.model.settings.AppTheme,
    modifier: Modifier = Modifier,
) {
    val dark = LocalDarkTheme.current
    val targetScheme = appTheme.colorScheme(dark)
    val hostScheme = MaterialTheme.colorScheme
    val sunnyShape = remember {
        NormalizedMorphShape(Morph(MaterialShapes.Sunny, MaterialShapes.Sunny), 1f)
    }
    val transition = rememberInfiniteTransition(label = "paletteShapesSpin")
    val angle1 by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(18_000, easing = LinearEasing), RepeatMode.Restart),
        label = "sunnyAngle",
    )
    val angle2 by transition.animateFloat(
        initialValue = 360f,
        targetValue = 0f,
        animationSpec = infiniteRepeatable(tween(13_000, easing = LinearEasing), RepeatMode.Restart),
        label = "cookie6Angle",
    )
    val angle3 by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(22_000, easing = LinearEasing), RepeatMode.Restart),
        label = "cookie4Angle",
    )

    val pillBg = hostScheme.surfaceContainerHigh
    Box(
        modifier = modifier
            .defaultMinSize(minWidth = PalettePillMinWidth)
            .clip(RoundedCornerShape(100))
            .background(pillBg)
            .padding(horizontal = 10.dp, vertical = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy((-6).dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val shapeColors = listOf(
                Triple(targetScheme.primary, sunnyShape, angle1),
                Triple(targetScheme.secondary, OrganicShapes.SmoothCookie6, angle2),
                Triple(targetScheme.tertiary, OrganicShapes.SmoothCookie4, angle3),
            )
            shapeColors.forEach { (baseColor, shape, angle) ->
                val color = if (!dark) lerp(baseColor, Color.White, 0.22f) else baseColor
                Box(
                    modifier = Modifier
                        .size(22.dp)
                        .graphicsLayer { rotationZ = angle }
                        .clip(shape)
                        .background(color)
                        .border(1.5.dp, pillBg, shape),
                )
            }
        }
    }
}

/**
 * Right-inline miniature phone screen rendered in [appTheme] with an auto-sliding 3-screen
 * Compose mockup (Calendar -> E-learning -> Map) and a circular Moon/Sun/Auto badge pinned on
 * its bottom-right corner.
 */
@Composable
fun SearchInlineThemePhone(
    appTheme: it.attendance100.mybicocca.domain.model.settings.AppTheme,
    themeMode: ThemeMode,
    modifier: Modifier = Modifier,
    themePreviewSlot: (@Composable (it.attendance100.mybicocca.domain.model.settings.AppTheme, Boolean) -> Unit)? = null,
) {
    val systemDark = LocalDarkTheme.current
    val resolvedDark = when (themeMode) {
        ThemeMode.System -> systemDark
        ThemeMode.Light -> false
        ThemeMode.Dark -> true
    }
    val targetScheme = appTheme.colorScheme(resolvedDark)
    val hostScheme = MaterialTheme.colorScheme
    val modeIcon = when (themeMode) {
        ThemeMode.System -> Icons.Outlined.SettingsBrightness
        ThemeMode.Light -> Icons.Outlined.LightMode
        ThemeMode.Dark -> Icons.Outlined.DarkMode
    }

    var page by remember { mutableStateOf(0) }
    LaunchedEffect(themePreviewSlot == null) {
        if (themePreviewSlot == null) {
            while (true) {
                delay(2_400L)
                page = (page + 1) % 3
            }
        }
    }

    Box(
        modifier = modifier.padding(end = 6.dp, bottom = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (themePreviewSlot != null) {
            // Scale the real AppThemePreviewItem (112.5.dp x 200.dp phone mockup) to 54.dp x 96.dp
            // without extra outer clipping so AppThemePreviewItem's own border/corner radius stays intact.
            Box(
                modifier = Modifier.size(width = 54.dp, height = 96.dp),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    modifier = Modifier
                        .requiredSize(width = 112.5.dp, height = 200.dp)
                        .graphicsLayer {
                            scaleX = 0.48f
                            scaleY = 0.48f
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    themePreviewSlot(appTheme, resolvedDark)
                }
            }
        } else {
            Column(
                modifier = Modifier
                    .size(width = 54.dp, height = 96.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(targetScheme.surface)
                    .border(2.dp, targetScheme.primary, RoundedCornerShape(10.dp))
                    .padding(horizontal = 5.dp, vertical = 5.dp),
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(width = 16.dp, height = 3.dp)
                        .clip(CircleShape)
                        .background(targetScheme.primary),
                )
                Box(
                    modifier = Modifier
                        .size(5.dp)
                        .clip(CircleShape)
                        .background(targetScheme.primaryContainer),
                )
            }

            AnimatedContent(
                targetState = page,
                transitionSpec = {
                    (slideInHorizontally { it } + fadeIn(tween(260))) togetherWith
                        (slideOutHorizontally { -it } + fadeOut(tween(220)))
                },
                label = "inlineMiniPhoneSlide",
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .padding(vertical = 3.dp),
            ) { screen ->
                when (screen) {
                    0 -> Column(verticalArrangement = Arrangement.spacedBy(2.5.dp)) {
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(10.dp)
                                .clip(RoundedCornerShape(3.dp))
                                .background(targetScheme.primaryContainer),
                        )
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(9.dp)
                                .clip(RoundedCornerShape(3.dp))
                                .background(targetScheme.secondaryContainer),
                        )
                        Box(
                            Modifier
                                .fillMaxWidth(0.72f)
                                .height(7.dp)
                                .clip(RoundedCornerShape(3.dp))
                                .background(targetScheme.tertiaryContainer),
                        )
                    }

                    1 -> Column(verticalArrangement = Arrangement.spacedBy(2.5.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(2.5.dp)) {
                            Box(
                                Modifier
                                    .weight(1f)
                                    .height(14.dp)
                                    .clip(RoundedCornerShape(3.dp))
                                    .background(targetScheme.primaryContainer),
                            )
                            Box(
                                Modifier
                                    .weight(1f)
                                    .height(14.dp)
                                    .clip(RoundedCornerShape(3.dp))
                                    .background(targetScheme.tertiaryContainer),
                            )
                        }
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(11.dp)
                                .clip(RoundedCornerShape(3.dp))
                                .background(targetScheme.secondaryContainer),
                        )
                    }

                    else -> Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(28.dp)
                            .clip(RoundedCornerShape(4.dp))
                            .background(targetScheme.surfaceContainerHigh),
                    ) {
                        Box(
                            Modifier
                                .align(Alignment.Center)
                                .size(9.dp)
                                .clip(CircleShape)
                                .background(targetScheme.primary),
                        )
                        Box(
                            Modifier
                                .align(Alignment.TopEnd)
                                .padding(4.dp)
                                .size(6.dp)
                                .clip(CircleShape)
                                .background(targetScheme.tertiaryContainer),
                        )
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceEvenly,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                repeat(3) { idx ->
                    Box(
                        modifier = Modifier
                            .size(width = if (idx == page) 9.dp else 4.dp, height = 3.dp)
                            .clip(CircleShape)
                            .background(
                                if (idx == page) targetScheme.primary
                                else targetScheme.onSurfaceVariant.copy(alpha = 0.35f),
                            ),
                    )
                }
            }
            }
        }

        Box(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .offset(x = 7.dp, y = 6.dp)
                .size(26.dp)
                .clip(CircleShape)
                .background(targetScheme.primary)
                .border(2.dp, hostScheme.surfaceContainerLow, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = modeIcon,
                contentDescription = null,
                tint = targetScheme.onPrimary,
                modifier = Modifier.size(17.dp),
            )
        }
    }
}

/**
 * Right-inline miniature zigzag receipt preview matching the real [TaxesPage] `InvoiceTicket`
 * (`DynamicCard` with primary/error serrated top & bottom borders on `surfaceContainerLowest`).
 * When multiple unpaid installments exist, shows a subtle stacked receipt edge behind it plus a
 * `+N` corner badge matching the inline theme preview's badge language.
 */
@Composable
private fun SearchInlineTaxReceipts(
    card: SearchPreview.UnpaidTaxesCard,
    modifier: Modifier = Modifier,
) {
    val first = card.receipts.firstOrNull() ?: return
    val extraCount = (card.receipts.size - 1).coerceAtLeast(0)
    val scheme = MaterialTheme.colorScheme
    val strokeColor = if (first.overdue) scheme.error else scheme.primary

    Box(
        modifier = modifier.padding(
            start = if (extraCount > 0) 4.dp else 0.dp,
            top = if (extraCount > 0) 3.dp else 0.dp,
            end = if (extraCount > 0) 6.dp else 0.dp,
            bottom = if (extraCount > 0) 4.dp else 0.dp,
        ),
        contentAlignment = Alignment.Center,
    ) {
        if (extraCount > 0) {
            DynamicCard(
                topSliceRes = R.drawable.border_outer,
                midSliceRes = R.drawable.body_outer,
                bottomSliceRes = R.drawable.border_outer,
                sliceTopHeightDp = 5.dp,
                sliceBottomHeightDp = 5.dp,
                fill = scheme.surfaceContainerLowest.copy(alpha = 0.72f),
                stroke = strokeColor.copy(alpha = 0.45f),
                strokeWidth = 1.dp,
                onClick = null,
                modifier = Modifier
                    .widthIn(min = 96.dp, max = 120.dp)
                    .offset(x = (-4).dp, y = (-3).dp),
            ) {
                // Match front card's intrinsic height so the back receipt peeks cleanly.
                Spacer(Modifier.height(48.dp))
            }
        }

        DynamicCard(
            topSliceRes = R.drawable.border_outer,
            midSliceRes = R.drawable.body_outer,
            bottomSliceRes = R.drawable.border_outer,
            sliceTopHeightDp = 5.dp,
            sliceBottomHeightDp = 5.dp,
            fill = scheme.surfaceContainerLowest,
            stroke = strokeColor,
            strokeWidth = 1.25.dp,
            onClick = null,
            modifier = Modifier.widthIn(min = 96.dp, max = 120.dp),
        ) {
            Column(
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(1.dp),
            ) {
                Text(
                    text = first.amountLabel,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                    color = scheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                val receiptCode = first.code?.takeIf { it.isNotBlank() }
                Text(
                    text = receiptCode ?: first.title,
                    style = MaterialTheme.typography.labelSmall,
                    fontFamily = if (receiptCode != null) FontFamily.Monospace else null,
                    color = if (first.overdue) scheme.error else scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        if (extraCount > 0) {
            Box(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .offset(x = 6.dp, y = 4.dp)
                    .size(22.dp)
                    .clip(CircleShape)
                    .background(strokeColor)
                    .border(2.dp, scheme.surfaceContainerLow, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = "+$extraCount",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    color = if (first.overdue) scheme.onError else scheme.onPrimary,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun CourseMaterialBadge(kind: CourseMaterialKind, highlighted: Boolean) {
    val scheme = MaterialTheme.colorScheme
    Box(
        modifier = Modifier
            .size(40.dp)
            .clip(OrganicShapes.SmoothCookie4)
            .background(if (highlighted) scheme.primaryContainer else scheme.secondaryContainer),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = kind.icon(),
            contentDescription = kind.labelRes()?.let { stringResource(it) },
            tint = if (highlighted) scheme.onPrimaryContainer else scheme.onSecondaryContainer,
            modifier = Modifier.size(20.dp),
        )
    }
}

private fun CourseMaterialKind.icon(): ImageVector = when (this) {
    CourseMaterialKind.Pdf -> Icons.Outlined.PictureAsPdf
    CourseMaterialKind.Slides -> Icons.Outlined.Slideshow
    CourseMaterialKind.Sheet -> Icons.Outlined.TableChart
    CourseMaterialKind.Document,
    CourseMaterialKind.Syllabus -> Icons.Outlined.Description
    CourseMaterialKind.Image -> Icons.Outlined.Image
    CourseMaterialKind.Video -> Icons.Outlined.Videocam
    CourseMaterialKind.Audio -> Icons.Outlined.MusicNote
    CourseMaterialKind.Archive -> Icons.Outlined.FolderZip
    CourseMaterialKind.Link -> Icons.Outlined.Link
    CourseMaterialKind.Folder -> Icons.Outlined.Folder
    CourseMaterialKind.Text -> Icons.AutoMirrored.Outlined.Article
    CourseMaterialKind.Forum -> Icons.Outlined.Forum
    CourseMaterialKind.Assignment -> Icons.AutoMirrored.Outlined.Assignment
    CourseMaterialKind.Quiz -> Icons.Outlined.Quiz
    CourseMaterialKind.Other -> Icons.AutoMirrored.Outlined.InsertDriveFile
}

/** Spoken name of the file kinds a title rarely states; the rest read from the row's text. */
private fun CourseMaterialKind.labelRes(): Int? = when (this) {
    CourseMaterialKind.Pdf -> R.string.file_kind_pdf
    CourseMaterialKind.Image -> R.string.file_kind_image
    CourseMaterialKind.Video -> R.string.file_kind_video
    CourseMaterialKind.Audio -> R.string.file_kind_audio
    CourseMaterialKind.Archive -> R.string.file_kind_zip
    CourseMaterialKind.Link -> R.string.elearning_module_link
    CourseMaterialKind.Text -> R.string.file_kind_text
    else -> null
}

@Composable
private fun CourseResourcePreviewCard(
    card: SearchPreview.CourseResourceCard,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(scheme.surfaceContainerHigh)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        CourseMaterialBadge(kind = card.kind, highlighted = card.isDirectOpen)
        Column(modifier = Modifier.weight(1f)) {
            val detailLine = listOfNotNull(
                card.fileName?.takeIf { it.isNotBlank() },
                card.sizeBytes?.let(::formatBytes),
            ).joinToString(" · ")
            if (detailLine.isNotEmpty()) {
                Text(
                    text = detailLine,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            val metaLine = listOfNotNull(
                card.courseName.takeIf { it.isNotBlank() },
                card.sectionName?.takeIf { it.isNotBlank() },
                card.snippet?.takeIf { it.isNotBlank() },
            ).joinToString(" · ")
            if (metaLine.isNotEmpty()) {
                Text(
                    text = metaLine,
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(100))
                .background(scheme.surfaceContainerHighest)
                .padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            if (card.isDirectOpen) {
                Icon(
                    imageVector = Icons.Outlined.FileOpen,
                    contentDescription = null,
                    tint = scheme.primary,
                    modifier = Modifier.size(12.dp),
                )
            }
            Text(
                text = stringResource(
                    if (card.isDirectOpen) R.string.search_preview_direct_open
                    else R.string.search_preview_in_course,
                ),
                style = MaterialTheme.typography.labelSmall,
                color = scheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun EventDetailPreviewCard(
    card: SearchPreview.EventDetailCard,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(scheme.surfaceContainerHigh)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(
            imageVector = Icons.Outlined.Schedule,
            contentDescription = null,
            tint = if (card.isExam) scheme.primary else scheme.onSurfaceVariant,
            modifier = Modifier.size(16.dp),
        )
        Text(
            text = listOfNotNull(card.dateLabel, card.timeWindow).joinToString(" · "),
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
            color = scheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (!card.roomLabel.isNullOrBlank()) {
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(100))
                    .background(
                        if (card.isExam) scheme.primaryContainer else scheme.secondaryContainer,
                    )
                    .padding(horizontal = 8.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Icon(
                    imageVector = Icons.Outlined.LocationOn,
                    contentDescription = null,
                    tint = if (card.isExam) scheme.onPrimaryContainer else scheme.onSecondaryContainer,
                    modifier = Modifier.size(12.dp),
                )
                Text(
                    text = card.roomLabel!!,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = if (card.isExam) scheme.onPrimaryContainer else scheme.onSecondaryContainer,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun SearchStampTone.colors(): Pair<Color, Color> {
    val scheme = MaterialTheme.colorScheme
    return when (this) {
        SearchStampTone.Primary -> scheme.primaryContainer to scheme.onPrimaryContainer
        SearchStampTone.Secondary -> scheme.secondaryContainer to scheme.onSecondaryContainer
        SearchStampTone.Tertiary -> scheme.tertiaryContainer to scheme.onTertiaryContainer
        SearchStampTone.Attention -> scheme.errorContainer to scheme.onErrorContainer
        SearchStampTone.Neutral -> scheme.surfaceContainerHighest to scheme.onSurfaceVariant
    }
}

private fun SearchStampGlyph.icon(): ImageVector = when (this) {
    SearchStampGlyph.Check -> Icons.Outlined.Check
    SearchStampGlyph.PendingClock -> Icons.Outlined.Schedule
    SearchStampGlyph.Warning -> Icons.Outlined.WarningAmber
    SearchStampGlyph.CanteenBag -> Icons.Outlined.ShoppingBag
    SearchStampGlyph.Book -> Icons.Outlined.Book
    SearchStampGlyph.Menu -> Icons.Outlined.Restaurant
}

private fun formatBytes(bytes: Long): String {
    if (bytes <= 0L) return ""
    val kb = bytes / 1024.0
    if (kb < 1024.0) return String.format(Locale.getDefault(), "%.0f KB", kb.coerceAtLeast(1.0))
    val mb = kb / 1024.0
    return String.format(Locale.getDefault(), "%.1f MB", mb)
}

private class NormalizedMorphShape(
    private val morph: Morph,
    private val progress: Float,
) : Shape {
    override fun createOutline(
        size: Size,
        layoutDirection: LayoutDirection,
        density: Density,
    ): Outline {
        val matrix = Matrix()
        matrix.scale(size.width, size.height)
        val path = morph.toPath(progress.coerceIn(0f, 1f)).asComposePath()
        path.transform(matrix)
        return Outline.Generic(path)
    }
}
