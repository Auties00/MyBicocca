package it.attendance100.mybicocca.ui.component.career

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.unit.Velocity
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView

/**
 * What a [CareerPager] and the [CareerSwitch] under it share: the pager position, the careers it
 * pages through and how a career is brought into view.
 */
@Stable
class CareerPagerState internal constructor(
    internal val pager: PagerState,
    view: CareerInView,
    onShowCareer: (CareerId) -> Unit,
) {
    var view: CareerInView by mutableStateOf(view)
        internal set
    internal var onShowCareer: (CareerId) -> Unit by mutableStateOf(onShowCareer)

    /** A career a swipe brought into view that the view has not caught up with yet. */
    internal var requested: CareerId? = null

    /** Where the pager is, in pages: whole at rest, fractional mid-swipe. */
    val position: Float get() = pager.currentPage + pager.currentPageOffsetFraction

    /** The career the pager is on or heading to: the one the switch shows selected. */
    val targetId: CareerId get() = targetCareer.id

    /** The [Career] the pager is on or heading to, for headers that stay pinned above the pager. */
    val targetCareer: Career get() = view.careers.getOrNull(pager.targetPage) ?: view.career

    fun select(id: CareerId) = onShowCareer(id)
}

/**
 * The pager state of a career-dependent body, on the career in view. A swipe that settles on a
 * career brings it into view through [onShowCareer]; a career brought into view any other way (the
 * switch, another sheet) scrolls the pager to it.
 */
@Composable
fun rememberCareerPagerState(view: CareerInView, onShowCareer: (CareerId) -> Unit): CareerPagerState {
    val index = view.careers.indexOfFirst { it.id == view.id }.coerceAtLeast(0)
    val pager = key(view.accountId) { rememberPagerState(initialPage = index) { view.careers.size } }
    val state = remember(pager) { CareerPagerState(pager, view, onShowCareer) }
    state.view = view
    state.onShowCareer = onShowCareer

    LaunchedEffect(state, view.id, index) {
        val requested = state.requested
        if (requested != null) {
            // An earlier swipe's career arriving while a later one is on its way: let it pass.
            if (requested != view.id) return@LaunchedEffect
            state.requested = null
        }
        if (pager.currentPage != index || pager.currentPageOffsetFraction != 0f) {
            pager.animateScrollToPage(index, animationSpec = CareerSnap)
        }
    }
    LaunchedEffect(state) {
        snapshotFlow { pager.settledPage }.collect { page ->
            val id = state.view.careers.getOrNull(page)?.id ?: return@collect
            val pending = state.requested
            if (pending != null && pending != id || pending == null && id != state.view.id) {
                state.requested = id
                state.onShowCareer(id)
            }
        }
    }
    return state
}

/**
 * The body of a career-dependent sheet or page: one page per career, in the switch's order, each
 * showing its own career through [page]. Swiping moves between careers like the switch does.
 * The snap is a decelerating tween: the stock snap is a stiff spring that lands hard, and the
 * expressive spatial spec overshoots at the edge. Overscroll is off, since leftover fling velocity
 * at the last page would stretch the content.
 */
@Composable
fun CareerPager(
    state: CareerPagerState,
    modifier: Modifier = Modifier,
    page: @Composable (CareerInView) -> Unit,
) {
    val pager = state.pager
    val view = state.view
    HorizontalPager(
        state = pager,
        modifier = modifier,
        verticalAlignment = Alignment.Top,
        userScrollEnabled = view.careers.size > 1,
        flingBehavior = PagerDefaults.flingBehavior(state = pager, snapAnimationSpec = CareerSnap),
        overscrollEffect = null,
        key = { index -> view.careers.getOrNull(index)?.id?.value ?: index },
    ) { index ->
        val career = view.careers.getOrNull(index) ?: return@HorizontalPager
        val pageView = remember(view, career) { view.copy(career = career) }
        Box(Modifier.nestedScroll(KeepHorizontalScroll)) { page(pageView) }
    }
}

/**
 * Keeps a horizontal scroll that starts inside a page (a carousel) to that page: what it leaves
 * over at its end never turns into a swipe to the next career.
 */
private object KeepHorizontalScroll : NestedScrollConnection {
    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset =
        Offset(available.x, 0f)

    override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity =
        Velocity(available.x, 0f)
}

private val CareerSnap = tween<Float>(durationMillis = 350, easing = FastOutSlowInEasing)
