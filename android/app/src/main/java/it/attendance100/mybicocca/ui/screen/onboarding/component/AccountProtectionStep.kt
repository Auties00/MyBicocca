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
import androidx.compose.material.icons.outlined.Fingerprint
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material.icons.rounded.Check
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
import it.attendance100.mybicocca.R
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
import it.attendance100.mybicocca.ui.screen.settings.component.LandingPageOn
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

// Share of the action row the left button takes on each stage; 0 hides it.
private const val LockSkipFraction = 0.34f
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
        hero = {
            if (biometric) {
                LockProtectionDevicePreview(deviceType = deviceType)
            } else {
                PasswordLockDevicePreview(deviceType = deviceType)
            }
        },
        copy = {
            AnimatedContent(
                targetState = stage,
                transitionSpec = { protectionCopySlide(forward = targetState.ordinal > initialState.ordinal) },
                contentKey = { it },
                label = "protection_copy",
                modifier = Modifier.fillMaxWidth(),
            ) { shown ->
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
    Spacer(Modifier.height(10.dp))
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        listOf(listOf(0, 1), listOf(5, 15)).forEach { row ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                row.forEach { minutes ->
                    TimeoutGridTile(
                        title = timeoutTitle(minutes),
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
        ProtectionStage.AskLock -> ActionLabel(stringResource(R.string.onboarding_protection_lock_skip), null)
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
                    contentPadding = PaddingValues(horizontal = 12.dp),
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
                contentPadding = PaddingValues(horizontal = 12.dp),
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
                    modifier = Modifier.size(if (compact) 17.dp else 20.dp),
                )
                Spacer(Modifier.width(if (compact) 6.dp else 8.dp))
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
private fun LockProtectionDevicePreview(
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
) {
    LauncherOpenLoopPreview(deviceType = deviceType, modifier = modifier)
}

/** Hero for phones without biometrics; for now it plays the same launch loop. */
@Composable
private fun PasswordLockDevicePreview(
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
) {
    LauncherOpenLoopPreview(deviceType = deviceType, modifier = modifier)
}

@Composable
private fun LauncherOpenLoopPreview(
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
) {
    val spec = rememberOnboardingDeviceSpec(deviceType)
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
                .padding(horizontal = 14.dp, vertical = 10.dp),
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

@Composable
private fun timeoutTitle(minutes: Int): String = when (minutes) {
    0 -> stringResource(R.string.onboarding_protection_timeout_now)
    1 -> stringResource(R.string.onboarding_protection_timeout_1m)
    5 -> stringResource(R.string.onboarding_protection_timeout_5m)
    else -> stringResource(R.string.onboarding_protection_timeout_15m)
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
