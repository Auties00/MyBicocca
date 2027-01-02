package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component

import androidx.compose.animation.core.AnimationState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateTo
import androidx.compose.animation.core.spring
import androidx.compose.foundation.gestures.ScrollScope
import androidx.compose.foundation.gestures.TargetedFlingBehavior
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.pager.PagerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.sign
import kotlin.math.sqrt

/**
 * The page a swipe on the dish carousel lands on: one dish from [start] for a normal swipe, several
 * only when it is fast, or when the finger itself went past more than one.
 *
 * @param start the page the finger went down on.
 * @param position where the carousel is when the finger lifts, in pages.
 * @param velocity dp per second, positive towards the next dish.
 */
fun carouselTargetPage(start: Int, position: Float, velocity: Float): Int {
    val dragged = position - start
    val direction = sign(velocity).toInt()
    val inMotion = abs(velocity) >= MIN_FLING_VELOCITY
    // Where the finger left it, rounded the way it was still going.
    val reached = when {
        !inMotion -> position.roundToInt()
        direction > 0 -> ceil(position).toInt()
        else -> floor(position).toInt()
    }
    return when {
        abs(velocity) >= FAST_FLING_VELOCITY -> {
            val extra = ((abs(velocity) - FAST_FLING_VELOCITY) / VELOCITY_PER_EXTRA_DISH).toInt()
            val flung = start + direction * (2 + extra).coerceAtMost(MAX_DISHES_PER_FLING)
            if (direction > 0) maxOf(flung, reached) else minOf(flung, reached)
        }

        abs(dragged) >= FAR_DRAG_PAGES -> reached
        // Swiped back before lifting: the swipe is undone.
        inMotion && dragged * direction < 0f -> start
        inMotion -> start + direction
        abs(dragged) >= MIN_DRAG_PAGES -> start + sign(dragged).toInt()
        else -> start
    }
}

/** Settles the carousel on [carouselTargetPage]. [trackSwipeStart] has to be on the area it is swiped from. */
@Stable
internal class MensaCarouselFling(private val state: PagerState, private val density: Density) : TargetedFlingBehavior {

    private var start = state.currentPage

    fun onSwipeStart() {
        // A swipe that comes while the last one is still settling counts from the dish it was
        // heading to; one that stops a long fling counts from the dish under the finger.
        val heading = state.targetPage
        start = if (abs(heading - state.currentPage) <= 1) heading else state.currentPage
    }

    override suspend fun ScrollScope.performFling(
        initialVelocity: Float,
        onRemainingDistanceUpdated: (Float) -> Unit,
    ): Float {
        val pageSize = state.layoutInfo.let { it.pageSize + it.pageSpacing }
        if (pageSize == 0 || state.pageCount == 0) return initialVelocity
        val position = state.currentPage + state.currentPageOffsetFraction
        val target = carouselTargetPage(start, position, with(density) { initialVelocity.toDp().value })
            .coerceIn(0, state.pageCount - 1)
        val distance = (target - position) * pageSize
        val stiffness = if (abs(target - position) > 1.5f) LONG_STIFFNESS else SHORT_STIFFNESS
        // The fastest the spring can start without running past the dish.
        val topSpeed = sqrt(stiffness) * abs(distance)
        val startSpeed = if (initialVelocity * distance > 0f) initialVelocity.coerceIn(-topSpeed, topSpeed) else 0f

        var travelled = 0f
        AnimationState(initialValue = 0f, initialVelocity = startSpeed).animateTo(
            targetValue = distance,
            animationSpec = spring(dampingRatio = Spring.DampingRatioNoBouncy, stiffness = stiffness),
        ) {
            val step = value - travelled
            val consumed = scrollBy(step)
            travelled = value
            onRemainingDistanceUpdated(distance - value)
            if (abs(step - consumed) > 0.5f) cancelAnimation()
        }
        return 0f
    }
}

@Composable
internal fun rememberMensaCarouselFling(state: PagerState): MensaCarouselFling {
    val density = LocalDensity.current
    return remember(state, density) { MensaCarouselFling(state, density) }
}

internal fun Modifier.trackSwipeStart(fling: MensaCarouselFling): Modifier = pointerInput(fling) {
    awaitEachGesture {
        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        fling.onSwipeStart()
    }
}

/** Velocities in dp per second, distances in dishes. */
private const val MIN_FLING_VELOCITY = 300f
private const val FAST_FLING_VELOCITY = 2_600f
private const val VELOCITY_PER_EXTRA_DISH = 1_200f
private const val MAX_DISHES_PER_FLING = 6
private const val MIN_DRAG_PAGES = 0.25f
private const val FAR_DRAG_PAGES = 1.5f

private const val SHORT_STIFFNESS = 700f
private const val LONG_STIFFNESS = 220f
