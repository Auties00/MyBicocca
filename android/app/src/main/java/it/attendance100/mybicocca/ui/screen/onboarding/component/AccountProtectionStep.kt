package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.outlined.Fingerprint
import androidx.compose.material.icons.outlined.LockClock
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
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
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.onboarding.AccountProtectionDraft
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.ProtectionStage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.UnlockPreview
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.frameAspectRatio
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.frameHeight
import kotlinx.coroutines.delay

internal const val OnboardingMiniPhoneAspect = 9f / 16f

@Composable
internal fun AccountProtectionStepPage(
    draft: AccountProtectionDraft,
    stage: ProtectionStage,
    forward: Boolean,
    applySystemBarPadding: Boolean,
    onEnableLock: () -> Unit,
    onSkipLock: () -> Unit,
    onSelectTimeout: (Int) -> Unit,
    onConfirmTimeout: () -> Unit,
    onCompletePrivateScreen: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    AnimatedContent(
        targetState = stage,
        transitionSpec = { protectionPaperSlide(forward) },
        contentKey = { it },
        label = "protection_stage",
        modifier = modifier.fillMaxSize(),
    ) { currentStage ->
        when (currentStage) {
            ProtectionStage.AskLock -> AskLockPage(
                applySystemBarPadding = applySystemBarPadding,
                onEnable = onEnableLock,
                onSkip = onSkipLock,
            )

            ProtectionStage.AskTimeout -> AskTimeoutPage(
                selectedMinutes = draft.timeoutMinutes,
                applySystemBarPadding = applySystemBarPadding,
                onSelect = onSelectTimeout,
                onContinue = onConfirmTimeout,
            )

            ProtectionStage.AskPrivateScreen -> AskPrivateScreenPage(
                applySystemBarPadding = applySystemBarPadding,
                onEnable = { onCompletePrivateScreen(true) },
                onSkip = { onCompletePrivateScreen(false) },
            )
        }
    }
}

private fun protectionPaperSlide(forward: Boolean): ContentTransform {
    val spec = tween<IntOffset>(durationMillis = 360, easing = FastOutSlowInEasing)
    val enter = slideInHorizontally(spec) { width -> if (forward) width else -width }
    val exit = slideOutHorizontally(spec) { width -> if (forward) -width else width }
    return ContentTransform(
        targetContentEnter = enter,
        initialContentExit = exit,
        sizeTransform = SizeTransform(clip = true),
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun AskLockPage(
    applySystemBarPadding: Boolean,
    onEnable: () -> Unit,
    onSkip: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val deviceType = LocalDeviceType.current

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        hero = {
            ScaledUnlockPreview(deviceType = deviceType)
        },
        copy = {
            Text(
                text = stringResource(R.string.onboarding_protection_lock_title),
                style = MaterialTheme.typography.headlineSmallEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(10.dp))
            Text(
                text = stringResource(R.string.onboarding_protection_lock_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 360.dp),
            )
        },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_protection_lock_enable),
                primaryLeadingIcon = Icons.Outlined.Fingerprint,
                primaryTestTag = OnboardingTestTags.PROTECTION_ENABLE,
                onPrimaryClick = onEnable,
                secondaryText = stringResource(R.string.onboarding_protection_lock_skip),
                onSecondaryClick = onSkip,
                secondaryTestTag = OnboardingTestTags.PROTECTION_SKIP,
            )
        },
    )
}

@Composable
private fun ScaledUnlockPreview(
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
) {
    val baseHeight = frameHeight(deviceType)
    val baseWidth = baseHeight * frameAspectRatio(deviceType)

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .padding(vertical = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        val scale = minOf(maxWidth / baseWidth, maxHeight / baseHeight).coerceIn(0.65f, 1.95f)
        Box(
            modifier = Modifier.size(baseWidth * scale, baseHeight * scale),
            contentAlignment = Alignment.Center,
        ) {
            Box(
                modifier = Modifier
                    .requiredSize(baseWidth, baseHeight)
                    .graphicsLayer {
                        scaleX = scale
                        scaleY = scale
                    },
                contentAlignment = Alignment.Center,
            ) {
                UnlockPreview(
                    enabled = true,
                    deviceType = deviceType,
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun AskTimeoutPage(
    selectedMinutes: Int,
    applySystemBarPadding: Boolean,
    onSelect: (Int) -> Unit,
    onContinue: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        hero = {
            TimeoutLockPhonePreview(selectedMinutes = selectedMinutes)
        },
        copy = {
            Text(
                text = stringResource(R.string.onboarding_protection_timeout_title),
                style = MaterialTheme.typography.headlineSmallEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(6.dp))
            Text(
                text = stringResource(R.string.onboarding_protection_timeout_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 360.dp),
            )
            Spacer(Modifier.height(14.dp))
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    TimeoutGridTile(
                        title = timeoutTitle(0),
                        selected = selectedMinutes == 0,
                        onClick = {
                            haptic.feather()
                            onSelect(0)
                        },
                        modifier = Modifier.weight(1f),
                    )
                    TimeoutGridTile(
                        title = timeoutTitle(1),
                        selected = selectedMinutes == 1,
                        onClick = {
                            haptic.feather()
                            onSelect(1)
                        },
                        modifier = Modifier.weight(1f),
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    TimeoutGridTile(
                        title = timeoutTitle(5),
                        selected = selectedMinutes == 5,
                        onClick = {
                            haptic.feather()
                            onSelect(5)
                        },
                        modifier = Modifier.weight(1f),
                    )
                    TimeoutGridTile(
                        title = timeoutTitle(15),
                        selected = selectedMinutes == 15,
                        onClick = {
                            haptic.feather()
                            onSelect(15)
                        },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_continue),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                primaryTestTag = OnboardingTestTags.PROTECTION_TIMEOUT_CONTINUE,
                onPrimaryClick = onContinue,
            )
        },
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun TimeoutLockPhonePreview(
    selectedMinutes: Int,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val timerLabel = timeoutShortLabel(selectedMinutes)

    // Choreographs app screen -> countdown ring -> lock gate -> reset, adapting pace to timeout.
    val countdownSweep = remember { Animatable(0f) }
    val timerAlpha = remember { Animatable(0f) }
    val lockAlpha = remember { Animatable(0f) }

    LaunchedEffect(selectedMinutes) {
        val sweepDuration = when (selectedMinutes) {
            1 -> 900
            5 -> 1250
            else -> 1600
        }
        while (true) {
            countdownSweep.snapTo(0f)
            timerAlpha.snapTo(0f)
            lockAlpha.snapTo(0f)

            delay(650)
            if (selectedMinutes > 0) {
                timerAlpha.animateTo(1f, tween(240, easing = FastOutSlowInEasing))
                countdownSweep.animateTo(360f, tween(sweepDuration, easing = LinearEasing))
            }
            lockAlpha.animateTo(1f, tween(340, easing = FastOutSlowInEasing))
            timerAlpha.snapTo(0f)

            delay(1350)
            lockAlpha.animateTo(0f, tween(380, easing = FastOutSlowInEasing))
            delay(250)
        }
    }

    val overlayStrength = maxOf(timerAlpha.value, lockAlpha.value)

    OnboardingMiniPhoneFrame(modifier = modifier) {
        MiniAppSkeleton(
            modifier = Modifier
                .fillMaxSize()
                .scale(1f - 0.05f * overlayStrength),
        )

        if (timerAlpha.value > 0.01f) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .alpha(timerAlpha.value)
                    .background(scheme.surfaceContainerHighest.copy(alpha = 0.88f)),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Box(
                        modifier = Modifier.size(84.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Canvas(modifier = Modifier.fillMaxSize()) {
                            val stroke = 7.dp.toPx()
                            drawCircle(
                                color = scheme.outlineVariant.copy(alpha = 0.45f),
                                style = Stroke(width = stroke),
                            )
                            drawArc(
                                color = scheme.primary,
                                startAngle = -90f,
                                sweepAngle = countdownSweep.value,
                                useCenter = false,
                                style = Stroke(width = stroke, cap = StrokeCap.Round),
                            )
                        }
                        Icon(
                            imageVector = Icons.Outlined.LockClock,
                            contentDescription = null,
                            tint = scheme.primary,
                            modifier = Modifier.size(28.dp),
                        )
                    }
                    Text(
                        text = timerLabel,
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold,
                        color = scheme.onSurface,
                    )
                }
            }
        }

        if (lockAlpha.value > 0.01f) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .alpha(lockAlpha.value)
                    .background(scheme.surface.copy(alpha = 0.96f)),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Icon(
                        imageVector = Icons.Filled.Lock,
                        contentDescription = null,
                        tint = scheme.primary,
                        modifier = Modifier.size(28.dp),
                    )
                    Box(
                        modifier = Modifier
                            .size(66.dp)
                            .clip(MaterialShapes.Cookie9Sided.toShape())
                            .background(scheme.primaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Fingerprint,
                            contentDescription = null,
                            tint = scheme.onPrimaryContainer,
                            modifier = Modifier.size(34.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun TimeoutGridTile(
    title: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val container by animateColorAsState(
        targetValue = if (selected) scheme.primaryContainer else scheme.surfaceContainerLow,
        label = "timeout_grid_bg",
    )
    val titleColor by animateColorAsState(
        targetValue = if (selected) scheme.onPrimaryContainer else scheme.onSurface,
        label = "timeout_grid_title",
    )

    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(18.dp),
        color = container,
        modifier = modifier,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = titleColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Box(
                modifier = Modifier
                    .size(20.dp)
                    .clip(CircleShape)
                    .background(if (selected) scheme.primary else scheme.surfaceContainerHighest),
                contentAlignment = Alignment.Center,
            ) {
                if (selected) {
                    Icon(
                        imageVector = Icons.Rounded.Check,
                        contentDescription = null,
                        tint = scheme.onPrimary,
                        modifier = Modifier.size(13.dp),
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun AskPrivateScreenPage(
    applySystemBarPadding: Boolean,
    onEnable: () -> Unit,
    onSkip: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        hero = {
            PrivateScreenPhonePreview()
        },
        copy = {
            Text(
                text = stringResource(R.string.onboarding_protection_private_title),
                style = MaterialTheme.typography.headlineSmallEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(10.dp))
            Text(
                text = stringResource(R.string.onboarding_protection_private_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 360.dp),
            )
        },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_protection_private_enable),
                primaryLeadingIcon = Icons.Outlined.VisibilityOff,
                primaryTestTag = OnboardingTestTags.PROTECTION_PRIVATE_ENABLE,
                onPrimaryClick = onEnable,
                secondaryText = stringResource(R.string.onboarding_protection_private_skip),
                onSecondaryClick = onSkip,
                secondaryTestTag = OnboardingTestTags.PROTECTION_PRIVATE_SKIP,
            )
        },
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun PrivateScreenPhonePreview(
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val infinite = rememberInfiniteTransition(label = "private_veil")
    val veilAlpha by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1800, delayMillis = 500, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "veil_alpha",
    )

    OnboardingMiniPhoneFrame(modifier = modifier) {
        MiniAppSkeleton(modifier = Modifier.fillMaxSize())

        Box(
            modifier = Modifier
                .fillMaxSize()
                .alpha(veilAlpha)
                .background(scheme.surfaceContainerHighest.copy(alpha = 0.96f)),
            contentAlignment = Alignment.Center,
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.padding(horizontal = 16.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(68.dp)
                        .clip(MaterialShapes.Cookie9Sided.toShape())
                        .background(scheme.primaryContainer),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Outlined.VisibilityOff,
                        contentDescription = null,
                        tint = scheme.onPrimaryContainer,
                        modifier = Modifier.size(30.dp),
                    )
                }
                Text(
                    text = stringResource(R.string.onboarding_protection_private_preview_label),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

@Composable
internal fun OnboardingMiniPhoneFrame(
    modifier: Modifier = Modifier,
    phoneModifier: Modifier = Modifier,
    aspectRatio: Float = OnboardingMiniPhoneAspect,
    content: @Composable BoxScope.() -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val outerShape = RoundedCornerShape(30.dp)
    val innerShape = RoundedCornerShape(25.dp)

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .padding(vertical = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        val containerAspect = if (maxHeight.value > 0f) maxWidth / maxHeight else aspectRatio
        val frameModifier = if (containerAspect > aspectRatio) {
            Modifier.fillMaxHeight()
        } else {
            Modifier.fillMaxWidth()
        }

        Box(
            modifier = frameModifier
                .aspectRatio(aspectRatio)
                .then(phoneModifier)
                .shadow(
                    elevation = 14.dp,
                    shape = outerShape,
                    ambientColor = scheme.scrim.copy(alpha = 0.14f),
                    spotColor = scheme.scrim.copy(alpha = 0.18f),
                )
                .clip(outerShape)
                .background(scheme.surfaceContainerHighest)
                .border(1.dp, scheme.outlineVariant.copy(alpha = 0.7f), outerShape)
                .padding(5.dp),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .clip(innerShape)
                    .background(scheme.surface),
                content = content,
            )
        }
    }
}

@Composable
private fun MiniAppSkeleton(
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier.padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(0.5f)
                    .height(12.dp)
                    .clip(CircleShape)
                    .background(scheme.primary.copy(alpha = 0.75f)),
            )
            Box(
                modifier = Modifier
                    .size(24.dp)
                    .clip(CircleShape)
                    .background(scheme.surfaceContainerHigh),
            )
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(0.32f)
                .clip(RoundedCornerShape(18.dp))
                .background(scheme.primaryContainer),
        )
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(0.24f),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(16.dp))
                    .background(scheme.secondaryContainer),
            )
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(16.dp))
                    .background(scheme.tertiaryContainer),
            )
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(0.22f)
                .clip(RoundedCornerShape(16.dp))
                .background(scheme.surfaceContainerHigh),
        )
        Box(
            modifier = Modifier
                .fillMaxWidth(0.75f)
                .weight(0.16f)
                .clip(RoundedCornerShape(14.dp))
                .background(scheme.surfaceContainer),
        )
    }
}

@Composable
private fun timeoutTitle(minutes: Int): String = when (minutes) {
    0 -> stringResource(R.string.onboarding_protection_timeout_now)
    1 -> stringResource(R.string.onboarding_protection_timeout_1m)
    5 -> stringResource(R.string.onboarding_protection_timeout_5m)
    else -> stringResource(R.string.onboarding_protection_timeout_15m)
}

@Composable
private fun timeoutShortLabel(minutes: Int): String = when (minutes) {
    0 -> stringResource(R.string.onboarding_protection_timeout_now)
    else -> "${minutes} min"
}
