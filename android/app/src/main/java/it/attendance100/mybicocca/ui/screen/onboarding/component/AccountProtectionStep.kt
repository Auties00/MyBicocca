package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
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
import androidx.compose.material3.TextButton
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.onboarding.AccountProtectionDraft
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.ProtectionStage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.UnlockPreview

private val ProtectionTimeouts = listOf(0, 1, 5, 15)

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
    val haptic = rememberHapticManager()
    val deviceType = LocalDeviceType.current

    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Surface(
                shape = RoundedCornerShape(32.dp),
                color = scheme.surfaceContainerLow,
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 420.dp),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 28.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    UnlockPreview(
                        enabled = true,
                        deviceType = deviceType,
                    )
                }
            }

            Spacer(Modifier.height(28.dp))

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
        }

        OnboardingBottomActionDock(
            applySystemBarPadding = applySystemBarPadding,
            modifier = Modifier.widthIn(max = 460.dp),
        ) {
            OnboardingPrimaryButton(
                text = stringResource(R.string.onboarding_protection_lock_enable),
                leadingIcon = Icons.Outlined.Fingerprint,
                onClick = onEnable,
                modifier = Modifier.testTag(OnboardingTestTags.PROTECTION_ENABLE),
            )
            TextButton(
                onClick = {
                    haptic.tap()
                    onSkip()
                },
                modifier = Modifier
                    .heightIn(min = 44.dp)
                    .testTag(OnboardingTestTags.PROTECTION_SKIP),
            ) {
                Text(
                    text = stringResource(R.string.onboarding_protection_lock_skip),
                    fontWeight = FontWeight.Medium,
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

    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            TimeoutDialHero(
                selectedMinutes = selectedMinutes,
                modifier = Modifier.padding(top = 8.dp),
            )

            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = stringResource(R.string.onboarding_protection_timeout_title),
                    style = MaterialTheme.typography.headlineSmallEmphasized,
                    fontWeight = FontWeight.Bold,
                    color = scheme.onSurface,
                    textAlign = TextAlign.Center,
                )
                Text(
                    text = stringResource(R.string.onboarding_protection_timeout_body),
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.widthIn(max = 360.dp),
                )
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 460.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                ProtectionTimeouts.forEach { minutes ->
                    TimeoutChoiceTile(
                        title = timeoutTitle(minutes),
                        subtitle = timeoutDescription(minutes),
                        selected = selectedMinutes == minutes,
                        onClick = {
                            haptic.feather()
                            onSelect(minutes)
                        },
                    )
                }
            }
        }

        OnboardingBottomActionDock(
            applySystemBarPadding = applySystemBarPadding,
            modifier = Modifier.widthIn(max = 460.dp),
        ) {
            OnboardingPrimaryButton(
                text = stringResource(R.string.onboarding_continue),
                leadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                onClick = onContinue,
                modifier = Modifier.testTag(OnboardingTestTags.PROTECTION_TIMEOUT_CONTINUE),
            )
        }
    }
}

@Composable
private fun TimeoutDialHero(
    selectedMinutes: Int,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val targetSweep = when (selectedMinutes) {
        0 -> 36f
        1 -> 115f
        5 -> 220f
        else -> 325f
    }
    val animatedSweep by animateFloatAsState(
        targetValue = targetSweep,
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioMediumBouncy,
            stiffness = Spring.StiffnessLow,
        ),
        label = "timeout_sweep",
    )

    Box(
        modifier = modifier.size(120.dp),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val strokeWidth = 10.dp.toPx()
            drawCircle(
                color = scheme.surfaceContainerHighest,
                style = Stroke(width = strokeWidth),
            )
            drawArc(
                color = scheme.primary,
                startAngle = -90f,
                sweepAngle = animatedSweep,
                useCenter = false,
                style = Stroke(width = strokeWidth, cap = StrokeCap.Round),
            )
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(
                imageVector = Icons.Outlined.LockClock,
                contentDescription = null,
                tint = scheme.primary,
                modifier = Modifier.size(30.dp),
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = if (selectedMinutes == 0) "0m" else "${selectedMinutes}m",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
            )
        }
    }
}

@Composable
private fun TimeoutChoiceTile(
    title: String,
    subtitle: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val container by animateColorAsState(
        targetValue = if (selected) scheme.primaryContainer else scheme.surfaceContainerLow,
        label = "timeout_tile_bg",
    )
    val titleColor by animateColorAsState(
        targetValue = if (selected) scheme.onPrimaryContainer else scheme.onSurface,
        label = "timeout_tile_title",
    )
    val subtitleColor by animateColorAsState(
        targetValue = if (selected) scheme.onPrimaryContainer.copy(alpha = 0.8f) else scheme.onSurfaceVariant,
        label = "timeout_tile_subtitle",
    )

    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(20.dp),
        color = container,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 18.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = titleColor,
                )
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = subtitleColor,
                )
            }
            Box(
                modifier = Modifier
                    .size(26.dp)
                    .clip(CircleShape)
                    .background(if (selected) scheme.primary else scheme.surfaceContainerHighest),
                contentAlignment = Alignment.Center,
            ) {
                if (selected) {
                    Icon(
                        imageVector = Icons.Rounded.Check,
                        contentDescription = null,
                        tint = scheme.onPrimary,
                        modifier = Modifier.size(16.dp),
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
    val haptic = rememberHapticManager()

    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            PrivateScreenAnimatedPreview(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 420.dp),
            )

            Spacer(Modifier.height(28.dp))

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
        }

        OnboardingBottomActionDock(
            applySystemBarPadding = applySystemBarPadding,
            modifier = Modifier.widthIn(max = 460.dp),
        ) {
            OnboardingPrimaryButton(
                text = stringResource(R.string.onboarding_protection_private_enable),
                leadingIcon = Icons.Outlined.VisibilityOff,
                onClick = onEnable,
                modifier = Modifier.testTag(OnboardingTestTags.PROTECTION_PRIVATE_ENABLE),
            )
            TextButton(
                onClick = {
                    haptic.tap()
                    onSkip()
                },
                modifier = Modifier
                    .heightIn(min = 44.dp)
                    .testTag(OnboardingTestTags.PROTECTION_PRIVATE_SKIP),
            ) {
                Text(
                    text = stringResource(R.string.onboarding_protection_private_skip),
                    fontWeight = FontWeight.Medium,
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun PrivateScreenAnimatedPreview(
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

    Surface(
        shape = RoundedCornerShape(32.dp),
        color = scheme.surfaceContainerLow,
        modifier = modifier,
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 28.dp, horizontal = 24.dp),
            contentAlignment = Alignment.Center,
        ) {
            Box(
                modifier = Modifier
                    .width(176.dp)
                    .height(228.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .background(scheme.surface)
                    .border(1.5.dp, scheme.outlineVariant.copy(alpha = 0.7f), RoundedCornerShape(24.dp)),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(0.55f)
                            .height(10.dp)
                            .clip(CircleShape)
                            .background(scheme.primary.copy(alpha = 0.7f)),
                    )
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(54.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(scheme.primaryContainer),
                    )
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(42.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(scheme.secondaryContainer),
                    )
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(0.75f)
                            .height(42.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(scheme.surfaceContainerHigh),
                    )
                }

                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .alpha(veilAlpha)
                        .background(scheme.surfaceContainerHighest.copy(alpha = 0.96f)),
                    contentAlignment = Alignment.Center,
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(62.dp)
                                .clip(MaterialShapes.Cookie9Sided.toShape())
                                .background(scheme.primaryContainer),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.VisibilityOff,
                                contentDescription = null,
                                tint = scheme.onPrimaryContainer,
                                modifier = Modifier.size(28.dp),
                            )
                        }
                        Text(
                            text = stringResource(R.string.onboarding_protection_private_preview_label),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.padding(horizontal = 12.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun timeoutTitle(minutes: Int): String = when (minutes) {
    0 -> stringResource(R.string.onboarding_protection_timeout_now)
    1 -> stringResource(R.string.onboarding_protection_timeout_1m)
    5 -> stringResource(R.string.onboarding_protection_timeout_5m)
    else -> stringResource(R.string.onboarding_protection_timeout_15m)
}

@Composable
private fun timeoutDescription(minutes: Int): String = when (minutes) {
    0 -> stringResource(R.string.onboarding_protection_timeout_now_desc)
    1 -> stringResource(R.string.onboarding_protection_timeout_1m_desc)
    5 -> stringResource(R.string.onboarding_protection_timeout_5m_desc)
    else -> stringResource(R.string.onboarding_protection_timeout_15m_desc)
}
