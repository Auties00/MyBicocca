package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

private val ActionBarHeight = 56.dp
private val ActionPillRadius = 28.dp
private val ActionConnectedRadius = 8.dp
internal val HeroCardShape = RoundedCornerShape(32.dp)

// Always occupies fixed height across all steps so Welcome -> AccountSetup transitions never resize.
@Composable
internal fun OnboardingProgressHeader(
    visible: Boolean,
    currentStepNumber: Int,
    totalSteps: Int,
    currentSegmentFill: Float,
    modifier: Modifier = Modifier,
) {
    val barAlpha by animateFloatAsState(
        targetValue = if (visible) 1f else 0f,
        animationSpec = tween(durationMillis = 260, easing = FastOutSlowInEasing),
        label = "onboarding_progress_alpha",
    )

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(34.dp)
            .padding(horizontal = 24.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (totalSteps > 0) {
            SegmentedStepProgressBar(
                currentStep = currentStepNumber,
                totalSteps = totalSteps,
                currentSegmentFill = currentSegmentFill,
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 460.dp)
                    .alpha(barAlpha),
            )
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
                    .background(scheme.surfaceContainerHighest),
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
    Surface(
        shape = HeroCardShape,
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        modifier = modifier,
    ) {
        Box(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center,
            content = content,
        )
    }
}

@Composable
internal fun OnboardingUnifiedStepLayout(
    applySystemBarPadding: Boolean,
    hero: @Composable BoxScope.() -> Unit,
    copy: @Composable ColumnScope.() -> Unit,
    bottomActions: @Composable ColumnScope.() -> Unit,
    modifier: Modifier = Modifier,
    compactHeroHeight: Dp? = null,
) {
    BoxWithConstraints(modifier = modifier.fillMaxSize()) {
        if (maxWidth >= 600.dp) {
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 28.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(28.dp),
            ) {
                OnboardingHeroCard(
                    modifier = Modifier
                        .weight(0.48f)
                        .fillMaxHeight()
                        .then(if (applySystemBarPadding) Modifier.navigationBarsPadding() else Modifier)
                        .padding(bottom = 12.dp),
                    content = hero,
                )
                Column(
                    modifier = Modifier
                        .weight(0.52f)
                        .fillMaxHeight(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .verticalScroll(rememberScrollState()),
                        contentAlignment = Alignment.Center,
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .widthIn(max = 420.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            content = copy,
                        )
                    }
                    OnboardingBottomActionDock(
                        applySystemBarPadding = applySystemBarPadding,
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
                    val availableHeight = maxHeight
                    if (compactHeroHeight != null || availableHeight < 430.dp) {
                        val heroHeight = compactHeroHeight
                            ?: (availableHeight * 0.48f).coerceIn(170.dp, 280.dp)
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = 24.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            OnboardingHeroCard(
                                modifier = Modifier
                                    .padding(top = 4.dp)
                                    .fillMaxWidth()
                                    .widthIn(max = 440.dp)
                                    .height(heroHeight),
                                content = hero,
                            )
                            Spacer(Modifier.height(20.dp))
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .widthIn(max = 420.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                content = copy,
                            )
                            Spacer(Modifier.height(8.dp))
                        }
                    } else {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(horizontal = 24.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            OnboardingHeroCard(
                                modifier = Modifier
                                    .padding(top = 4.dp)
                                    .fillMaxWidth()
                                    .widthIn(max = 440.dp)
                                    .weight(1f),
                                content = hero,
                            )
                            Spacer(Modifier.height(22.dp))
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .widthIn(max = 420.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                content = copy,
                            )
                            Spacer(Modifier.height(6.dp))
                        }
                    }
                }

                OnboardingBottomActionDock(
                    applySystemBarPadding = applySystemBarPadding,
                    modifier = Modifier.widthIn(max = 460.dp),
                    content = bottomActions,
                )
            }
        }
    }
}

@Composable
internal fun OnboardingBottomActionDock(
    applySystemBarPadding: Boolean,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .then(if (applySystemBarPadding) Modifier.navigationBarsPadding() else Modifier)
            .imePadding()
            .padding(horizontal = 24.dp, vertical = 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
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
    onBack: (() -> Unit)? = null,
    leadingIsClose: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    val brandContainer = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val showLeading = onBack != null

    val startCorner by animateDpAsState(
        targetValue = if (showLeading) ActionConnectedRadius else ActionPillRadius,
        animationSpec = motion.defaultSpatialSpec(),
        label = "segmented_action_start_corner",
    )

    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AnimatedVisibility(
            visible = showLeading,
            enter = expandHorizontally(motion.defaultSpatialSpec()) + fadeIn(motion.defaultEffectsSpec()),
            exit = shrinkHorizontally(motion.defaultSpatialSpec()) + fadeOut(motion.defaultEffectsSpec()),
        ) {
            FilledTonalButton(
                onClick = {
                    haptic.tap()
                    onBack?.invoke()
                },
                enabled = !primaryLoading,
                shape = ButtonGroupDefaults.connectedLeadingButtonShape,
                contentPadding = PaddingValues(0.dp),
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = scheme.surfaceContainerHighest,
                    contentColor = scheme.onSurface,
                ),
                modifier = Modifier
                    .width(64.dp)
                    .height(ActionBarHeight)
                    .testTag(
                        if (leadingIsClose) OnboardingTestTags.CLOSE_BUTTON
                        else OnboardingTestTags.BACK_BUTTON,
                    ),
            ) {
                Icon(
                    imageVector = if (leadingIsClose) Icons.Rounded.Close else Icons.AutoMirrored.Rounded.ArrowBack,
                    contentDescription = stringResource(
                        if (leadingIsClose) R.string.onboarding_close else R.string.onboarding_back,
                    ),
                    modifier = Modifier.size(20.dp),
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
            contentPadding = ButtonDefaults.MediumContentPadding,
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
                        modifier = Modifier.size(20.dp),
                    )
                    Spacer(Modifier.width(8.dp))
                }
                Text(
                    text = primaryText,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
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
        onBack = null,
        modifier = modifier,
    )
}

@Composable
internal fun RequiredBadge(
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = CircleShape,
        color = scheme.primaryContainer,
        modifier = modifier,
    ) {
        Text(
            text = stringResource(R.string.onboarding_badge_required),
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.SemiBold,
            color = scheme.onPrimaryContainer,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
        )
    }
}

@Composable
internal fun ConnectedPill(
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = CircleShape,
        color = scheme.tertiaryContainer,
        modifier = modifier,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Icon(
                imageVector = Icons.Rounded.Check,
                contentDescription = null,
                tint = scheme.onTertiaryContainer,
                modifier = Modifier.size(13.dp),
            )
            Text(
                text = stringResource(R.string.onboarding_badge_connected),
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.SemiBold,
                color = scheme.onTertiaryContainer,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CelebratoryReviewHero(
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val pop = remember { Animatable(0.55f) }
    LaunchedEffect(Unit) {
        pop.animateTo(
            targetValue = 1f,
            animationSpec = spring(
                dampingRatio = Spring.DampingRatioMediumBouncy,
                stiffness = Spring.StiffnessLow,
            ),
        )
    }

    val infinite = rememberInfiniteTransition(label = "review_hero")
    val slowSpin by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(26_000, easing = LinearEasing), RepeatMode.Restart),
        label = "review_spin",
    )
    val haloScale by infinite.animateFloat(
        initialValue = 0.94f,
        targetValue = 1.12f,
        animationSpec = infiniteRepeatable(tween(1800, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "review_halo",
    )
    val bob by infinite.animateFloat(
        initialValue = -4f,
        targetValue = 4f,
        animationSpec = infiniteRepeatable(tween(2200, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "review_bob",
    )

    Box(
        modifier = modifier.size(136.dp),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .offset(x = (-6).dp, y = (10 + bob).dp)
                .size(22.dp)
                .rotate(-slowSpin)
                .clip(MaterialShapes.Sunny.toShape())
                .background(scheme.tertiaryContainer),
        )
        Box(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .offset(x = 8.dp, y = (-12 - bob).dp)
                .size(18.dp)
                .rotate(slowSpin)
                .clip(MaterialShapes.Clover4Leaf.toShape())
                .background(scheme.secondaryContainer),
        )
        Box(
            modifier = Modifier
                .size(116.dp)
                .scale(haloScale)
                .clip(MaterialShapes.Cookie9Sided.toShape())
                .background(scheme.primaryContainer.copy(alpha = 0.55f)),
        )
        Box(
            modifier = Modifier
                .scale(pop.value)
                .size(88.dp)
                .rotate(slowSpin)
                .clip(MaterialShapes.Cookie9Sided.toShape())
                .background(scheme.primary),
        )
        Icon(
            imageVector = Icons.Rounded.Check,
            contentDescription = null,
            tint = scheme.onPrimary,
            modifier = Modifier
                .scale(pop.value)
                .size(40.dp),
        )
    }
}
