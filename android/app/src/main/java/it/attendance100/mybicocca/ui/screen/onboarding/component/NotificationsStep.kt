package it.attendance100.mybicocca.ui.screen.onboarding.component

import android.Manifest
import android.content.res.Configuration
import android.os.Build
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.SystemUpdate
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayCircle
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.SkipPrevious
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.ui.component.permission.rememberPermissionRequest
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

// One drop-in per notification, then a hold before the stack clears and plays again.
private const val CARD_STAGGER_MS = 520L
private const val STACK_HOLD_MS = 2_800L
private const val STACK_CLEAR_MS = 320

private val LockScreenVirtualWidth = 300.dp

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
        hero = { NotificationsLockScreenPreview(deviceType = deviceType) },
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

/** A lock screen whose three notifications drop in one after another, then clear and repeat. */
@Composable
private fun NotificationsLockScreenPreview(
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val cards = remember { List(3) { Animatable(0f) } }
    val stackAlpha = remember { Animatable(1f) }

    LaunchedEffect(Unit) {
        while (true) {
            cards.forEach { it.snapTo(0f) }
            stackAlpha.snapTo(1f)
            delay(500)
            cards.forEach { card ->
                launch { card.animateTo(1f, spring(dampingRatio = 0.78f, stiffness = Spring.StiffnessMediumLow)) }
                delay(CARD_STAGGER_MS)
            }
            delay(STACK_HOLD_MS)
            stackAlpha.animateTo(0f, tween(STACK_CLEAR_MS, easing = FastOutSlowInEasing))
        }
    }

    val now = remember { LocalDateTime.now(AppClock.clock) }
    val time = remember(now) { now.format(DateTimeFormatter.ofPattern("HH:mm")) }
    val date = remember(now) { now.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL)).substringBeforeLast(' ') }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        LockScreenViewport {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0f to scheme.primaryContainer.copy(alpha = 0.55f),
                            0.6f to scheme.surface,
                        ),
                    ),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Spacer(Modifier.height(44.dp))
                    Text(
                        text = time,
                        fontSize = 64.sp,
                        fontWeight = FontWeight.Light,
                        color = scheme.onSurface,
                    )
                    Text(
                        text = date.replaceFirstChar { it.titlecase() },
                        style = MaterialTheme.typography.titleSmall,
                        color = scheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(24.dp))
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .graphicsLayer { alpha = stackAlpha.value },
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        DropIn(cards[0].value) {
                            LockScreenNotification(
                                icon = Icons.Outlined.Restaurant,
                                source = stringResource(R.string.onboarding_notifications_mensa_source),
                                title = stringResource(R.string.onboarding_notifications_mensa_title),
                                body = stringResource(R.string.onboarding_notifications_mensa_body),
                            )
                        }
                        DropIn(cards[1].value) {
                            LockScreenNotification(
                                icon = Icons.Outlined.SystemUpdate,
                                source = stringResource(R.string.onboarding_notifications_update_source),
                                title = stringResource(R.string.onboarding_notifications_update_title),
                                body = stringResource(R.string.onboarding_notifications_update_body),
                            )
                        }
                        DropIn(cards[2].value) {
                            LockScreenNotification(
                                icon = Icons.Rounded.PlayCircle,
                                source = stringResource(R.string.onboarding_notifications_video_source),
                                title = stringResource(R.string.onboarding_notifications_video_title),
                                body = stringResource(R.string.onboarding_notifications_video_body),
                            ) {
                                PlaybackControls()
                            }
                        }
                    }
                    Spacer(Modifier.weight(1f))
                    Icon(
                        imageVector = Icons.Rounded.Lock,
                        contentDescription = null,
                        tint = scheme.onSurfaceVariant,
                        modifier = Modifier.size(22.dp),
                    )
                    Spacer(Modifier.height(28.dp))
                }
            }
        }
    }
}

/**
 * Lays the lock screen out at a narrower width than a real phone and scales it to the frame, so
 * the notifications read at hero size instead of as a faithful but tiny miniature.
 */
@Composable
private fun LockScreenViewport(content: @Composable () -> Unit) {
    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .clipToBounds(),
        contentAlignment = Alignment.Center,
    ) {
        if (maxWidth <= 0.dp || maxHeight <= 0.dp) return@BoxWithConstraints
        val scale = maxWidth / LockScreenVirtualWidth
        Box(
            modifier = Modifier
                .requiredSize(LockScreenVirtualWidth, maxHeight / scale)
                .graphicsLayer { scaleX = scale; scaleY = scale },
        ) { content() }
    }
}

@Composable
private fun DropIn(progress: Float, content: @Composable () -> Unit) {
    Box(
        modifier = Modifier.graphicsLayer {
            alpha = progress.coerceIn(0f, 1f)
            translationY = (1f - progress) * -28.dp.toPx()
            val scale = 0.94f + 0.06f * progress
            scaleX = scale
            scaleY = scale
        },
    ) { content() }
}

@Composable
private fun LockScreenNotification(
    icon: ImageVector,
    source: String,
    title: String,
    body: String,
    extra: (@Composable () -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(scheme.surfaceContainerHigh.copy(alpha = 0.94f))
            .padding(horizontal = 14.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            modifier = Modifier
                .size(36.dp)
                .clip(CircleShape)
                .background(scheme.primary),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = null, tint = scheme.onPrimary, modifier = Modifier.size(20.dp))
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = stringResource(R.string.onboarding_notifications_header, source),
                style = MaterialTheme.typography.labelSmall,
                color = scheme.onSurfaceVariant,
                maxLines = 1,
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = title,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = scheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = body,
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (extra != null) {
                Spacer(Modifier.height(8.dp))
                extra()
            }
        }
    }
}

@Composable
private fun PlaybackControls() {
    val scheme = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        LinearProgressIndicator(
            progress = { 0.42f },
            modifier = Modifier
                .fillMaxWidth()
                .height(3.dp),
            color = scheme.primary,
            trackColor = scheme.outlineVariant,
            drawStopIndicator = {},
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceEvenly,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.SkipPrevious, null, tint = scheme.onSurface, modifier = Modifier.size(22.dp))
            Box(
                modifier = Modifier
                    .size(34.dp)
                    .clip(CircleShape)
                    .background(scheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Rounded.Pause, null, tint = scheme.onPrimaryContainer, modifier = Modifier.size(20.dp))
            }
            Icon(Icons.Rounded.SkipNext, null, tint = scheme.onSurface, modifier = Modifier.size(22.dp))
        }
    }
}

@Preview(name = "Notifications · Dark", showBackground = true, widthDp = 390, heightDp = 844, uiMode = Configuration.UI_MODE_NIGHT_YES, backgroundColor = PreviewBgDark)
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
