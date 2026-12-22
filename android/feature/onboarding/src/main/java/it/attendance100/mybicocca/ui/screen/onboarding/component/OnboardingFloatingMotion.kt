package it.attendance100.mybicocca.ui.screen.onboarding.component

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.LocalIsTestEnvironment
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * Shared [OnboardingFloatMotion] provided at the root of [OnboardingContent] so all steps and the
 * backdrop reuse a single [SensorManager] listener and infinite transition instead of registering
 * new sensors (Binder IPC) on every page switch.
 */
internal val LocalOnboardingFloatMotion = staticCompositionLocalOf<OnboardingFloatMotion?> { null }

/**
 * Combines a continuous ambient floating phase with smoothed device-tilt readings from
 * [Sensor.TYPE_ROTATION_VECTOR] so onboarding vignette elements gently drift on their own and
 * shift in 3D parallax as the user tilts the device.
 *
 * Properties are backed by [State] objects so reading them inside `graphicsLayer { ... }` or
 * Choreographer callbacks skips recomposition and layout completely.
 */
@Stable
internal class OnboardingFloatMotion(
    private val phaseRadState: State<Float>,
    private val backdropSpinDegState: State<Float>,
    private val tiltXState: State<Float>,
    private val tiltYState: State<Float>,
) {
    /** Continuous angle in radians `[0, 2π)` driving gentle ambient floating. */
    val phaseRad: Float get() = phaseRadState.value

    /** Continuous slow backdrop spin in degrees `[0, 360)`. */
    val backdropSpinDeg: Float get() = backdropSpinDegState.value

    /** Normalized horizontal device roll in `[-1f, 1f]`. */
    val tiltX: Float get() = tiltXState.value

    /** Normalized vertical device pitch in `[-1f, 1f]`. */
    val tiltY: Float get() = tiltYState.value

    companion object {
        private val ZeroState: State<Float> = mutableFloatStateOf(0f)
        val Still = OnboardingFloatMotion(ZeroState, ZeroState, ZeroState, ZeroState)
    }
}

@Composable
internal fun rememberOnboardingFloatMotion(): OnboardingFloatMotion {
    LocalOnboardingFloatMotion.current?.let { return it }
    return rememberStandaloneOnboardingFloatMotion()
}

@Composable
internal fun rememberStandaloneOnboardingFloatMotion(): OnboardingFloatMotion {
    val inspection = LocalInspectionMode.current
    val isTest = LocalIsTestEnvironment.current
    if (inspection || isTest) return OnboardingFloatMotion.Still

    val transition = rememberInfiniteTransition(label = "onboarding_float")
    val phaseRadState = transition.animateFloat(
        initialValue = 0f,
        targetValue = (2.0 * PI).toFloat(),
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 5_400, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "onboarding_float_phase",
    )
    val backdropSpinDegState = transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 36_000, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "onboarding_backdrop_spin",
    )

    val context = LocalContext.current
    val sensorManager = remember(context) {
        context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    }
    var rawTiltX by remember { mutableFloatStateOf(0f) }
    var rawTiltY by remember { mutableFloatStateOf(0f) }
    var basePitch by remember { mutableFloatStateOf(Float.NaN) }
    var baseRoll by remember { mutableFloatStateOf(Float.NaN) }

    DisposableEffect(sensorManager) {
        val sensor = sensorManager?.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
        if (sensorManager == null || sensor == null) {
            onDispose {}
        } else {
            val rotationMatrix = FloatArray(9)
            val orientation = FloatArray(3)
            val listener = object : SensorEventListener {
                override fun onSensorChanged(event: SensorEvent) {
                    SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values)
                    SensorManager.getOrientation(rotationMatrix, orientation)
                    val pitch = orientation[1]
                    val roll = orientation[2]
                    if (!pitch.isFinite() || !roll.isFinite()) return

                    // Anchor to the user's comfortable holding angle so the hero starts centered.
                    if (basePitch.isNaN() || baseRoll.isNaN()) {
                        basePitch = pitch
                        baseRoll = roll
                    }
                    rawTiltX = ((roll - baseRoll) / 0.55f).coerceIn(-1f, 1f)
                    rawTiltY = (-(pitch - basePitch) / 0.55f).coerceIn(-1f, 1f)
                }

                override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
            }
            sensorManager.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_UI)
            onDispose { sensorManager.unregisterListener(listener) }
        }
    }

    val smoothTiltXState = animateFloatAsState(
        targetValue = rawTiltX,
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioNoBouncy,
            stiffness = Spring.StiffnessVeryLow,
        ),
        label = "onboarding_tilt_x",
    )
    val smoothTiltYState = animateFloatAsState(
        targetValue = rawTiltY,
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioNoBouncy,
            stiffness = Spring.StiffnessVeryLow,
        ),
        label = "onboarding_tilt_y",
    )

    return remember(phaseRadState, backdropSpinDegState, smoothTiltXState, smoothTiltYState) {
        OnboardingFloatMotion(
            phaseRadState = phaseRadState,
            backdropSpinDegState = backdropSpinDegState,
            tiltXState = smoothTiltXState,
            tiltYState = smoothTiltYState,
        )
    }
}

/**
 * Applies depth-layered floating motion + 3D perspective tilt to an onboarding vignette element.
 *
 * @param motion Shared [OnboardingFloatMotion] for the current scene.
 * @param depth Parallax layer depth (`< 0` for background shapes that drift opposite, `0.5..1.5`
 *   for mid-to-foreground cards and badges).
 * @param baseRotationZ Resting Z rotation in degrees.
 * @param spinDirection Multiplier applied to [OnboardingFloatMotion.backdropSpinDeg] (`-1f` for
 *   slow counter-clockwise rotation, `+1f` for clockwise, `0f` for none).
 * @param phaseOffset Radian offset so sibling elements float slightly out of phase.
 * @param driftDp Peak ambient floating amplitude in dp.
 * @param parallaxDp Peak tilt-driven translation in dp at `depth = 1f`.
 * @param perspectiveTiltDegrees Peak 3D `rotationX` / `rotationY` tilt in degrees.
 */
internal fun Modifier.onboardingFloatLayer(
    motion: OnboardingFloatMotion,
    depth: Float = 1f,
    baseRotationZ: Float = 0f,
    spinDirection: Float = 0f,
    phaseOffset: Float = 0f,
    driftDp: Float = 4.5f,
    parallaxDp: Float = 10f,
    perspectiveTiltDegrees: Float = 7f,
): Modifier = graphicsLayer {
    val angle = motion.phaseRad + phaseOffset
    val floatY = sin(angle) * driftDp.dp.toPx() * kotlin.math.abs(depth).coerceIn(0.35f, 1.4f)
    // Use integer harmonic of phaseRad (0..2π) so the floating loop wraps with zero seam.
    val floatX = cos(angle + phaseOffset) * (driftDp * 0.45f).dp.toPx() * depth
    val tiltShiftX = motion.tiltX * parallaxDp.dp.toPx() * depth
    val tiltShiftY = motion.tiltY * parallaxDp.dp.toPx() * depth

    cameraDistance = 12f * density
    translationX = floatX + tiltShiftX
    translationY = floatY + tiltShiftY
    rotationZ = baseRotationZ + motion.backdropSpinDeg * spinDirection + sin(angle) * 1.4f * depth
    if (perspectiveTiltDegrees > 0f) {
        rotationY = (motion.tiltX * perspectiveTiltDegrees + cos(angle) * 2.2f) * depth.coerceIn(-1f, 1.2f)
        rotationX = (-motion.tiltY * perspectiveTiltDegrees + sin(angle) * 1.8f) * depth.coerceIn(-1f, 1.2f)
    }
}
