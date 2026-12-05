package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.graphics.ExperimentalAnimationGraphicsApi
import androidx.compose.animation.graphics.res.animatedVectorResource
import androidx.compose.animation.graphics.res.rememberAnimatedVectorPainter
import androidx.compose.animation.graphics.vector.AnimatedImageVector
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.HapticManager
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.onboarding.component.ActionBarHeight
import it.attendance100.mybicocca.ui.screen.onboarding.component.ActionConnectedRadius
import it.attendance100.mybicocca.ui.screen.onboarding.component.ActionPillRadius
import it.attendance100.mybicocca.ui.screen.profile.component.CreditCardAspectRatio
import it.attendance100.mybicocca.ui.screen.profile.component.StaticStudentCard
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppBadge
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppEmulationError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppEmulationState
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.ProvideThemedResources
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/**
 * The emulation screen, over everything including the CoffeecApp sheet: the student badge flies in
 * from below the screen, standing upright, and settles flat at the top while a sheet underneath
 * says what the tag is doing. The rest of the screen goes dark.
 *
 * It is its own window because the sheet clips its content. Swiping the badge down, tapping the
 * dark area, back, or Cancel all leave it; [onStop] runs at once, so the tag stops answering
 * while the badge is still leaving, and [onClosed] once it has gone. With NFC off the badge
 * stops halfway, tilted, and shakes.
 */
@Composable
internal fun CoffeecAppEmulationOverlay(
    emulation: CoffeecAppEmulationState,
    badge: CoffeecAppBadge,
    onStop: () -> Unit,
    onClosed: () -> Unit,
    onRetry: () -> Unit,
) {
    val dark = LocalDarkTheme.current
    Dialog(
        onDismissRequest = {},
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
            dismissOnBackPress = false,
            dismissOnClickOutside = false,
        ),
    ) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect {
            // The overlay draws its own darkening, so it can fade with the badge.
            window?.setDimAmount(0f)
            window?.setWindowAnimations(0)
        }
        // A new window's Compose root brings back the system's resources, -night included.
        ProvideThemedResources(dark = dark) {
            EmulationScene(
                emulation = emulation,
                badge = badge,
                onStop = onStop,
                onClosed = onClosed,
                onRetry = onRetry,
            )
        }
    }
}

/** How far the badge's entrance has got, which decides how an error is shown. */
private enum class Pose { Entering, Settled, Interrupted, Leaving }

@Stable
private class BadgeMotion(rise: Float, turn: Float, shown: Float, pose: Pose, size: Float = 1f) {
    /** Offset from the resting place at the top, in px. */
    val y = Animatable(rise)
    val rotation = Animatable(turn)
    /** Of the resting size: the badge grows into place. */
    val size = Animatable(size)
    val shake = Animatable(0f)
    val drag = Animatable(0f)
    val back = Animatable(0f)
    /** The dark layer and the sheet, from hidden (0) to shown (1). */
    val shown = Animatable(shown)
    var pose by mutableStateOf(pose)
}

@Composable
private fun EmulationScene(
    emulation: CoffeecAppEmulationState,
    badge: CoffeecAppBadge,
    onStop: () -> Unit,
    onClosed: () -> Unit,
    onRetry: () -> Unit,
    preview: BadgeMotion? = null,
) {
    val haptic = rememberHapticManager()
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val latestError by rememberUpdatedState(emulation.error)
    val latestOnStop by rememberUpdatedState(onStop)
    val latestOnClosed by rememberUpdatedState(onClosed)

    BoxWithConstraints(modifier = Modifier.fillMaxSize().testTag(EMULATION_OVERLAY_TAG)) {
        val screenHeight = with(density) { maxHeight.toPx() }
        val layoutWidth = maxWidth - 24.dp
        val shownWidth = layoutWidth * BADGE_SCALE
        val top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 12.dp
        val shownHeight = shownWidth / CreditCardAspectRatio
        // Upright, the badge is as tall as it is wide.
        val below = screenHeight - with(density) { top.toPx() } + with(density) { (shownWidth / 2 + 32.dp).toPx() }
        // Above the middle, so a badge stopped there, tilted, stays clear of the sheet.
        val middle = screenHeight * 0.36f - with(density) { (top + shownHeight / 2).toPx() }
        val sag = with(density) { 14.dp.toPx() }
        val landing = with(density) { 6.dp.toPx() }

        val motion = preview ?: remember { BadgeMotion(rise = below, turn = 90f, shown = 0f, pose = Pose.Entering, size = START_SCALE) }
        var flight by remember { mutableStateOf<Job?>(null) }

        fun leave() {
            if (motion.pose == Pose.Leaving) return
            motion.pose = Pose.Leaving
            haptic.stop()
            latestOnStop()
            flight?.cancel()
            scope.launch {
                coroutineScope {
                    launch { motion.shown.animateTo(0f, tween(280, easing = FastOutLinearInEasing)) }
                    launch { motion.rotation.animateTo(motion.rotation.value + 8f, tween(340, easing = FastOutLinearInEasing)) }
                    launch { motion.y.animateTo(below, tween(340, easing = FastOutLinearInEasing)) }
                }
                latestOnClosed()
            }
        }

        if (preview == null) {
            LaunchedEffect(Unit) {
                flight = launch {
                    // A faint swell while the badge climbs, ending as it lands.
                    haptic.rise(RISE_MILLIS + 220L)
                    launch { motion.shown.animateTo(1f, tween(240, easing = FastOutLinearInEasing)) }
                    // Halfway grown at the middle, where an interrupted badge stays, small enough to fit.
                    launch { motion.size.animateTo(INTERRUPTED_SCALE, tween(RISE_MILLIS, easing = RISE_EASING)) }
                    // Upright through most of the climb, turning flat as it nears the middle.
                    val turn = launch { motion.rotation.animateTo(62f, tween(RISE_MILLIS, easing = RISE_TURN_EASING)) }
                    motion.y.animateTo(middle, tween(RISE_MILLIS, easing = RISE_EASING))
                    turn.join()
                    if (latestError != null) interrupt(motion, haptic, sag) else settle(motion, haptic, landing)
                }
            }
            // An error once settled shakes the badge where it is; one cleared (NFC turned on)
            // sends an interrupted badge on to the top.
            LaunchedEffect(emulation.error) {
                when (motion.pose) {
                    Pose.Settled if emulation.error != null -> {
                        haptic.error()
                        shake(motion)
                    }
                    Pose.Interrupted if emulation.error == null -> {
                        haptic.rise(400)
                        flight = launch { settle(motion, haptic, landing) }
                    }
                    else -> {}
                }
            }
            PredictiveBackHandler(enabled = motion.pose != Pose.Leaving) { events ->
                try {
                    events.collect { motion.back.snapTo(it.progress) }
                    leave()
                } catch (cancelled: CancellationException) {
                    scope.launch { motion.back.animateTo(0f) }
                    throw cancelled
                }
            }
        }

        val press = remember { Animatable(1f) }
        val dragDismiss = with(density) { 96.dp.toPx() }
        val backTravel = with(density) { 140.dp.toPx() }

        // The dark area: a tap leaves, back to the CoffeecApp home.
        Box(
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer {
                    val dragFade = 1f - (motion.drag.value / (screenHeight * 0.6f)).coerceIn(0f, 1f)
                    alpha = motion.shown.value * dragFade * (1f - 0.4f * motion.back.value)
                }
                .background(Color.Black.copy(alpha = SCRIM_ALPHA))
                .pointerInput(Unit) { detectTapGestures { leave() } },
        )

        // The sheet tells of an error only once the badge has stopped for it.
        EmulationSheet(
            error = if (motion.pose == Pose.Entering) null else emulation.error,
            onCancel = { haptic.tap(); leave() },
            onRetry = { haptic.tap(); onRetry() },
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .graphicsLayer {
                    val hidden = 1f - motion.shown.value
                    translationY = size.height * hidden + motion.drag.value * 0.35f
                },
        )

        // In front of the sheet: the badge comes up from below the screen, past it.
        Box(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = top - (layoutWidth / CreditCardAspectRatio - shownHeight) / 2)
                .requiredWidth(layoutWidth)
                .graphicsLayer {
                    translationY = motion.y.value + motion.drag.value + motion.back.value * backTravel
                    translationX = motion.shake.value
                    rotationZ = motion.rotation.value
                    val back = 1f - 0.08f * motion.back.value
                    scaleX = BADGE_SCALE * back * motion.size.value * press.value
                    scaleY = BADGE_SCALE * back * motion.size.value * press.value
                }
                // A touch gives a feather and a slight give; the badge springs back on release.
                .pointerInput(Unit) {
                    detectTapGestures(
                        onPress = {
                            haptic.feather()
                            scope.launch { press.animateTo(PRESSED_SCALE, spring(stiffness = Spring.StiffnessHigh)) }
                            tryAwaitRelease()
                            scope.launch { press.animateTo(1f, spring(dampingRatio = 0.6f, stiffness = Spring.StiffnessMedium)) }
                        },
                    )
                }
                .draggable(
                    orientation = Orientation.Vertical,
                    enabled = motion.pose == Pose.Settled || motion.pose == Pose.Interrupted,
                    state = rememberDraggableState { delta ->
                        scope.launch { motion.drag.snapTo((motion.drag.value + delta).coerceAtLeast(0f)) }
                    },
                    onDragStopped = { velocity ->
                        if (motion.drag.value > dragDismiss || velocity > DISMISS_VELOCITY) {
                            leave()
                        } else {
                            motion.drag.animateTo(0f, spring(dampingRatio = 0.7f, stiffness = Spring.StiffnessMediumLow))
                        }
                    },
                ),
        ) {
            StaticStudentCard(
                account = badge.account,
                career = badge.career,
                theme = badge.theme,
            )
        }

    }
}

/**
 * From the middle up to the top, turning flat; the climb's speed carries into the spring. The
 * landing tap comes as the badge reaches its place, not when the spring has fully died down.
 */
private suspend fun settle(motion: BadgeMotion, haptic: HapticManager, landing: Float) = coroutineScope {
    launch { motion.rotation.animateTo(0f, spring(dampingRatio = 0.72f, stiffness = 420f)) }
    launch { motion.size.animateTo(1f, spring(dampingRatio = 0.8f, stiffness = 460f)) }
    var landed = false
    motion.y.animateTo(0f, spring(dampingRatio = 0.8f, stiffness = 460f)) {
        if (!landed && value < landing) {
            landed = true
            // The spring settle needs composed primitives (Android 12); older phones get a tap.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) haptic.spring() else haptic.land()

        }
    }
    motion.pose = Pose.Settled
}

/** Stopped short in the middle: a jolt to a tilt left hanging, a sag, a shake. */
private suspend fun interrupt(motion: BadgeMotion, haptic: HapticManager, sag: Float) = coroutineScope {
    motion.pose = Pose.Interrupted
    haptic.error()
    launch { motion.y.animateTo(motion.y.value + sag, spring(dampingRatio = 0.5f, stiffness = 700f)) }
    shake(motion, tilt = INTERRUPTED_TILT)
}

/** Shakes sideways and wobbles, ending at [tilt]; from a different angle it first jolts there. */
private suspend fun shake(motion: BadgeMotion, tilt: Float = motion.rotation.value) = coroutineScope {
    launch {
        motion.shake.animateTo(
            0f,
            keyframes {
                durationMillis = 460
                -26f at 50
                22f at 120
                -16f at 190
                11f at 260
                -6f at 330
                3f at 400
            },
        )
    }
    motion.rotation.animateTo(
        tilt,
        keyframes {
            durationMillis = 460
            tilt - 6f at 60
            tilt + 4f at 150
            tilt - 2.5f at 240
            tilt + 1f at 330
        },
    )
}

/** The sheet under the badge: the status animation, what is happening, and the way out. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun EmulationSheet(
    error: CoffeecAppEmulationError?,
    onCancel: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val context = LocalContext.current
    val action: EmulationAction? = when (error) {
        CoffeecAppEmulationError.NfcOff -> EmulationAction.EnableNfc
        CoffeecAppEmulationError.Failed, CoffeecAppEmulationError.TimedOut -> EmulationAction.Retry
        else -> null
    }
    var lastAction by remember { mutableStateOf(action) }
    if (action != null) lastAction = action
    val split by animateFloatAsState(
        targetValue = if (action != null) 1f else 0f,
        animationSpec = MaterialTheme.motionScheme.defaultSpatialSpec(),
        label = "emulation-actions",
    )
    val dark = LocalDarkTheme.current
    val brandContainer = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp),
        color = scheme.surfaceContainerLow,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp)
                .padding(top = 28.dp, bottom = 20.dp + WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Crossfade(targetState = error != null, label = "emulation-status") { failed ->
                NfcStatusAnimation(
                    failed = failed,
                    tint = if (failed) scheme.error else scheme.primary,
                    modifier = Modifier.size(112.dp),
                )
            }
            Spacer(Modifier.height(14.dp))
            AnimatedContent(
                targetState = error,
                transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(120)) },
                label = "emulation-text",
            ) { shown ->
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = stringResource(titleFor(shown)),
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.SemiBold,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = stringResource(bodyFor(shown)),
                        style = MaterialTheme.typography.bodyLarge,
                        color = scheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                    )
                }
            }
            Spacer(Modifier.height(24.dp))
            // Cancel alone, until an error shrinks it to its label and grows the fix beside it,
            // joined into a pair like the onboarding's.
            BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
                val density = LocalDensity.current
                val measurer = rememberTextMeasurer()
                val labelStyle = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold)
                val cancelLabel = stringResource(R.string.common_cancel)
                val narrow = with(density) { measurer.measure(cancelLabel, labelStyle).size.width.toDp() } + 40.dp
                val full = maxWidth
                val inner = lerp(ActionPillRadius, ActionConnectedRadius, split)
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    FilledTonalButton(
                        onClick = onCancel,
                        shape = RoundedCornerShape(
                            topStart = ActionPillRadius,
                            bottomStart = ActionPillRadius,
                            topEnd = inner,
                            bottomEnd = inner,
                        ),
                        colors = ButtonDefaults.filledTonalButtonColors(
                            containerColor = scheme.surfaceContainerHighest,
                            contentColor = scheme.onSurface,
                        ),
                        contentPadding = PaddingValues(horizontal = 14.dp),
                        modifier = Modifier
                            .width(lerp(full, narrow, split))
                            .height(ActionBarHeight)
                            .testTag(EMULATION_CANCEL_TAG),
                    ) { Text(cancelLabel, style = labelStyle, maxLines = 1, softWrap = false) }
                    if (split > 0.01f) {
                        val shownAction = lastAction ?: EmulationAction.Retry
                        Button(
                            onClick = {
                                when (shownAction) {
                                    EmulationAction.EnableNfc -> openNfcPanel(context)
                                    EmulationAction.Retry -> onRetry()
                                }
                            },
                            enabled = action != null,
                            shape = RoundedCornerShape(
                                topStart = inner,
                                bottomStart = inner,
                                topEnd = ActionPillRadius,
                                bottomEnd = ActionPillRadius,
                            ),
                            colors = ButtonDefaults.buttonColors(containerColor = brandContainer, contentColor = brandContent),
                            contentPadding = PaddingValues(horizontal = 12.dp),
                            modifier = Modifier
                                .weight(1f)
                                .height(ActionBarHeight)
                                .graphicsLayer { alpha = split.coerceIn(0f, 1f) },
                        ) {
                            Text(
                                stringResource(
                                    when (shownAction) {
                                        EmulationAction.EnableNfc -> R.string.coffeecapp_emulating_enable_nfc
                                        EmulationAction.Retry -> R.string.common_retry
                                    },
                                ),
                                style = labelStyle,
                                maxLines = 1,
                                softWrap = false,
                            )
                        }
                    }
                }
            }
        }
    }
}

private enum class EmulationAction { EnableNfc, Retry }

private fun titleFor(error: CoffeecAppEmulationError?): Int = when (error) {
    null -> R.string.coffeecapp_emulating_title
    CoffeecAppEmulationError.NfcOff -> R.string.coffeecapp_emulating_nfc_off_title
    CoffeecAppEmulationError.TimedOut -> R.string.coffeecapp_emulating_timeout_title
    else -> R.string.coffeecapp_emulating_failed_title
}

private fun bodyFor(error: CoffeecAppEmulationError?): Int = when (error) {
    null -> R.string.coffeecapp_emulating_body
    CoffeecAppEmulationError.NfcOff -> R.string.coffeecapp_emulating_nfc_off_body
    CoffeecAppEmulationError.Failed -> R.string.coffeecapp_emulating_failed_body
    CoffeecAppEmulationError.TimedOut -> R.string.coffeecapp_emulating_timeout_body
    CoffeecAppEmulationError.Unsupported -> R.string.coffeecapp_emulate_unsupported
    CoffeecAppEmulationError.PermissionMissing -> R.string.coffeecapp_emulate_permission
    CoffeecAppEmulationError.NoTag -> R.string.coffeecapp_emulate_no_tag
}

/** The system's NFC toggle as a panel over the app, or the NFC settings before Android 10. */
private fun openNfcPanel(context: android.content.Context) {
    val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        Intent(Settings.Panel.ACTION_NFC)
    } else {
        Intent(Settings.ACTION_NFC_SETTINGS)
    }
    runCatching { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

/**
 * The ring-and-phone status drawn by `coffeecapp_nfc_*`: the waiting cycle loops, the error plays
 * once and holds its X. Every state starts on the same frame, so switching is seamless.
 */
@OptIn(ExperimentalAnimationGraphicsApi::class)
@Composable
private fun NfcStatusAnimation(failed: Boolean, tint: Color, modifier: Modifier = Modifier) {
    val image = AnimatedImageVector.animatedVectorResource(
        if (failed) R.drawable.coffeecapp_nfc_error else R.drawable.coffeecapp_nfc_waiting,
    )
    val still = LocalInspectionMode.current
    var cycle by remember(failed) { mutableIntStateOf(0) }
    key(failed, cycle) {
        var atEnd by remember { mutableStateOf(still && failed) }
        LaunchedEffect(Unit) {
            if (still) return@LaunchedEffect
            atEnd = true
            if (!failed) {
                kotlinx.coroutines.delay(image.totalDuration.toLong())
                cycle++
            }
        }
        Image(
            painter = rememberAnimatedVectorPainter(image, atEnd),
            contentDescription = null,
            modifier = modifier,
            colorFilter = ColorFilter.tint(tint, BlendMode.SrcIn),
        )
    }
}

private const val BADGE_SCALE = 1f
private const val SCRIM_ALPHA = 0.82f
private const val RISE_MILLIS = 200
private const val INTERRUPTED_TILT = 38f
private const val START_SCALE = 0.5f
private const val PRESSED_SCALE = 0.97f
private const val INTERRUPTED_SCALE = 0.78f
private const val DISMISS_VELOCITY = 1_400f
/** Ends still moving, so the spring to the top picks up the climb without a pause. */
private val RISE_EASING = CubicBezierEasing(0.25f, 0f, 0.7f, 0.85f)
private val RISE_TURN_EASING = CubicBezierEasing(0.6f, 0f, 0.9f, 0.7f)

internal const val EMULATION_OVERLAY_TAG = "coffeecapp_emulation_overlay"
internal const val EMULATION_CANCEL_TAG = "coffeecapp_emulation_cancel"

@Preview(name = "Emulation, waiting", widthDp = 400, heightDp = 860)
@Composable
private fun EmulationWaitingPreview() {
    CoffeecAppPreviewHost(dark = true) {
        EmulationScene(
            emulation = CoffeecAppEmulationState(active = true),
            badge = CoffeecAppBadge(),
            onStop = {},
            onClosed = {},
            onRetry = {},
            preview = remember { BadgeMotion(rise = 0f, turn = 0f, shown = 1f, pose = Pose.Settled) },
        )
    }
}

@Preview(name = "Emulation, NFC off, interrupted", widthDp = 400, heightDp = 860)
@Composable
private fun EmulationNfcOffPreview() {
    val density = LocalDensity.current
    CoffeecAppPreviewHost {
        EmulationScene(
            emulation = CoffeecAppEmulationState(error = CoffeecAppEmulationError.NfcOff),
            badge = CoffeecAppBadge(),
            onStop = {},
            onClosed = {},
            onRetry = {},
            preview = remember {
                BadgeMotion(
                    rise = with(density) { 250.dp.toPx() },
                    turn = INTERRUPTED_TILT,
                    shown = 1f,
                    pose = Pose.Interrupted,
                    size = INTERRUPTED_SCALE,
                )
            },
        )
    }
}

@Preview(name = "Emulation, entering", widthDp = 400, heightDp = 860)
@Composable
private fun EmulationEnteringPreview() {
    val density = LocalDensity.current
    CoffeecAppPreviewHost(dark = true) {
        EmulationScene(
            emulation = CoffeecAppEmulationState(starting = true),
            badge = CoffeecAppBadge(),
            onStop = {},
            onClosed = {},
            onRetry = {},
            preview = remember {
                BadgeMotion(rise = with(density) { 520.dp.toPx() }, turn = 80f, shown = 0.7f, pose = Pose.Entering, size = 0.6f)
            },
        )
    }
}
