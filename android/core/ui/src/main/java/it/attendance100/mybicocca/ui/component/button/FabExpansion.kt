package it.attendance100.mybicocca.ui.component.button

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInParent
import androidx.compose.ui.layout.onGloballyPositioned
import kotlinx.coroutines.delay

private const val FAB_EXPANDED_MS = 3_000L

/** Whether a tab's extended FAB still shows its label. See [rememberFabExpansion]. */
@Stable
class FabExpansionState internal constructor() {
    var expanded by mutableStateOf(true)
        private set

    internal var bounds = Rect.Zero

    internal fun collapse() {
        expanded = false
    }
}

/**
 * Lets an extended FAB introduce itself with its label, then fold to its icon after a few seconds,
 * or as soon as the student touches anything else on the screen. It folds once and stays folded.
 *
 * Put [collapseFabOnTouch] on the screen's root box and [fabTouchBounds] on the FAB, which must be
 * a direct child of that box.
 *
 * @param active whether the screen is the one showing. Tabs are composed ahead of time, so the
 *   countdown waits for the first visit.
 */
@Composable
fun rememberFabExpansion(active: Boolean): FabExpansionState {
    val state = remember { FabExpansionState() }
    LaunchedEffect(state, active) {
        if (active) {
            delay(FAB_EXPANDED_MS)
            state.collapse()
        }
    }
    return state
}

/** Folds the FAB on any touch outside it, without consuming the touch. */
fun Modifier.collapseFabOnTouch(state: FabExpansionState): Modifier = pointerInput(state) {
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        if (!state.bounds.contains(down.position)) state.collapse()
    }
}

/** Marks the FAB's own area, where a touch does not fold it. Place it after any padding. */
fun Modifier.fabTouchBounds(state: FabExpansionState): Modifier =
    onGloballyPositioned { state.bounds = it.boundsInParent() }
