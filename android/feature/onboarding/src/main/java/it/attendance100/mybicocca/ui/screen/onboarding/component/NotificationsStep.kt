package it.attendance100.mybicocca.ui.screen.onboarding.component

import android.Manifest
import android.annotation.SuppressLint
import android.content.res.Configuration
import android.os.Build
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Assignment
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.SystemUpdate
import androidx.compose.material.icons.outlined.WorkspacePremium
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import it.attendance100.mybicocca.core.version.AppBuildInfo
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.component.permission.rememberPermissionRequest
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.random.Random
import kotlin.time.Duration.Companion.milliseconds

private const val CARD_STAGGER_MS = 160L
private const val DOWNLOAD_START_DELAY_MS = 900L
private const val DOWNLOAD_STEP_MIN_MS = 500L
private const val DOWNLOAD_STEP_MAX_MS = 1500L
private const val DOWNLOAD_JUMP_MIN = 0.10f
private const val DOWNLOAD_JUMP_MAX = 0.25f
private const val DOWNLOAD_FILL_MS = 400
private const val DOWNLOAD_HOLD_MS = 700L

/**
 * Asks for the notification permission in place, without a dialog of the app's own. The hero is a
 * lock screen receiving the kinds of notification MyBicocca actually sends, so the user knows what
 * they are agreeing to. Either answer moves on through [onDone].
 */
@Composable
internal fun NotificationsStepPage(
    applySystemBarPadding: Boolean,
    onDone: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val deviceType = LocalDeviceType.current
    val notifications = rememberPermissionRequest(listOf(Manifest.permission.POST_NOTIFICATIONS)) {
        // Granted or not, the answer is read live when posting; the step only needs to move on.
        onDone()
    }

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        hero = { NotificationsFloatingPreview(deviceType = deviceType) },
        copy = {
            NotificationsStepTitle(stringResource(R.string.onboarding_notifications_title))
            Spacer(Modifier.height(10.dp))
            Text(
                text = stringResource(R.string.onboarding_notifications_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 360.dp),
            )
        },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(
                    if (notifications.blocked) R.string.permission_open_settings else R.string.onboarding_notifications_enable,
                ),
                primaryLeadingIcon = Icons.Outlined.NotificationsActive,
                primaryTestTag = OnboardingTestTags.NOTIFICATIONS_ENABLE,
                onPrimaryClick = {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        notifications.launch()
                    } else {
                        onDone()
                    }
                },
                secondaryText = stringResource(R.string.onboarding_notifications_skip),
                secondaryLeadingIcon = Icons.Outlined.Schedule,
                onSecondaryClick = onDone,
                secondaryTestTag = OnboardingTestTags.NOTIFICATIONS_SKIP,
            )
        },
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun NotificationsStepTitle(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.headlineSmallEmphasized,
        fontWeight = FontWeight.Bold,
        color = MaterialTheme.colorScheme.onSurface,
        textAlign = TextAlign.Center,
    )
}

/**
 * [progress] is null once the download is done, which is when the card turns into the
 * "update ready" notification.
 */
private data class FloatingNotificationSpec(
    val icon: ImageVector,
    val source: String,
    val title: String,
    val body: String,
    val badgeContainer: Color,
    val badgeContent: Color,
    val offsetXDp: Float,
    val baseRotationZ: Float,
    val depth: Float,
    val phaseOffset: Float,
    val progress: Float? = null,
)

/**
 * Floating depth-layered stack of real MyBicocca notification cards over an expressive backdrop
 * shape. The last card is the update download, which fills up and then turns into "update ready".
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun NotificationsFloatingPreview(
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val inspection = LocalInspectionMode.current
    val motion = rememberOnboardingFloatMotion()

    val download = remember { Animatable(0f) }
    var downloadDone by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        delay(DOWNLOAD_START_DELAY_MS.milliseconds)
        while (download.value < 1f) {
            delay(Random.nextLong(DOWNLOAD_STEP_MIN_MS, DOWNLOAD_STEP_MAX_MS).milliseconds)
            val step =
                Random.nextFloat() * (DOWNLOAD_JUMP_MAX - DOWNLOAD_JUMP_MIN) + DOWNLOAD_JUMP_MIN
            download.animateTo(
                targetValue = min(1f, download.value + step),
                animationSpec = tween(DOWNLOAD_FILL_MS, easing = FastOutSlowInEasing),
            )
        }
        delay(DOWNLOAD_HOLD_MS.milliseconds)
        downloadDone = true
    }

    val downloadPercent = (download.value * 100f).roundToInt()
    val specs = listOf(
        FloatingNotificationSpec(
            icon = Icons.Outlined.Event,
            source = stringResource(R.string.onboarding_notifications_exam_source),
            title = stringResource(R.string.onboarding_notifications_exam_title),
            body = stringResource(R.string.onboarding_notifications_exam_body),
            badgeContainer = scheme.primaryContainer,
            badgeContent = scheme.onPrimaryContainer,
            offsetXDp = -8f,
            baseRotationZ = -1.8f,
            depth = 0.72f,
            phaseOffset = 0.3f,
        ),
        FloatingNotificationSpec(
            icon = Icons.Outlined.WorkspacePremium,
            source = stringResource(R.string.onboarding_notifications_grade_source),
            title = stringResource(R.string.onboarding_notifications_grade_title),
            body = stringResource(R.string.onboarding_notifications_grade_body),
            badgeContainer = scheme.tertiaryContainer,
            badgeContent = scheme.onTertiaryContainer,
            offsetXDp = 10f,
            baseRotationZ = 1.6f,
            depth = 0.92f,
            phaseOffset = 1.4f,
        ),
        FloatingNotificationSpec(
            icon = Icons.AutoMirrored.Outlined.Assignment,
            source = stringResource(R.string.onboarding_notifications_assignment_source),
            title = stringResource(R.string.onboarding_notifications_assignment_title),
            body = stringResource(R.string.onboarding_notifications_assignment_body),
            badgeContainer = scheme.secondaryContainer,
            badgeContent = scheme.onSecondaryContainer,
            offsetXDp = -6f,
            baseRotationZ = -1.1f,
            depth = 1.05f,
            phaseOffset = 2.6f,
        ),
        FloatingNotificationSpec(
            icon = Icons.Outlined.Restaurant,
            source = stringResource(R.string.onboarding_notifications_mensa_source),
            title = stringResource(R.string.onboarding_notifications_mensa_title),
            body = stringResource(R.string.onboarding_notifications_mensa_body),
            badgeContainer = scheme.primaryContainer,
            badgeContent = scheme.onPrimaryContainer,
            offsetXDp = 8f,
            baseRotationZ = 1.4f,
            depth = 0.88f,
            phaseOffset = 3.8f,
        ),
        FloatingNotificationSpec(
            icon = Icons.Outlined.SystemUpdate,
            source = stringResource(R.string.notification_group_updates),
            title = if (downloadDone) {
                stringResource(R.string.notification_update_ready_title)
            } else {
                stringResource(R.string.notification_update_downloading_title)
            },
            body = if (downloadDone) {
                stringResource(
                    R.string.notification_update_ready_text,
                    "v${AppBuildInfo.versionName}"
                )
            } else {
                stringResource(R.string.notification_update_downloading_text, downloadPercent)
            },
            badgeContainer = scheme.secondaryContainer,
            badgeContent = scheme.onSecondaryContainer,
            offsetXDp = -4f,
            baseRotationZ = -0.9f,
            depth = 0.78f,
            phaseOffset = 5.0f,
            progress = if (downloadDone) null else download.value,
        ),
    )

    val haptic = rememberHapticManager()
    val reveals =
        remember(inspection) { List(specs.size) { Animatable(if (inspection) 1f else 0f) } }
    LaunchedEffect(inspection) {
        if (inspection) return@LaunchedEffect
        delay(120L.milliseconds)
        reveals.forEach { anim ->
            launch {
                anim.animateTo(
                    targetValue = 1f,
                    animationSpec = spring(
                        dampingRatio = 0.78f,
                        stiffness = Spring.StiffnessMediumLow
                    ),
                )
                haptic.feather()
            }
            delay(CARD_STAGGER_MS.milliseconds)
        }
    }

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 4.dp, vertical = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        val wide = deviceType != DeviceType.Phone || maxWidth >= 420.dp
        val contentMaxW = if (wide) 388.dp else 338.dp

        // Soft expressive backdrop shape drifting opposite foreground for stereo depth.
        Box(
            modifier = Modifier
                .size(if (wide) 270.dp else 230.dp)
                .onboardingFloatLayer(
                    motion = motion,
                    depth = -0.45f,
                    spinDirection = -1f,
                    driftDp = 3f,
                    perspectiveTiltDegrees = 3f,
                )
                .clip(MaterialShapes.SoftBurst.toShape())
                .background(scheme.primaryContainer.copy(alpha = 0.24f)),
        )

        Column(
            modifier = Modifier
                .widthIn(max = contentMaxW)
                .fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            specs.forEachIndexed { index, spec ->
                val reveal = reveals[index]
                FloatingNotificationCard(
                    spec = spec,
                    modifier = Modifier
                        .fillMaxWidth(0.94f)
                        .offset(x = spec.offsetXDp.dp)
                        .zIndex(1f + index * 0.1f)
                        .onboardingFloatLayer(
                            motion = motion,
                            depth = spec.depth,
                            baseRotationZ = spec.baseRotationZ,
                            phaseOffset = spec.phaseOffset,
                            driftDp = 3.2f,
                            parallaxDp = 8f,
                            perspectiveTiltDegrees = 5f,
                        )
                        .graphicsLayer {
                            val p = reveal.value
                            alpha = p.coerceIn(0f, 1f)
                            translationY = (1f - p) * -22.dp.toPx()
                            val scale = 0.93f + 0.07f * p
                            scaleX = scale
                            scaleY = scale
                        },
                )
            }
        }
    }
}

@SuppressLint("UnusedContentLambdaTargetStateParameter")
@Composable
private fun FloatingNotificationCard(
    spec: FloatingNotificationSpec,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(20.dp),
        color = scheme.surfaceContainerHigh.copy(alpha = 0.96f),
        tonalElevation = 2.dp,
        shadowElevation = 4.dp,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(34.dp)
                    .clip(CircleShape)
                    .background(spec.badgeContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = spec.icon,
                    contentDescription = null,
                    tint = spec.badgeContent,
                    modifier = Modifier.size(18.dp),
                )
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = stringResource(R.string.onboarding_notifications_header, spec.source),
                    style = MaterialTheme.typography.labelSmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                // Keyed on done only, so the per-step percent updates don't fade the text.
                AnimatedContent(
                    targetState = spec.progress == null,
                    transitionSpec = { fadeIn(tween(350)) togetherWith fadeOut(tween(200)) },
                    label = "notificationText",
                ) {
                    Column {
                        Text(
                            text = spec.title,
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = spec.body,
                            style = MaterialTheme.typography.bodySmall,
                            color = scheme.onSurfaceVariant,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                AnimatedVisibility(visible = spec.progress != null) {
                    LinearProgressIndicator(
                        progress = { spec.progress ?: 0f },
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 6.dp),
                        color = scheme.primary,
                        trackColor = scheme.surfaceContainerHighest,
                        drawStopIndicator = {
                            null
                        }
                    )
                }
            }
        }
    }
}

@Preview(
    name = "Notifications · Dark",
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark
)
@Composable
private fun NotificationsStepDarkPreview() {
    BicoccaTheme(dark = true) {
        CompositionLocalProvider(LocalDeviceType provides DeviceType.Phone) {
            ProvideHapticManager(enabled = false) {
                NotificationsStepPage(applySystemBarPadding = false, onDone = {})
            }
        }
    }
}

@Preview(name = "Notifications · Light", showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun NotificationsStepLightPreview() {
    BicoccaTheme(dark = false) {
        CompositionLocalProvider(LocalDeviceType provides DeviceType.Phone) {
            ProvideHapticManager(enabled = false) {
                NotificationsStepPage(applySystemBarPadding = false, onDone = {})
            }
        }
    }
}
