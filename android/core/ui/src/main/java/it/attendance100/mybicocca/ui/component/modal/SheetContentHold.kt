package it.attendance100.mybicocca.ui.component.modal

import androidx.compose.foundation.MutatePriority
import androidx.compose.foundation.gestures.DragScope
import androidx.compose.foundation.gestures.DraggableState
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.unit.Velocity

/**
 * Keeps a sheet where it is while its content is dragged or scrolled, so only the drag handle and
 * the header move it. Otherwise a scroll that runs past the content's top, a fling, or a drag on
 * content that does not scroll pulls the whole sheet down and closes it, losing what was on it.
 * Scrolling and swiping inside the content work as before: they see every touch first.
 *
 * [PredictiveModalBottomSheet] and [SheetPager] already apply it to every sheet.
 *
 * @param holdDrags false to let through drags that no child claimed, for content that has a
 * draggable header of its own.
 */
fun Modifier.holdSheetFromContent(holdDrags: Boolean = true): Modifier = this
    .nestedScroll(SwallowLeftoverScroll)
    .draggable(state = AbsorbDrag, orientation = Orientation.Vertical, enabled = holdDrags)

/**
 * Whether a sheet area (the sheet's body, or a pager's page) contains a [SheetPager]. The innermost
 * pager holds its own pages below its header, so the areas around it must let the header drag.
 */
@Stable
internal class SheetContentArea {
    private var pagers by mutableIntStateOf(0)
    val hasPager: Boolean get() = pagers > 0

    fun addPager() {
        pagers++
    }

    fun removePager() {
        pagers--
    }
}

/** The closest [SheetContentArea] around the current content, or null outside a sheet. */
internal val LocalSheetContentArea = staticCompositionLocalOf<SheetContentArea?> { null }

/** Tells the surrounding area that a pager in it holds its own content. */
@Composable
internal fun RegisterPagerInSheetArea() {
    val area = LocalSheetContentArea.current ?: return
    DisposableEffect(area) {
        area.addPager()
        onDispose { area.removePager() }
    }
}

/** Absorbs vertical drags that no child claimed, waiting for touch slop so child scrollables can start. */
private object AbsorbDrag : DraggableState {
    private val scope = object : DragScope {
        override fun dragBy(pixels: Float) = Unit
    }

    override suspend fun drag(dragPriority: MutatePriority, block: suspend DragScope.() -> Unit) {
        block(scope)
    }

    override fun dispatchRawDelta(delta: Float) = Unit
}

/**
 * Keeps the downward scroll and the fling the content leaves over, so the sheet behind it never
 * gets them. Upward leftovers cannot move an open sheet and stay with the list's overscroll stretch.
 */
private object SwallowLeftoverScroll : NestedScrollConnection {
    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset =
        Offset(0f, available.y.coerceAtLeast(0f))

    override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity = available
}
