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
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import it.attendance100.mybicocca.ui.screen.calendar.theme.DarkEventPalette
import it.attendance100.mybicocca.ui.screen.calendar.theme.LightEventPalette
import it.attendance100.mybicocca.ui.screen.onboarding.AccountProtectionDraft
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.ProtectionStage
import it.attendance100.mybicocca.ui.screen.settings.component.LandingPageOn
import it.attendance100.mybicocca.ui.screen.settings.component.SysNavBarPreview
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.CloseMillis
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.HomeHoldMillis
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.LandingHoldMillis
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.OpenMillis
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.OsHomeScreen
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.frameHeight
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import kotlinx.coroutines.delay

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
            LockProtectionDevicePreview(deviceType = deviceType)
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
private fun LockProtectionDevicePreview(
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
) {
    val spec = onboardingDeviceSpec(deviceType)
    val baseHeight = frameHeight(deviceType)
    val baseWidth = baseHeight * spec.aspectRatio

    var frameCoords by remember(deviceType) { mutableStateOf<LayoutCoordinates?>(null) }
    var logoCoords by remember(deviceType) { mutableStateOf<LayoutCoordinates?>(null) }
    val anchor = remember(frameCoords, logoCoords) { resolveLauncherAnchor(frameCoords, logoCoords) }

    val progress = remember { Animatable(0f) }
    var closing by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        val open = tween<Float>(durationMillis = OpenMillis, easing = FastOutSlowInEasing)
        val close = tween<Float>(durationMillis = CloseMillis, easing = FastOutSlowInEasing)
        while (true) {
            closing = false
            progress.snapTo(0f)
            delay(HomeHoldMillis.toLong())
            progress.animateTo(1f, open)
            delay(LandingHoldMillis.toLong())
            closing = true
            progress.animateTo(0f, close)
        }
    }

    val navBarOffset = if (closing) lockNavBarLift(progress.value) else 0.dp

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        BoxWithConstraints(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center,
        ) {
            val scale = (maxWidth / baseWidth).coerceAtLeast(0.1f)
            Box(
                modifier = Modifier
                    .requiredSize(baseWidth, baseHeight)
                    .graphicsLayer {
                        scaleX = scale
                        scaleY = scale
                    }
                    .onGloballyPositioned { frameCoords = it },
            ) {
                OsHomeScreen(
                    deviceType = deviceType,
                    modifier = Modifier.fillMaxSize(),
                    onLogoPositioned = { logoCoords = it },
                )

                if (progress.value > 0.001f) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .graphicsLayer {
                                transformOrigin = anchor
                                scaleX = progress.value
                                scaleY = progress.value
                            },
                    ) {
                        LandingPageOn(deviceType, Modifier.fillMaxSize())
                    }
                }

                SysNavBarPreview(
                    Modifier
                        .align(Alignment.BottomCenter)
                        .offset(y = navBarOffset),
                )
            }
        }
    }
}

private fun resolveLauncherAnchor(
    frame: LayoutCoordinates?,
    logo: LayoutCoordinates?,
): TransformOrigin {
    if (frame == null || logo == null || !frame.isAttached || !logo.isAttached) {
        return TransformOrigin.Center
    }
    val w = frame.size.width.toFloat()
    val h = frame.size.height.toFloat()
    if (w <= 0f || h <= 0f) return TransformOrigin.Center
    val center = frame.localPositionOf(
        sourceCoordinates = logo,
        relativeToSource = Offset(logo.size.width / 2f, logo.size.height / 2f),
    )
    return TransformOrigin((center.x / w).coerceIn(0f, 1f), (center.y / h).coerceIn(0f, 1f))
}

private fun lockNavBarLift(progress: Float): Dp {
    val peak = 0.25f
    val t = (if (progress <= peak) progress / peak else (1f - progress) / (1f - peak)).coerceIn(0f, 1f)
    val eased = t * t * (3f - 2f * t)
    return -(5.dp * eased)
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
    val deviceType = LocalDeviceType.current

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        hero = {
            TimeoutLockPhonePreview(
                selectedMinutes = selectedMinutes,
                deviceType = deviceType,
            )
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
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val timerLabel = timeoutShortLabel(selectedMinutes)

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

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        ProtectionAppBackdrop(
            deviceType = deviceType,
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
    val deviceType = LocalDeviceType.current

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        hero = {
            PrivateScreenPhonePreview(deviceType = deviceType)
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
    deviceType: DeviceType,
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

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        ProtectionAppBackdrop(
            deviceType = deviceType,
            modifier = Modifier
                .fillMaxSize()
                .scale(1f - 0.06f * veilAlpha),
        )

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
private fun ProtectionAppBackdrop(
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
) {
    val dark = LocalDarkTheme.current
    val palette = if (dark) DarkEventPalette else LightEventPalette

    VirtualDeviceViewport(deviceType = deviceType, modifier = modifier) {
        PreviewAppShell(
            deviceType = deviceType,
            selectedTab = ShellTab.Calendar,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 20.dp, vertical = 16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                listOf(palette.inProgress, palette.variants[7], palette.appointment).forEachIndexed { idx, swatch ->
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                            .clip(RoundedCornerShape(12.dp))
                            .background(swatch.container),
                    ) {
                        Box(
                            modifier = Modifier
                                .width(3.dp)
                                .fillMaxHeight()
                                .background(swatch.accent),
                        )
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(horizontal = 16.dp, vertical = 14.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            PreviewSkeletonBar(0.32f, 8.dp, swatch.onContainer.copy(alpha = 0.42f))
                            PreviewSkeletonBar(0.72f - idx * 0.08f, 12.dp, swatch.onContainer.copy(alpha = 0.78f))
                            Spacer(Modifier.weight(1f))
                            PreviewSkeletonBar(0.42f, 8.dp, swatch.onContainer.copy(alpha = 0.48f))
                        }
                    }
                }
            }
        }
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
