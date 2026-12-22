package it.attendance100.mybicocca.ui.screen.onboarding.component

import android.content.res.Configuration
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.Crossfade
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.outlined.Fingerprint
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.lock.BiometricCapability
import it.attendance100.mybicocca.ui.screen.lock.findFragmentActivity
import it.attendance100.mybicocca.ui.screen.lock.promptBiometric
import it.attendance100.mybicocca.ui.screen.lock.rememberBiometricCapability
import it.attendance100.mybicocca.ui.screen.onboarding.AccountProtectionDraft
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.ProtectionStage
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.Fingerprint
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.School
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.ui.screen.settings.component.LandingPageOff
import it.attendance100.mybicocca.ui.screen.settings.component.SysNavBarPreview
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.CloseMillis
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.HomeHoldMillis
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.LandingHoldMillis
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.OpenMillis
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.OsHomeScreen
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.frameHeight
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import kotlinx.coroutines.delay

private val TimeoutOptions = listOf(0, 1, 5, 15)

// Share of the action row the left button takes on each stage; 0 hides it.
private const val LockSkipFraction = 0.40f
private const val PrivateChoiceFraction = 0.5f

/**
 * The three app-protection questions on one page: the device preview stays put while the copy
 * slides between stages and the action row morphs from [Not now | Enable lock] to a full-width
 * Continue and then to two equal choices. Phones without usable biometrics get the password
 * variant, since the lock then falls back to the university password.
 */
@Composable
internal fun AccountProtectionStepPage(
    draft: AccountProtectionDraft,
    stage: ProtectionStage,
    applySystemBarPadding: Boolean,
    onEnableLock: () -> Unit,
    onSkipLock: () -> Unit,
    onSelectTimeout: (Int) -> Unit,
    onConfirmTimeout: () -> Unit,
    onCompletePrivateScreen: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    biometric: Boolean = rememberBiometricCapability() == BiometricCapability.Available,
) {
    val deviceType = LocalDeviceType.current
    val activity = LocalContext.current.findFragmentActivity()
    val promptTitle = stringResource(R.string.onboarding_protection_prompt_title)
    val promptSubtitle = stringResource(R.string.onboarding_protection_prompt_subtitle)
    val promptCancel = stringResource(R.string.common_cancel)

    // A cancelled or failed scan leaves the user on this stage to try again or skip.
    val enableLock: () -> Unit = {
        if (biometric && activity != null) {
            promptBiometric(
                activity = activity,
                title = promptTitle,
                subtitle = promptSubtitle,
                negativeButton = promptCancel,
                onSuccess = onEnableLock,
                onError = { _, _ -> },
            )
        } else {
            onEnableLock()
        }
    }

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        modifier = modifier,
        // Keep the outer copy slot top-aligned at all times so changing stage never snaps the
        // outgoing stage vertically mid-slide; each stage aligns itself inside the fixed-min-height box.
        centerCopyVertically = false,
        hero = {
            AccountProtectionDevicePreview(
                deviceType = deviceType,
                stage = stage,
                biometric = biometric,
            )
        },
        copy = {
            AnimatedContent(
                targetState = stage,
                transitionSpec = { protectionCopySlide(forward = targetState.ordinal > initialState.ordinal) },
                contentKey = { it },
                label = "protection_copy",
                modifier = Modifier.fillMaxWidth(),
            ) { shown ->
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 148.dp),
                    contentAlignment = if (shown == ProtectionStage.AskTimeout) {
                        Alignment.TopCenter
                    } else {
                        Alignment.Center
                    },
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        when (shown) {
                            ProtectionStage.AskLock -> LockCopy(biometric = biometric)
                            ProtectionStage.AskTimeout -> TimeoutCopy(
                                selectedMinutes = draft.timeoutMinutes,
                                onSelect = onSelectTimeout,
                            )
                            ProtectionStage.AskPrivateScreen -> PrivateScreenCopy()
                        }
                    }
                }
            }
        },
        bottomActions = {
            ProtectionActionRow(
                stage = stage,
                biometric = biometric,
                onLeft = {
                    when (stage) {
                        ProtectionStage.AskLock -> onSkipLock()
                        ProtectionStage.AskTimeout -> Unit
                        ProtectionStage.AskPrivateScreen -> onCompletePrivateScreen(false)
                    }
                },
                onRight = {
                    when (stage) {
                        ProtectionStage.AskLock -> enableLock()
                        ProtectionStage.AskTimeout -> onConfirmTimeout()
                        ProtectionStage.AskPrivateScreen -> onCompletePrivateScreen(true)
                    }
                },
            )
        },
    )
}

// The leaving copy slides fully past the screen edge while the next one slides in behind it.
private fun protectionCopySlide(forward: Boolean): ContentTransform {
    val spec = tween<IntOffset>(durationMillis = 380, easing = FastOutSlowInEasing)
    val enter = slideInHorizontally(spec) { width -> if (forward) width * 5 / 4 else -width * 5 / 4 }
    val exit = slideOutHorizontally(spec) { width -> if (forward) -width * 5 / 4 else width * 5 / 4 }
    return ContentTransform(
        targetContentEnter = enter,
        initialContentExit = exit,
        sizeTransform = SizeTransform(clip = false),
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun StageTitle(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.headlineSmallEmphasized,
        fontWeight = FontWeight.Bold,
        color = MaterialTheme.colorScheme.onSurface,
        textAlign = TextAlign.Center,
    )
}

@Composable
private fun StageBody(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        modifier = Modifier.widthIn(max = 360.dp),
    )
}

@Composable
private fun LockCopy(biometric: Boolean) {
    StageTitle(stringResource(R.string.onboarding_protection_lock_title))
    Spacer(Modifier.height(10.dp))
    StageBody(
        stringResource(
            if (biometric) R.string.onboarding_protection_lock_body else R.string.onboarding_protection_lock_body_password,
        ),
    )
}

@Composable
private fun TimeoutCopy(
    selectedMinutes: Int,
    onSelect: (Int) -> Unit,
) {
    val haptic = rememberHapticManager()
    StageTitle(stringResource(R.string.onboarding_protection_timeout_title))
    Spacer(Modifier.height(6.dp))
    StageBody(stringResource(R.string.onboarding_protection_timeout_body))
    Spacer(Modifier.height(14.dp))
    // One row, so the choices fit under the fixed device preview without scrolling.
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        TimeoutOptions.forEach { minutes ->
            TimeoutGridTile(
                title = timeoutShortTitle(minutes),
                selected = selectedMinutes == minutes,
                onClick = {
                    haptic.feather()
                    onSelect(minutes)
                },
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun PrivateScreenCopy() {
    StageTitle(stringResource(R.string.onboarding_protection_private_title))
    Spacer(Modifier.height(10.dp))
    StageBody(stringResource(R.string.onboarding_protection_private_body))
}

private data class ActionLabel(val text: String, val icon: ImageVector?)

/**
 * One row for all three stages, so the buttons morph instead of being replaced: the left button's
 * width and color animate between stages and both labels crossfade.
 */
@Composable
private fun ProtectionActionRow(
    stage: ProtectionStage,
    biometric: Boolean,
    onLeft: () -> Unit,
    onRight: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    val brandContainer = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val choicesEqual = stage == ProtectionStage.AskPrivateScreen

    val leftFraction by animateFloatAsState(
        targetValue = when (stage) {
            ProtectionStage.AskLock -> LockSkipFraction
            ProtectionStage.AskTimeout -> 0f
            ProtectionStage.AskPrivateScreen -> PrivateChoiceFraction
        },
        animationSpec = motion.defaultSpatialSpec(),
        label = "protection_left_fraction",
    )
    val leftContainer by animateColorAsState(
        targetValue = if (choicesEqual) brandContainer else scheme.surfaceContainerHighest,
        animationSpec = motion.defaultEffectsSpec(),
        label = "protection_left_container",
    )
    val leftContent by animateColorAsState(
        targetValue = if (choicesEqual) brandContent else scheme.onSurface,
        animationSpec = motion.defaultEffectsSpec(),
        label = "protection_left_content",
    )

    val leftLabel = when (stage) {
        ProtectionStage.AskLock -> ActionLabel(stringResource(R.string.onboarding_protection_lock_skip), Icons.Outlined.Schedule)
        ProtectionStage.AskTimeout -> null
        ProtectionStage.AskPrivateScreen ->
            ActionLabel(stringResource(R.string.onboarding_protection_private_skip), Icons.Outlined.Visibility)
    }
    val rightLabel = when (stage) {
        ProtectionStage.AskLock -> ActionLabel(
            stringResource(R.string.onboarding_protection_lock_enable),
            if (biometric) Icons.Outlined.Fingerprint else Icons.Outlined.Lock,
        )
        ProtectionStage.AskTimeout ->
            ActionLabel(stringResource(R.string.onboarding_continue), Icons.AutoMirrored.Rounded.ArrowForward)
        ProtectionStage.AskPrivateScreen ->
            ActionLabel(stringResource(R.string.onboarding_protection_private_enable), Icons.Outlined.VisibilityOff)
    }
    val leftTag = when (stage) {
        ProtectionStage.AskLock -> OnboardingTestTags.PROTECTION_SKIP
        ProtectionStage.AskTimeout -> null
        ProtectionStage.AskPrivateScreen -> OnboardingTestTags.PROTECTION_PRIVATE_SKIP
    }
    val rightTag = when (stage) {
        ProtectionStage.AskLock -> OnboardingTestTags.PROTECTION_ENABLE
        ProtectionStage.AskTimeout -> OnboardingTestTags.PROTECTION_TIMEOUT_CONTINUE
        ProtectionStage.AskPrivateScreen -> OnboardingTestTags.PROTECTION_PRIVATE_ENABLE
    }

    // Gap and the right button's connected corner fade out as the left button closes.
    val presence = (leftFraction / LockSkipFraction).coerceIn(0f, 1f)
    val gap = 4.dp * presence
    val rightStartCorner = lerp(ActionPillRadius, ActionConnectedRadius, presence)

    BoxWithConstraints(modifier = modifier.fillMaxWidth()) {
        val leftWidth = (maxWidth - gap) * leftFraction
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(gap),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (leftWidth > 1.dp) {
                val usable = leftLabel != null
                Button(
                    onClick = {
                        haptic.tap()
                        onLeft()
                    },
                    enabled = usable,
                    shape = RoundedCornerShape(
                        topStart = ActionPillRadius,
                        bottomStart = ActionPillRadius,
                        topEnd = ActionConnectedRadius,
                        bottomEnd = ActionConnectedRadius,
                    ),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = leftContainer,
                        contentColor = leftContent,
                        disabledContainerColor = leftContainer,
                        disabledContentColor = leftContent,
                    ),
                    contentPadding = PaddingValues(horizontal = if (choicesEqual) 16.dp else 20.dp),
                    modifier = Modifier
                        .width(leftWidth)
                        .height(ActionBarHeight)
                        .then(if (leftTag != null) Modifier.testTag(leftTag) else Modifier)
                        .then(if (usable) Modifier else Modifier.clearAndSetSemantics { }),
                ) {
                    ActionLabelContent(label = leftLabel, compact = true)
                }
            }

            Button(
                onClick = {
                    haptic.tap()
                    onRight()
                },
                shape = RoundedCornerShape(
                    topStart = rightStartCorner,
                    bottomStart = rightStartCorner,
                    topEnd = ActionPillRadius,
                    bottomEnd = ActionPillRadius,
                ),
                colors = ButtonDefaults.buttonColors(
                    containerColor = brandContainer,
                    contentColor = brandContent,
                ),
                contentPadding = PaddingValues(horizontal = if (leftLabel != null) 18.dp else 24.dp),
                modifier = Modifier
                    .weight(1f)
                    .height(ActionBarHeight)
                    .testTag(rightTag),
            ) {
                ActionLabelContent(label = rightLabel, compact = leftLabel != null)
            }
        }
    }
}

@Composable
private fun ActionLabelContent(label: ActionLabel?, compact: Boolean) {
    Crossfade(
        targetState = label,
        animationSpec = tween(durationMillis = 260),
        label = "protection_action_label",
    ) { shown ->
        if (shown == null) return@Crossfade
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            if (shown.icon != null) {
                Icon(
                    imageVector = shown.icon,
                    contentDescription = null,
                    modifier = Modifier.size(if (compact) 18.dp else 20.dp),
                )
                Spacer(Modifier.width(8.dp))
            }
            Text(
                text = shown.text,
                style = if (compact) MaterialTheme.typography.titleSmall else MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Clip,
            )
        }
    }
}

@Composable
private fun AccountProtectionDevicePreview(
    deviceType: DeviceType,
    stage: ProtectionStage,
    biometric: Boolean,
    modifier: Modifier = Modifier,
) {
    val showRecents = stage == ProtectionStage.AskPrivateScreen
    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        Crossfade(
            targetState = showRecents,
            animationSpec = tween(durationMillis = 360, easing = FastOutSlowInEasing),
            label = "protection_hero_mode",
        ) { recents ->
            if (recents) {
                PrivateScreenRecentsViewport(deviceType = deviceType)
            } else {
                OnboardingLauncherLockViewport(
                    deviceType = deviceType,
                    biometric = biometric,
                )
            }
        }
    }
}

/**
 * Onboarding-only launcher-to-lock-screen loop, sized for the larger onboarding device frame
 * (leaving the compact settingsSecurity [LandingPageOn] untouched).
 */
@Composable
private fun OnboardingLauncherLockViewport(
    deviceType: DeviceType,
    biometric: Boolean,
    modifier: Modifier = Modifier,
) {
    val spec = rememberOnboardingDeviceSpec(deviceType)
    val baseHeight = frameHeight(deviceType)
    val baseWidth = baseHeight * spec.aspectRatio
    val inspection = LocalInspectionMode.current

    var frameCoords by remember(deviceType) { mutableStateOf<LayoutCoordinates?>(null) }
    var logoCoords by remember(deviceType) { mutableStateOf<LayoutCoordinates?>(null) }
    val anchor = remember(frameCoords, logoCoords) { resolveLauncherAnchor(frameCoords, logoCoords) }

    val progress = remember { Animatable(if (inspection) 1f else 0f) }
    var closing by remember { mutableStateOf(false) }

    LaunchedEffect(inspection) {
        if (inspection) return@LaunchedEffect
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

    BoxWithConstraints(
        modifier = modifier.fillMaxSize(),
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
                    OnboardingLockLandingPage(
                        deviceType = deviceType,
                        biometric = biometric,
                        modifier = Modifier.fillMaxSize(),
                    )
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

/**
 * Full-size onboarding lock screen: padlock dead-center (same size as the settings preview), and a
 * much smaller fingerprint glyph centered 3/4 of the way down to mirror an under-display sensor.
 */
@Composable
private fun OnboardingLockLandingPage(
    deviceType: DeviceType,
    biometric: Boolean,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val lockSize = when (deviceType) {
        DeviceType.Phone -> 34.dp
        DeviceType.Foldable -> 40.dp
        DeviceType.Tablet -> 34.dp
    }
    val fingerprintSize = when (deviceType) {
        DeviceType.Phone -> 20.dp
        DeviceType.Foldable -> 24.dp
        DeviceType.Tablet -> 22.dp
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(scheme.background),
    ) {
        Icon(
            imageVector = Icons.Filled.Lock,
            contentDescription = null,
            tint = scheme.primary,
            modifier = Modifier
                .align(Alignment.Center)
                .size(lockSize),
        )

        if (biometric) {
            Box(
                modifier = Modifier
                    .align(BiasAlignment(horizontalBias = 0f, verticalBias = 0.5f))
                    .size(fingerprintSize + 10.dp)
                    .clip(CircleShape)
                    .background(scheme.primaryContainer.copy(alpha = 0.45f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Filled.Fingerprint,
                    contentDescription = null,
                    tint = scheme.primary,
                    modifier = Modifier.size(fingerprintSize),
                )
            }
        } else {
            Row(
                modifier = Modifier
                    .align(BiasAlignment(horizontalBias = 0f, verticalBias = 0.5f))
                    .clip(RoundedCornerShape(10.dp))
                    .background(scheme.surfaceContainerHigh)
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(5.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                repeat(4) {
                    Box(
                        modifier = Modifier
                            .size(5.dp)
                            .clip(CircleShape)
                            .background(scheme.primary),
                    )
                }
            }
        }
    }
}

/**
 * Loops a swipe-up into Android Recents: a fake Messages app on the left keeps all its chat
 * content visible, while MyBicocca's card blanks out to a flat empty color.
 */
@Composable
private fun PrivateScreenRecentsViewport(
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val spec = rememberOnboardingDeviceSpec(deviceType)
    val baseHeight = frameHeight(deviceType)
    val baseWidth = baseHeight * spec.aspectRatio
    val inspection = LocalInspectionMode.current

    val recentsProgress = remember { Animatable(if (inspection) 1f else 0f) }

    LaunchedEffect(inspection) {
        if (inspection) return@LaunchedEffect
        val enterSpec = tween<Float>(durationMillis = 680, easing = FastOutSlowInEasing)
        val exitSpec = tween<Float>(durationMillis = 560, easing = FastOutSlowInEasing)
        while (true) {
            recentsProgress.snapTo(0f)
            delay(1_150L)
            recentsProgress.animateTo(1f, enterSpec)
            delay(2_600L)
            recentsProgress.animateTo(0f, exitSpec)
        }
    }

    val t = recentsProgress.value
    val cardScale = 1f - 0.38f * t
    val cardRadius = lerp(0.dp, 14.dp, t)
    val blankAlpha = ((t - 0.18f) / 0.42f).coerceIn(0f, 1f)
    val headerAlpha = ((t - 0.55f) / 0.45f).coerceIn(0f, 1f)
    val navLift = -(6.dp * (1f - kotlin.math.abs(t * 2f - 1f)).coerceIn(0f, 1f))

    BoxWithConstraints(
        modifier = modifier.fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        val scale = (maxWidth / baseWidth).coerceAtLeast(0.1f)
        Box(
            modifier = Modifier
                .requiredSize(baseWidth, baseHeight)
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                },
        ) {
            // Dimmed home wallpaper behind the Recents carousel.
            OsHomeScreen(
                deviceType = deviceType,
                modifier = Modifier.fillMaxSize(),
            )
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(scheme.scrim.copy(alpha = 0.56f * t)),
            )

            // Neighbor app card on the left: fake Messages app with fully visible chat content.
            if (t > 0.05f) {
                val neighborShiftX = baseWidth * (-1.10f + 0.60f * t)
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .offset(x = neighborShiftX, y = 4.dp * t)
                        .graphicsLayer {
                            scaleX = cardScale
                            scaleY = cardScale
                            alpha = ((t - 0.08f) / 0.5f).coerceIn(0f, 1f)
                        },
                ) {
                    Column(modifier = Modifier.fillMaxSize()) {
                        RecentsAppHeader(
                            icon = Icons.Filled.ChatBubble,
                            iconBg = scheme.tertiaryContainer,
                            iconTint = scheme.onTertiaryContainer,
                            label = "Messages",
                            modifier = Modifier
                                .padding(bottom = 6.dp)
                                .alpha(headerAlpha),
                        )
                        FakeMessagesAppPreview(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(cardRadius))
                                .border(
                                    width = 1.dp,
                                    color = scheme.outlineVariant.copy(alpha = 0.5f),
                                    shape = RoundedCornerShape(cardRadius),
                                ),
                        )
                    }
                }
            }

            // MyBicocca card: shrinks into Recents and blanks out to a flat empty color.
            val myBicoccaShiftX = baseWidth * (0.20f * t)
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .offset(x = myBicoccaShiftX, y = 4.dp * t)
                    .graphicsLayer {
                        scaleX = cardScale
                        scaleY = cardScale
                    },
            ) {
                Column(modifier = Modifier.fillMaxSize()) {
                    if (t > 0.05f) {
                        RecentsAppHeader(
                            icon = Icons.Filled.School,
                            iconBg = scheme.primaryContainer,
                            iconTint = scheme.onPrimaryContainer,
                            label = "MyBicocca",
                            modifier = Modifier
                                .padding(bottom = 6.dp)
                                .alpha(headerAlpha),
                        )
                    }
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(cardRadius))
                            .then(
                                if (t > 0.05f) {
                                    Modifier.border(
                                        width = 1.dp,
                                        color = scheme.outlineVariant.copy(alpha = 0.55f * t),
                                        shape = RoundedCornerShape(cardRadius),
                                    )
                                } else {
                                    Modifier
                                },
                            ),
                    ) {
                        LandingPageOff(
                            deviceType = deviceType,
                            modifier = Modifier.fillMaxSize(),
                        )
                        // Flat empty color hiding MyBicocca's content in Recents.
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .alpha(blankAlpha)
                                .background(scheme.surfaceContainerHighest),
                        )
                    }
                }
            }

            SysNavBarPreview(
                Modifier
                    .align(Alignment.BottomCenter)
                    .offset(y = navLift),
            )
        }
    }
}

@Composable
private fun RecentsAppHeader(
    icon: ImageVector,
    iconBg: androidx.compose.ui.graphics.Color,
    iconTint: androidx.compose.ui.graphics.Color,
    label: String,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        Box(
            modifier = Modifier
                .size(16.dp)
                .clip(CircleShape)
                .background(iconBg),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = iconTint,
                modifier = Modifier.size(10.dp),
            )
        }
        Spacer(Modifier.width(5.dp))
        Text(
            text = label,
            fontSize = 10.sp,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
        )
    }
}

/** Stylized Google Messages-like chat screen so the neighbor card visibly exposes content. */
@Composable
private fun FakeMessagesAppPreview(modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier
            .background(scheme.surface)
            .padding(8.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        // Fake top app bar with avatar + contact bar.
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Box(
                modifier = Modifier
                    .size(18.dp)
                    .clip(CircleShape)
                    .background(scheme.tertiaryContainer),
            )
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Box(
                    modifier = Modifier
                        .width(46.dp)
                        .height(5.dp)
                        .clip(CircleShape)
                        .background(scheme.onSurface.copy(alpha = 0.7f)),
                )
                Box(
                    modifier = Modifier
                        .width(28.dp)
                        .height(3.5.dp)
                        .clip(CircleShape)
                        .background(scheme.onSurfaceVariant.copy(alpha = 0.4f)),
                )
            }
        }

        // Chat bubbles.
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .padding(vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
        ) {
            ChatBubbleMock(
                widthFraction = 0.72f,
                height = 16.dp,
                outgoing = false,
            )
            ChatBubbleMock(
                widthFraction = 0.64f,
                height = 22.dp,
                outgoing = true,
            )
            ChatBubbleMock(
                widthFraction = 0.80f,
                height = 20.dp,
                outgoing = false,
            )
            ChatBubbleMock(
                widthFraction = 0.56f,
                height = 16.dp,
                outgoing = true,
            )
        }

        // Bottom compose pill.
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(16.dp)
                .clip(CircleShape)
                .background(scheme.surfaceContainerHigh)
                .padding(horizontal = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Box(
                modifier = Modifier
                    .width(34.dp)
                    .height(4.dp)
                    .clip(CircleShape)
                    .background(scheme.onSurfaceVariant.copy(alpha = 0.35f)),
            )
            Box(
                modifier = Modifier
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(scheme.primary),
            )
        }
    }
}

@Composable
private fun ChatBubbleMock(
    widthFraction: Float,
    height: Dp,
    outgoing: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = if (outgoing) Arrangement.End else Arrangement.Start,
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(widthFraction)
                .height(height)
                .clip(
                    RoundedCornerShape(
                        topStart = 9.dp,
                        topEnd = 9.dp,
                        bottomStart = if (outgoing) 9.dp else 3.dp,
                        bottomEnd = if (outgoing) 3.dp else 9.dp,
                    ),
                )
                .background(if (outgoing) scheme.primary else scheme.surfaceContainerHighest),
        )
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

/** A compact timeout choice; four share one row, so the label is short and centred. */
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
        label = "timeout_tile_bg",
    )
    val content by animateColorAsState(
        targetValue = if (selected) scheme.onPrimaryContainer else scheme.onSurfaceVariant,
        label = "timeout_tile_content",
    )

    Surface(
        onClick = onClick,
        selected = selected,
        shape = RoundedCornerShape(16.dp),
        color = container,
        modifier = modifier.height(48.dp),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                color = content,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = 6.dp),
            )
        }
    }
}

@Composable
private fun timeoutShortTitle(minutes: Int): String =
    if (minutes == 0) {
        stringResource(R.string.onboarding_protection_timeout_now_short)
    } else {
        stringResource(R.string.onboarding_protection_timeout_minutes_short, minutes)
    }

@Composable
private fun ProtectionPreviewFrame(content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalDeviceType provides DeviceType.Phone) {
        ProvideHapticManager(enabled = false) { content() }
    }
}

@Preview(name = "Lock · biometric · Dark", showBackground = true, widthDp = 390, heightDp = 844, uiMode = Configuration.UI_MODE_NIGHT_YES, backgroundColor = PreviewBgDark)
@Composable
private fun ProtectionLockBiometricPreview() {
    BicoccaTheme(dark = true) {
        ProtectionPreviewFrame {
            AccountProtectionStepPage(
                draft = AccountProtectionDraft(),
                stage = ProtectionStage.AskLock,
                applySystemBarPadding = false,
                onEnableLock = {},
                onSkipLock = {},
                onSelectTimeout = {},
                onConfirmTimeout = {},
                onCompletePrivateScreen = {},
                biometric = true,
            )
        }
    }
}

@Preview(name = "Lock · password · Light", showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun ProtectionLockPasswordPreview() {
    BicoccaTheme(dark = false) {
        ProtectionPreviewFrame {
            AccountProtectionStepPage(
                draft = AccountProtectionDraft(),
                stage = ProtectionStage.AskLock,
                applySystemBarPadding = false,
                onEnableLock = {},
                onSkipLock = {},
                onSelectTimeout = {},
                onConfirmTimeout = {},
                onCompletePrivateScreen = {},
                biometric = false,
            )
        }
    }
}

@Preview(name = "Timeout · Dark", showBackground = true, widthDp = 390, heightDp = 844, uiMode = Configuration.UI_MODE_NIGHT_YES, backgroundColor = PreviewBgDark)
@Composable
private fun ProtectionTimeoutPreview() {
    BicoccaTheme(dark = true) {
        ProtectionPreviewFrame {
            AccountProtectionStepPage(
                draft = AccountProtectionDraft(timeoutMinutes = 5),
                stage = ProtectionStage.AskTimeout,
                applySystemBarPadding = false,
                onEnableLock = {},
                onSkipLock = {},
                onSelectTimeout = {},
                onConfirmTimeout = {},
                onCompletePrivateScreen = {},
                biometric = true,
            )
        }
    }
}

@Preview(name = "Private screen · Light", showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun ProtectionPrivateScreenPreview() {
    BicoccaTheme(dark = false) {
        ProtectionPreviewFrame {
            AccountProtectionStepPage(
                draft = AccountProtectionDraft(),
                stage = ProtectionStage.AskPrivateScreen,
                applySystemBarPadding = false,
                onEnableLock = {},
                onSkipLock = {},
                onSelectTimeout = {},
                onConfirmTimeout = {},
                onCompletePrivateScreen = {},
                biometric = true,
            )
        }
    }
}
