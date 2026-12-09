package it.attendance100.mybicocca.ui.screen.onboarding.component.phone3d

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.launch

/** The unfold starts partway through the entrance's turn, so the two read as one motion. */
private const val UNFOLD_DELAY_MS = 850L
private const val UNFOLD_MS = 1_450
private const val FOLLOW_MS = 600

/**
 * A sideways fold starts opening as it turns round, and glides and sizes into where it will end up on the way.
 * Entrance milliseconds. The glide waits for the screen to be nearly facing, as from behind it reads backwards;
 * after it, nothing but the swinging side moves.
 */
private const val FOLD_UNFOLD_START_MS = 550L
internal const val FOLD_GLIDE_START_MS = 700L
internal const val FOLD_GLIDE_MS = 600
internal const val FOLD_OPENED_MS = FOLD_UNFOLD_START_MS + UNFOLD_MS

/** Fold progress of the model's hinges, and the one its framing follows. */
internal class FoldProgress(
    val hinge: Animatable<Float, AnimationVector1D>,
    val framing: Animatable<Float, AnimationVector1D>,
)

/** What was last on screen, so a hero rebuilt by a display switch can play the change. */
private var lastShownFold: Float? = null
private var lastShownWide = false

/** Hinge angle in degrees to fold progress, snapping the ends so a resting device sits flat or shut. */
internal fun hingeProgress(degrees: Float): Float = when {
    degrees >= 160f -> 1f
    degrees <= 20f -> 0f
    else -> degrees / 180f
}

/** Where the device's hinge is, 0 shut to 1 flat; guessed from the display when there is no angle sensor. */
@Composable
private fun rememberHingeTarget(flip: Boolean, wide: Boolean): Float {
    val context = LocalContext.current
    var angle by remember { mutableStateOf<Float?>(null) }
    DisposableEffect(context) {
        val sensors = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
        val hinge = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            sensors?.getDefaultSensor(Sensor.TYPE_HINGE_ANGLE)
        } else {
            null
        }
        val listener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent) {
                angle = event.values[0]
            }

            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
        }
        if (hinge != null) sensors?.registerListener(listener, hinge, SensorManager.SENSOR_DELAY_UI)
        onDispose { sensors?.unregisterListener(listener) }
    }
    return angle?.let(::hingeProgress) ?: restingFold(flip, wide)
}

/** The posture expected without reading the hinge: a book is shut on a narrow screen. */
internal fun restingFold(flip: Boolean, wide: Boolean): Float = if (flip || wide) 1f else 0f

/**
 * Fold progress the model should show. With [entrance] it starts shut (or as it was before a display switch) and opens
 * to the device's real position once [ready]; without it the model simply matches the device.
 */
@Composable
internal fun rememberFoldProgress(
    geometry: FoldGeometry,
    ready: Boolean,
    entrance: Boolean,
): FoldProgress {
    val wide = LocalConfiguration.current.smallestScreenWidthDp >= 600
    val target = rememberHingeTarget(geometry.flip, wide)
    val progress = remember {
        val last = lastShownFold
        val start = when {
            !entrance -> target
            last == null -> 0f
            lastShownWide != wide -> if (wide) 0f else 1f
            else -> last
        }
        Animatable(start)
    }
    val framing = remember { Animatable(progress.value) }
    var introduced by remember { mutableStateOf(false) }
    LaunchedEffect(ready, entrance, target, wide) {
        if (!entrance) {
            framing.snapTo(target)
            progress.snapTo(target)
        } else if (ready) {
            val move = tween<Float>(if (introduced) FOLLOW_MS else UNFOLD_MS, easing = FastOutSlowInEasing)
            if (!introduced && !geometry.flip) {
                scaledDelay(FOLD_UNFOLD_START_MS)
                launch {
                    scaledDelay(FOLD_GLIDE_START_MS - FOLD_UNFOLD_START_MS)
                    framing.animateTo(target, tween(FOLD_GLIDE_MS, easing = FastOutSlowInEasing))
                }
            } else {
                if (!introduced) scaledDelay(UNFOLD_DELAY_MS)
                launch { framing.animateTo(target, move) }
            }
            introduced = true
            progress.animateTo(target, move) {
                lastShownFold = value
                lastShownWide = wide
            }
            lastShownFold = target
            lastShownWide = wide
        }
    }
    return remember { FoldProgress(progress, framing) }
}
