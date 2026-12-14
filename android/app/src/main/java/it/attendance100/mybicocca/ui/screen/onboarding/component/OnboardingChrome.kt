package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.brand.MyBicoccaWordmark
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

internal val ActionBarHeight = 56.dp
internal val ActionPillRadius = 28.dp
internal val ActionConnectedRadius = 8.dp

/** Coupled horizontal slide used between sub-pages of a multi-part onboarding step. */
internal fun onboardingSubPageSlide(forward: Boolean): ContentTransform {
    val spec = tween<IntOffset>(durationMillis = 380, easing = FastOutSlowInEasing)
    val enter = slideInHorizontally(spec) { width -> if (forward) width else -width }
    val exit = slideOutHorizontally(spec) { width -> if (forward) -width else width }
    return ContentTransform(
        targetContentEnter = enter,
        initialContentExit = exit,
        sizeTransform = SizeTransform(clip = true),
    )
}

// Always occupies fixed height across all steps so Welcome -> Esse3 transitions never resize.
// While hidden it can still hold a close button ([onClose]), as on the Welcome page of adding an account.
@Composable
internal fun OnboardingTopBar(
    visible: Boolean,
    canGoBack: Boolean,
    enabled: Boolean,
    currentStepNumber: Int,
    totalSteps: Int,
    currentSegmentFill: Float,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    onClose: (() -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val barAlpha by animateFloatAsState(
        targetValue = if (visible) 1f else 0f,
        animationSpec = tween(durationMillis = 260, easing = FastOutSlowInEasing),
        label = "onboarding_top_bar_alpha",
    )

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(52.dp),
        contentAlignment = Alignment.Center,
    ) {
        // The first launch's Welcome page shows the wordmark where the bar is; an added account's shows a close button.
        if (barAlpha < 0.99f && onClose == null) {
            MyBicoccaWordmark(
                fontSize = 30.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier
                    .offset(y = 28.dp)
                    .alpha(1f - barAlpha),
            )
        }
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(start = 4.dp, end = 20.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            // The slot stays when there is no back, so the bar does not jump as the first step is left.
            Box(modifier = Modifier.size(48.dp), contentAlignment = Alignment.Center) {
                if (!visible && onClose != null) {
                    IconButton(
                        onClick = {
                            haptic.tap()
                            onClose()
                        },
                        enabled = enabled,
                        modifier = Modifier
                            .alpha(1f - barAlpha)
                            .testTag(OnboardingTestTags.CLOSE_BUTTON),
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = stringResource(R.string.onboarding_close),
                            tint = scheme.onSurface,
                        )
                    }
                } else if (visible && canGoBack) {
                    IconButton(
                        onClick = {
                            haptic.tap()
                            onBack()
                        },
                        enabled = enabled,
                        modifier = Modifier
                            .alpha(barAlpha)
                            .testTag(OnboardingTestTags.BACK_BUTTON),
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                            contentDescription = stringResource(R.string.onboarding_back),
                            tint = scheme.onSurface,
                        )
                    }
                }
            }

            if (totalSteps > 0) {
                SegmentedStepProgressBar(
                    currentStep = currentStepNumber,
                    totalSteps = totalSteps,
                    currentSegmentFill = currentSegmentFill,
                    modifier = Modifier
                        .weight(1f)
                        .alpha(barAlpha),
                )
            } else {
                Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun SegmentedStepProgressBar(
    currentStep: Int,
    totalSteps: Int,
    currentSegmentFill: Float,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = modifier.height(5.dp),
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        for (index in 1..totalSteps) {
            val targetFill = when {
                index < currentStep -> 1f
                index == currentStep -> currentSegmentFill.coerceIn(0f, 1f)
                else -> 0f
            }
            val fill by animateFloatAsState(
                targetValue = targetFill,
                animationSpec = spring(
                    dampingRatio = Spring.DampingRatioNoBouncy,
                    stiffness = Spring.StiffnessMediumLow,
                ),
                label = "step_segment_$index",
            )
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clip(CircleShape)
                    // outlineVariant stays visible on the near-black dark surface.
                    .background(scheme.outlineVariant.copy(alpha = 0.55f)),
            ) {
                if (fill > 0.01f) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(fill)
                            .fillMaxHeight()
                            .clip(CircleShape)
                            .background(scheme.primary),
                    )
                }
            }
        }
    }
}

@Composable
internal fun OnboardingHeroCard(
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    Box(
        modifier = modifier,
        contentAlignment = Alignment.Center,
        content = content,
    )
}

private val WideSidePadding = 28.dp
private val WideRowPadding = 10.dp
private val WideHeroBottomPadding = 12.dp
private const val WIDE_HERO_HEIGHT_FRACTION = 0.86f

/** The two-column layout's share of the width for a 3D hero. */
internal const val WIDE_3D_HERO_WIDTH_FRACTION = 5f / 9f

/**
 * Where [OnboardingUnifiedStepLayout] puts its hero in two columns, within a step area at [area], for
 * a hero drawn outside the layout.
 */
internal fun Density.wideHeroSlot(area: Rect, navigationBarPx: Float, widthFraction: Float): Rect {
    val column = area.height - 2 * WideRowPadding.toPx() - navigationBarPx - WideHeroBottomPadding.toPx()
    val height = column * WIDE_HERO_HEIGHT_FRACTION
    val top = area.top + WideRowPadding.toPx() + (column - height) / 2f
    return Rect(area.left, top, area.left + area.width * widthFraction, top + height)
}

@Composable
internal fun OnboardingUnifiedStepLayout(
    applySystemBarPadding: Boolean,
    hero: @Composable BoxScope.() -> Unit,
    copy: @Composable ColumnScope.() -> Unit,
    bottomActions: @Composable ColumnScope.() -> Unit,
    modifier: Modifier = Modifier,
    wideCopyAlignment: Alignment.Horizontal = Alignment.CenterHorizontally,
    centerCopyVertically: Boolean = true,
    heroHeightFraction: Float = 0.72f,
    bottomActionsSpacing: Dp = 4.dp,
    // Share of the screen's width the hero spans in two columns; past a half it runs under the copy.
    wideHeroWidthFraction: Float? = null,
) {
    BoxWithConstraints(modifier = modifier.fillMaxSize()) {
        val screenWidth = maxWidth
        if (maxWidth >= 600.dp) {
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = WideSidePadding, vertical = WideRowPadding),
                horizontalArrangement = Arrangement.spacedBy(28.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .weight(0.50f)
                        .then(
                            if (wideHeroWidthFraction == null) {
                                Modifier
                            } else {
                                Modifier.layout { measurable, constraints ->
                                    val width = (screenWidth * wideHeroWidthFraction).roundToPx()
                                    val placeable = measurable.measure(constraints.copy(minWidth = width, maxWidth = width))
                                    layout(constraints.maxWidth, placeable.height) {
                                        placeable.place(-WideSidePadding.roundToPx(), 0)
                                    }
                                }
                            },
                        )
                        .fillMaxHeight()
                        .then(if (applySystemBarPadding) Modifier.navigationBarsPadding() else Modifier)
                        .padding(bottom = WideHeroBottomPadding),
                    contentAlignment = Alignment.Center,
                ) {
                    OnboardingHeroCard(
                        modifier = Modifier
                            .fillMaxWidth()
                            .fillMaxHeight(WIDE_HERO_HEIGHT_FRACTION),
                        content = hero,
                    )
                }
                Column(
                    modifier = Modifier
                        .weight(0.50f)
                        .fillMaxHeight(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .verticalScroll(rememberScrollState()),
                        contentAlignment = if (wideCopyAlignment == Alignment.Start) {
                            Alignment.CenterStart
                        } else {
                            Alignment.Center
                        },
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .widthIn(max = 420.dp),
                            horizontalAlignment = wideCopyAlignment,
                            content = copy,
                        )
                    }
                    OnboardingBottomActionDock(
                        applySystemBarPadding = applySystemBarPadding,
                        verticalSpacing = bottomActionsSpacing,
                        modifier = Modifier.widthIn(max = 440.dp),
                        content = bottomActions,
                    )
                }
            }
        } else {
            Column(
                modifier = Modifier.fillMaxSize(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                BoxWithConstraints(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth(),
                ) {
                    val heroSlotHeight = (maxHeight * heroHeightFraction).coerceIn(250.dp, 620.dp)
                    HeroOverCopyLayout(
                        heroMaxHeight = heroSlotHeight,
                        centerCopyVertically = centerCopyVertically,
                        hero = {
                            OnboardingHeroCard(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 16.dp)
                                    .widthIn(max = 440.dp)
                                    .fillMaxHeight(),
                                content = hero,
                            )
                        },
                        copy = {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 24.dp)
                                    .widthIn(max = 420.dp)
                                    .verticalScroll(rememberScrollState()),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                content = copy,
                            )
                        },
                    )
                }

                OnboardingBottomActionDock(
                    applySystemBarPadding = applySystemBarPadding,
                    verticalSpacing = bottomActionsSpacing,
                    modifier = Modifier.widthIn(max = 460.dp),
                    content = bottomActions,
                )
            }
        }
    }
}

/**
 * A step that is a list rather than a picture: the title and one line of explanation on top, the
 * list filling the page, the actions docked at the bottom. On a wide window the column keeps a
 * readable width instead of stretching.
 */
@Composable
internal fun OnboardingListStepLayout(
    applySystemBarPadding: Boolean,
    title: String,
    body: String,
    bottomActions: @Composable ColumnScope.() -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    Column(
        modifier = modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        CenteredServiceStepCopy(
            title = title,
            body = body,
            modifier = Modifier
                .padding(horizontal = 24.dp)
                .padding(top = 8.dp, bottom = 12.dp)
                .widthIn(max = 420.dp),
        )
        Box(
            modifier = Modifier
                .weight(1f)
                .widthIn(max = 560.dp)
                .fillMaxWidth(),
            content = content,
        )
        OnboardingBottomActionDock(
            applySystemBarPadding = applySystemBarPadding,
            modifier = Modifier.widthIn(max = 460.dp),
            content = bottomActions,
        )
    }
}

/**
 * The hero on top, the copy below it. The copy is measured first and the hero gives up height to
 * it, down to [HERO_MIN_HEIGHT], so a sheet shorter than the screen never clips the title; copy
 * longer than that scrolls. Copy shorter than the space left is centred in it, or sits at its top.
 */
@Composable
private fun HeroOverCopyLayout(
    heroMaxHeight: Dp,
    centerCopyVertically: Boolean,
    hero: @Composable () -> Unit,
    copy: @Composable () -> Unit,
) {
    Layout(
        contents = listOf(hero, copy),
        modifier = Modifier.fillMaxSize(),
    ) { (heroMeasurables, copyMeasurables), constraints ->
        val gap = HERO_COPY_GAP.roundToPx()
        val bottomGap = COPY_BOTTOM_GAP.roundToPx()
        val heroMin = minOf(HERO_MIN_HEIGHT.roundToPx(), heroMaxHeight.roundToPx())
        val copyRoom = (constraints.maxHeight - gap - bottomGap - heroMin).coerceAtLeast(0)
        val copyPlaceables = copyMeasurables.map {
            it.measure(constraints.copy(minWidth = 0, minHeight = 0, maxHeight = copyRoom))
        }
        val copyHeight = copyPlaceables.maxOfOrNull { it.height } ?: 0
        val heroHeight = (constraints.maxHeight - gap - bottomGap - copyHeight)
            .coerceIn(heroMin, heroMaxHeight.roundToPx().coerceAtLeast(heroMin))
        val heroPlaceables = heroMeasurables.map {
            it.measure(Constraints(maxWidth = constraints.maxWidth, minHeight = heroHeight, maxHeight = heroHeight))
        }
        layout(constraints.maxWidth, constraints.maxHeight) {
            heroPlaceables.forEach { it.placeRelative((constraints.maxWidth - it.width) / 2, 0) }
            val freeTop = heroHeight + gap
            val free = (constraints.maxHeight - bottomGap - freeTop - copyHeight).coerceAtLeast(0)
            val copyY = freeTop + if (centerCopyVertically) free / 2 else 0
            copyPlaceables.forEach { it.placeRelative((constraints.maxWidth - it.width) / 2, copyY) }
        }
    }
}

private val HERO_MIN_HEIGHT = 160.dp
private val HERO_COPY_GAP = 14.dp
private val COPY_BOTTOM_GAP = 4.dp

@Composable
internal fun OnboardingBottomActionDock(
    applySystemBarPadding: Boolean,
    modifier: Modifier = Modifier,
    verticalSpacing: Dp = 4.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .then(if (applySystemBarPadding) Modifier.navigationBarsPadding() else Modifier)
            .imePadding()
            .padding(horizontal = 24.dp, vertical = 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(verticalSpacing),
        content = content,
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun OnboardingSegmentedActionRow(
    primaryText: String,
    onPrimaryClick: () -> Unit,
    modifier: Modifier = Modifier,
    primaryEnabled: Boolean = true,
    primaryLoading: Boolean = false,
    primaryLeadingIcon: ImageVector? = null,
    primaryTestTag: String? = null,
    secondaryText: String? = null,
    secondaryLeadingIcon: ImageVector? = null,
    onSecondaryClick: (() -> Unit)? = null,
    secondaryTestTag: String? = null,
) {
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    val brandContainer = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val hasSecondary = secondaryText != null && onSecondaryClick != null

    val startCorner by animateDpAsState(
        targetValue = if (hasSecondary) ActionConnectedRadius else ActionPillRadius,
        animationSpec = motion.defaultSpatialSpec(),
        label = "segmented_action_start_corner",
    )

    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AnimatedVisibility(
            visible = hasSecondary,
            enter = expandHorizontally(motion.defaultSpatialSpec()) + fadeIn(motion.defaultEffectsSpec()),
            exit = shrinkHorizontally(motion.defaultSpatialSpec()) + fadeOut(motion.defaultEffectsSpec()),
        ) {
            // Material 3 Expressive Medium (56dp) button uses 24dp leading/trailing padding and 8dp icon spacing.
            FilledTonalButton(
                onClick = {
                    haptic.tap()
                    onSecondaryClick?.invoke()
                },
                enabled = !primaryLoading,
                shape = ButtonGroupDefaults.connectedLeadingButtonShape,
                contentPadding = PaddingValues(start = 24.dp, end = 22.dp),
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = scheme.surfaceContainerHighest,
                    contentColor = scheme.onSurface,
                ),
                modifier = Modifier
                    .height(ActionBarHeight)
                    .then(if (secondaryTestTag != null) Modifier.testTag(secondaryTestTag) else Modifier),
            ) {
                if (secondaryLeadingIcon != null) {
                    Icon(
                        imageVector = secondaryLeadingIcon,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.width(ButtonDefaults.MediumIconSpacing))
                }
                Text(
                    text = secondaryText.orEmpty(),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    softWrap = false,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        Button(
            onClick = {
                haptic.tap()
                onPrimaryClick()
            },
            enabled = primaryEnabled && !primaryLoading,
            shape = RoundedCornerShape(
                topStart = startCorner,
                bottomStart = startCorner,
                topEnd = ActionPillRadius,
                bottomEnd = ActionPillRadius,
            ),
            colors = ButtonDefaults.buttonColors(
                containerColor = brandContainer,
                contentColor = brandContent,
            ),
            contentPadding = if (hasSecondary) {
                PaddingValues(start = 18.dp, end = 22.dp)
            } else {
                PaddingValues(horizontal = 24.dp)
            },
            modifier = Modifier
                .weight(1f)
                .height(ActionBarHeight)
                .then(if (primaryTestTag != null) Modifier.testTag(primaryTestTag) else Modifier),
        ) {
            if (primaryLoading) {
                LoadingIndicator(
                    modifier = Modifier.size(28.dp),
                    color = brandContent,
                )
            } else {
                if (primaryLeadingIcon != null) {
                    Icon(
                        imageVector = primaryLeadingIcon,
                        contentDescription = null,
                        modifier = Modifier.size(if (hasSecondary) 18.dp else 20.dp),
                    )
                    Spacer(Modifier.width(if (hasSecondary) 6.dp else ButtonDefaults.MediumIconSpacing))
                }
                if (hasSecondary) {
                    BasicText(
                        text = primaryText,
                        maxLines = 1,
                        softWrap = false,
                        overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.titleSmall.copy(
                            color = brandContent,
                            fontWeight = FontWeight.SemiBold,
                        ),
                        autoSize = TextAutoSize.StepBased(
                            minFontSize = 9.sp,
                            maxFontSize = 14.sp,
                            stepSize = 0.5.sp,
                        ),
                    )
                } else {
                    Text(
                        text = primaryText,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        softWrap = false,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@Composable
internal fun OnboardingPrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
    leadingIcon: ImageVector? = null,
) {
    OnboardingSegmentedActionRow(
        primaryText = text,
        onPrimaryClick = onClick,
        primaryEnabled = enabled,
        primaryLoading = loading,
        primaryLeadingIcon = leadingIcon,
        modifier = modifier,
    )
}

@Composable
internal fun ServiceIconHero(
    icon: ImageVector,
    shape: Shape,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val infinite = rememberInfiniteTransition(label = "service_icon_hero")
    val pulse by infinite.animateFloat(
        initialValue = 0.94f,
        targetValue = 1.06f,
        animationSpec = infiniteRepeatable(tween(2000, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "service_icon_pulse",
    )

    Box(
        modifier = modifier.fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(144.dp)
                .scale(pulse)
                .clip(shape)
                .background(scheme.primaryContainer.copy(alpha = 0.55f)),
        )
        Box(
            modifier = Modifier
                .size(104.dp)
                .clip(shape)
                .background(scheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = scheme.onPrimaryContainer,
                modifier = Modifier.size(44.dp),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CenteredServiceStepCopy(
    title: String,
    body: String,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.headlineSmallEmphasized,
            fontWeight = FontWeight.Bold,
            color = scheme.onSurface,
            textAlign = TextAlign.Center,
        )
        Text(
            text = body,
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.widthIn(max = 360.dp),
        )
    }
}

@Composable
private fun ChromePreview(content: @Composable () -> Unit) {
    OnboardingPreviewTheme(fillScreen = false) {
        Column(
            modifier = Modifier.padding(vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) { content() }
    }
}

@OnboardingPartPreviews
@Composable
private fun TopBarPreview() = ChromePreview {
    OnboardingTopBar(
        visible = true,
        canGoBack = true,
        enabled = true,
        currentStepNumber = 3,
        totalSteps = 8,
        currentSegmentFill = 1f,
        onBack = {},
    )
    OnboardingTopBar(
        visible = true,
        canGoBack = true,
        enabled = true,
        currentStepNumber = 7,
        totalSteps = 8,
        currentSegmentFill = 0.5f,
        onBack = {},
    )
    OnboardingTopBar(
        visible = true,
        canGoBack = false,
        enabled = true,
        currentStepNumber = 1,
        totalSteps = 4,
        currentSegmentFill = 1f,
        onBack = {},
    )
}

@OnboardingPartPreviews
@Composable
private fun ActionRowsPreview() = ChromePreview {
    Column(
        modifier = Modifier.padding(horizontal = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        OnboardingSegmentedActionRow(
            primaryText = "Inizia",
            primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
            onPrimaryClick = {},
        )
        OnboardingSegmentedActionRow(
            primaryText = "Accedi con Affluences",
            onPrimaryClick = {},
            secondaryText = "Non ora",
            secondaryLeadingIcon = Icons.Outlined.Schedule,
            onSecondaryClick = {},
        )
        OnboardingSegmentedActionRow(primaryText = "Connetti", onPrimaryClick = {}, primaryLoading = true)
        OnboardingSegmentedActionRow(primaryText = "Connetti", onPrimaryClick = {}, primaryEnabled = false)
    }
}
