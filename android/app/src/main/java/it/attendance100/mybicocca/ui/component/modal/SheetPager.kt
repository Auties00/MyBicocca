package it.attendance100.mybicocca.ui.component.modal

import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedContentScope
import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.SeekableTransitionState
import androidx.compose.ui.unit.IntOffset
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.rememberTransition
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.navigation.transitions.LocalAnimatedContentScope
import it.attendance100.mybicocca.ui.navigation.transitions.LocalSharedTransitionScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/**
 * The one implementation of in-sheet navigation, shared by every multi-page modal: sheets whose
 * pages are back-stack entries (hosted by the modal scene) and sheets that derive their page from
 * their own state machine (wizards, outcome pages) alike.
 *
 * A single [SeekableTransitionState] drives everything that moves on a page change — the pinned
 * header (back arrow, inset, title and subtitle), the body's horizontal push and the sheet's
 * height (the body's [SizeTransform] re-measures the sheet every frame). That gives every sheet the
 * same behaviour:
 * - forward/back page changes animate header, body and height in one motion (issue #14 — some
 *   sheets used to snap their height because each one wired its own AnimatedContent);
 * - the system back gesture is predictive: it seeks that transition toward [backTo] while the
 *   finger moves, commits through [onBack] on release and rewinds on cancel, with the header in
 *   lockstep (issue #9);
 * - the header back arrow and the gesture share one code path.
 *
 * The back handler is registered inside the sheet's window, after Material's own sheet handler, so
 * on deeper pages it takes precedence over the sheet's predictive dismiss; on the first page
 * ([backTo] null) it steps aside and the gesture slides the sheet down and dismisses it.
 *
 * @param page the page to show. Changing it animates to it; equal pages (by [key]) update in place.
 * @param backTo where a back step from [page] lands, or null when back is not handled by the pager
 * (first page, or a page that must not be left, e.g. mid-submission).
 * @param onBack commits a back step: the caller moves its state (pops the back stack, clears the
 * selection, …) so that [page] becomes [backTo]. Called after a completed gesture or an arrow tap.
 * @param slide how the body moves between pages; the header always cross-slides.
 * @param header resolves the pinned header (title and subtitle) of every page; null for a page
 * that shows no header (it takes no room, and the header grows in or out on the page change).
 * @param morphHeight whether the sheet's height animates between pages of different heights.
 * Off for a pager whose pages all fill the sheet: their height follows the header's, and
 * animating it chased that header frame by frame and stretched the page change to seconds.
 * @param holdMillis how long a change from one page to another holds still before moving, so the
 * leaving page can finish something of its own first (the Mensa bag taking its dishes back). Only a
 * back gesture being scrubbed holds; a quick one, or the back arrow, moves at once.
 * @param content a page's body; its [AnimatedContentScope] lets it animate parts of itself with
 * the page change.
 */
@Composable
fun <P : Any> SheetPager(
    page: P,
    depth: (P) -> Int,
    backTo: P?,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    key: (P) -> Any = { it },
    slide: SheetPageSlide = SheetPageSlide.Horizontal,
    header: @Composable (P) -> SheetHeaderSpec?,
    morphHeight: Boolean = true,
    holdMillis: (from: P, to: P) -> Int = { _, _ -> 0 },
    content: @Composable AnimatedContentScope.(P) -> Unit,
) {
    SheetPagerImpl(
        page = page,
        depth = depth,
        backTo = backTo,
        onBack = onBack,
        modifier = modifier,
        key = key,
        slide = slide,
        header = header,
        morphHeight = morphHeight,
        holdMillis = holdMillis,
        content = content,
    )
}

/** How a [SheetPager]'s body moves to a deeper page (and back). */
enum class SheetPageSlide {
    /** The next page pushes in from the end: navigating into an item. */
    Horizontal,

    /** The next page rises from the bottom: a flow layered over the page (e.g. a sign-in). */
    Vertical,

    /** The sheet expands smoothly while a shared hero element morphs into the incoming page. */
    HeroExpand,
}

/**
 * A single-page modal body under the standard pinned header ([header]'s title and subtitle) — for
 * the few sheets that live in a screen's local state (pickers) rather than on the back stack, so
 * they look exactly like every navigation sheet.
 */
@Composable
fun SheetPage(
    header: SheetHeaderSpec,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    SheetPager(
        page = Unit,
        depth = { 0 },
        backTo = null,
        onBack = {},
        modifier = modifier,
        header = { header },
    ) { content() }
}

/** [SheetPager], also used by the modal scene for pages that draw their own header (a null spec). */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
internal fun <P : Any> SheetPagerImpl(
    page: P,
    depth: (P) -> Int,
    backTo: P?,
    onBack: () -> Unit,
    modifier: Modifier,
    key: (P) -> Any,
    slide: SheetPageSlide,
    header: @Composable (P) -> SheetHeaderSpec?,
    morphHeight: Boolean = true,
    holdMillis: (from: P, to: P) -> Int = { _, _ -> 0 },
    slideFor: ((from: P, to: P) -> SheetPageSlide)? = null,
    inlineDragHandle: Boolean = false,
    swipeDownToBack: Boolean = false,
    content: @Composable AnimatedContentScope.(P) -> Unit,
) {
    val state = remember { SeekableTransitionState(page) }
    val transition = rememberTransition(state, label = "sheet_pager")
    val latestPage by rememberUpdatedState(page)
    val latestOnBack by rememberUpdatedState(onBack)
    // A cancelled gesture cancels the handler's own job, so the rewind must run elsewhere.
    val rewindScope = rememberCoroutineScope()
    // A back gesture is being scrubbed: the pages follow the finger, and a page change may hold.
    var scrubbing by remember { mutableStateOf(false) }
    val holdFor: (P, P) -> Int = { from, to -> if (scrubbing) holdMillis(from, to) else 0 }

    // Programmatic navigation (a tap, a ViewModel result, a popped back-stack entry): animate to
    // the new page. A page that is already the settled state (e.g. right after a predictive back
    // commit) is a no-op. Keyed by page identity, not data: a page whose data refreshes keeps its
    // place and simply renders the fresh value (see [fresh]).
    LaunchedEffect(key(page)) {
        val pageKey = key(page)
        when {
            key(state.currentState) == pageKey && key(state.targetState) == pageKey -> Unit
            // A predictive back already seeked toward this page: finish that same motion. Page
            // objects can be rebuilt between the seek and the commit (the sheet scene rebuilds them
            // from the live stack), and retargeting to an equal-but-new object would restart the
            // transition — dropping the outgoing page and snapping the height at the end.
            key(state.targetState) == pageKey -> state.animateTo(state.targetState)
            else -> state.animateTo(page)
        }
        scrubbing = false
    }

    PredictiveBackHandler(enabled = backTo != null) { progress ->
        // The handler's enabled flag lags a frame behind backTo, and it must still drain the gesture.
        val target = backTo ?: run {
            progress.collect { }
            return@PredictiveBackHandler
        }
        try {
            val startNanos = System.nanoTime()
            progress.collect { event ->
                // A flick is decided on release, like the back arrow: the pages only follow a finger
                // still down after a moment, so a page's own motion never runs at flick speed.
                if (!scrubbing) {
                    if ((System.nanoTime() - startNanos) / 1_000_000 < QUICK_BACK_MS) return@collect
                    scrubbing = true
                    // SeekableTransitionState.seekTo suspends until any interrupted animateTo
                    // finishes its initialValueAnimations, which stalls gesture event collection.
                    if (key(state.currentState) != key(latestPage)) {
                        state.snapTo(if (key(state.targetState) == key(latestPage)) state.targetState else latestPage)
                    }
                }
                val seekTarget = if (key(state.targetState) == key(target)) state.targetState else target
                state.seekTo(event.progress, targetState = seekTarget)
            }
        } catch (cancelled: CancellationException) {
            if (scrubbing) {
                rewindScope.launch {
                    state.rewindTo(latestPage, transition.totalDurationNanos)
                    scrubbing = false
                }
            }
            throw cancelled
        }
        // Commit first, then let the page change finish the motion from where the finger left it
        // (the key-change effect above animates to [target]). Doing the commit after a suspending
        // finish would lose it when a second back press arrives mid-animation: a new gesture
        // cancels this handler's job before it gets to commit.
        latestOnBack()
        // If the owner vetoed the step, return to wherever it is now instead of leaving the pager
        // parked on a page it is not on. Only then: when the step went through, the page change
        // above is already on its way, and a second one started here would cut it short.
        rewindScope.launch {
            withFrameNanos { }
            val vetoed = key(latestPage) == key(state.currentState) && key(state.targetState) != key(latestPage)
            if (vetoed) state.animateTo(latestPage)
        }
    }

    // The transition holds the page objects it was animated with; while a page stays on screen its
    // data may refresh under the same key, so render the latest value for it.
    fun fresh(shown: P): P = if (key(shown) == key(latestPage)) latestPage else shown

    val fixedHeight = LocalFixedHeightSheet.current
    val effectiveMorphHeight = morphHeight && !fixedHeight
    val resolveSlide: (P, P) -> SheetPageSlide = { from, to -> slideFor?.invoke(from, to) ?: slide }
    val density = LocalDensity.current
    val latestBackTo by rememberUpdatedState(backTo)
    val latestSwipeDownEnabled by rememberUpdatedState(swipeDownToBack && backTo != null)

    // Single conflated channel drives interactive swipe-down scrubbing without piling up coroutines.
    val dragSeekChannel = remember { Channel<Pair<Float, P>>(Channel.CONFLATED) }
    LaunchedEffect(state) {
        for ((fraction, target) in dragSeekChannel) {
            if (key(state.currentState) != key(latestPage)) {
                state.snapTo(if (key(state.targetState) == key(latestPage)) state.targetState else latestPage)
            }
            val seekTarget = if (key(state.targetState) == key(target)) state.targetState else target
            state.seekTo(fraction, targetState = seekTarget)
        }
    }

    var dragDownPx by remember { mutableFloatStateOf(0f) }
    var draggingDown by remember { mutableStateOf(false) }
    val collapseTravelPx = with(density) { SWIPE_DOWN_COLLAPSE_DP.dp.toPx() }
    val flickVelocityPx = with(density) { SWIPE_DOWN_FLICK_DP_PER_SEC.dp.toPx() }

    fun finishSwipeDown(velocityDownPxPerSec: Float) {
        if (!draggingDown) return
        val fraction = (dragDownPx / collapseTravelPx).coerceIn(0f, 1f)
        val commit = fraction >= SWIPE_DOWN_COMMIT_FRACTION || velocityDownPxPerSec >= flickVelocityPx
        draggingDown = false
        dragDownPx = 0f
        if (commit) {
            latestOnBack()
            rewindScope.launch {
                withFrameNanos { }
                val vetoed = key(latestPage) == key(state.currentState) && key(state.targetState) != key(latestPage)
                if (vetoed) {
                    state.animateTo(latestPage)
                    scrubbing = false
                }
            }
        } else {
            rewindScope.launch {
                state.rewindTo(latestPage, transition.totalDurationNanos)
                scrubbing = false
            }
        }
    }

    val swipeDownNestedScroll = remember(collapseTravelPx, flickVelocityPx) {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (!latestSwipeDownEnabled || !draggingDown || available.y == 0f) return Offset.Zero
                val target = latestBackTo ?: return Offset.Zero
                dragDownPx = (dragDownPx + available.y).coerceIn(0f, collapseTravelPx)
                dragSeekChannel.trySend((dragDownPx / collapseTravelPx).coerceIn(0f, 1f) to target)
                if (dragDownPx <= 0f && available.y < 0f) {
                    draggingDown = false
                    scrubbing = false
                }
                return Offset(0f, available.y)
            }

            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                if (!latestSwipeDownEnabled || source != NestedScrollSource.UserInput || available.y <= 0f) {
                    return Offset.Zero
                }
                val target = latestBackTo ?: return Offset.Zero
                if (!draggingDown) {
                    draggingDown = true
                    scrubbing = true
                }
                dragDownPx = (dragDownPx + available.y).coerceIn(0f, collapseTravelPx)
                dragSeekChannel.trySend((dragDownPx / collapseTravelPx).coerceIn(0f, 1f) to target)
                return Offset(0f, available.y)
            }

            override suspend fun onPreFling(available: Velocity): Velocity {
                if (!draggingDown) return Velocity.Zero
                finishSwipeDown(available.y)
                return available
            }
        }
    }

    val swipeDownModifier = if (swipeDownToBack && backTo != null) {
        Modifier.nestedScroll(swipeDownNestedScroll)
    } else {
        Modifier
    }

    Column(
        modifier = (if (fixedHeight) modifier.fillMaxSize() else modifier).then(swipeDownModifier),
    ) {
        if (inlineDragHandle) {
            val handleDragModifier = if (swipeDownToBack && backTo != null) {
                Modifier.pointerInput(collapseTravelPx, flickVelocityPx) {
                    val tracker = VelocityTracker()
                    detectVerticalDragGestures(
                        onDragStart = {
                            if (!latestSwipeDownEnabled) return@detectVerticalDragGestures
                            tracker.resetTracking()
                            draggingDown = true
                            scrubbing = true
                            dragDownPx = 0f
                        },
                        onVerticalDrag = { change, dragAmount ->
                            if (!latestSwipeDownEnabled || !draggingDown) return@detectVerticalDragGestures
                            val target = latestBackTo ?: return@detectVerticalDragGestures
                            change.consume()
                            tracker.addPosition(change.uptimeMillis, change.position)
                            dragDownPx = (dragDownPx + dragAmount).coerceIn(0f, collapseTravelPx)
                            dragSeekChannel.trySend((dragDownPx / collapseTravelPx).coerceIn(0f, 1f) to target)
                        },
                        onDragEnd = {
                            finishSwipeDown(tracker.calculateVelocity().y)
                        },
                        onDragCancel = {
                            finishSwipeDown(0f)
                        },
                    )
                }
            } else {
                Modifier
            }
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .then(handleDragModifier),
                contentAlignment = Alignment.Center,
            ) {
                SheetDragHandle(gesturesEnabled = true)
            }
        }
        val specs = rememberHeaderSpecs(transition, key) { header(fresh(it)) }
        SheetPagerHeader(
            transition = transition,
            specs = specs,
            keyOf = key,
            depthOf = depth,
            // Over the page change itself: a page can make the transition longer with motion of its
            // own (held before the change, or played after it), which the header does not wait for.
            progress = {
                val totalMs = transition.totalDurationNanos / 1_000_000f
                val holdMs = holdFor(transition.currentState, transition.targetState).toFloat()
                val pageMs = if (resolveSlide(transition.currentState, transition.targetState) == SheetPageSlide.HeroExpand) {
                    SheetMotion.HERO_EXPAND_MS.toFloat()
                } else {
                    SheetMotion.PAGE_MS.toFloat()
                }
                val changeMs = minOf(pageMs, totalMs - holdMs)
                if (changeMs <= 0f) state.fraction else ((state.fraction * totalMs - holdMs) / changeMs).coerceIn(0f, 1f)
            },
            onBack = onBack,
        )
        SharedTransitionLayout(
            modifier = if (fixedHeight) Modifier.weight(1f).fillMaxWidth() else Modifier.fillMaxWidth(),
        ) {
            BoxWithConstraints(if (fixedHeight) Modifier.fillMaxSize() else Modifier.fillMaxWidth()) {
                val maxPageHeight = maxHeight.takeIf { it != Dp.Infinity }
                transition.AnimatedContent(
                    modifier = if (fixedHeight) Modifier.fillMaxSize() else Modifier,
                    transitionSpec = {
                        sheetPageTransform(
                            slide = resolveSlide(initialState, targetState),
                            forward = depth(targetState) >= depth(initialState),
                            morphHeight = effectiveMorphHeight,
                            hold = holdFor(initialState, targetState),
                        )
                    },
                    contentKey = key,
                ) { shown ->
                    CompositionLocalProvider(
                        LocalSharedTransitionScope provides this@SharedTransitionLayout,
                        LocalAnimatedContentScope provides this@AnimatedContent,
                        LocalSheetBackScrub provides { scrubbing },
                        LocalSheetPageMaxHeight provides maxPageHeight,
                    ) { content(fresh(shown)) }
                }
            }
        }
    }
}

/**
 * Forward/back page transition for in-sheet navigation: a soft push with a synchronized
 * sheet-height morph, or an emphasized expand for hero-element page transitions.
 */
private fun AnimatedContentTransitionScope<*>.sheetPageTransform(
    slide: SheetPageSlide,
    forward: Boolean,
    morphHeight: Boolean,
    hold: Int,
): ContentTransform {
    if (slide == SheetPageSlide.HeroExpand) {
        val fadeInSpec = tween<Float>(
            durationMillis = 280,
            delayMillis = 80 + hold,
            easing = SheetMotion.HeroExpandEasing,
        )
        val fadeOutSpec = tween<Float>(
            durationMillis = 170,
            delayMillis = hold,
            easing = FastOutSlowInEasing,
        )
        return fadeIn(fadeInSpec)
            .togetherWith(fadeOut(fadeOutSpec))
            .using(
                SizeTransform(clip = true) { _, _ ->
                    if (morphHeight) {
                        tween(
                            durationMillis = SheetMotion.HERO_EXPAND_MS,
                            delayMillis = hold,
                            easing = SheetMotion.HeroExpandEasing,
                        )
                    } else {
                        snap()
                    }
                },
            )
    }
    val sign = if (forward) 1 else -1
    val move = tween<IntOffset>(SheetMotion.PAGE_MS, delayMillis = hold)
    val enter = when (slide) {
        SheetPageSlide.Horizontal -> slideInHorizontally(move) { sign * it / 8 }
        SheetPageSlide.Vertical -> slideInVertically(move) { sign * it / 4 }
        SheetPageSlide.HeroExpand -> fadeIn()
    }
    val exit = when (slide) {
        SheetPageSlide.Horizontal -> slideOutHorizontally(move) { -sign * it / 8 }
        SheetPageSlide.Vertical -> slideOutVertically(move) { -sign * it / 4 }
        SheetPageSlide.HeroExpand -> fadeOut()
    }
    return (fadeIn(tween(SheetMotion.IN_FADE_MS, delayMillis = SheetMotion.IN_FADE_DELAY_MS + hold)) + enter)
        .togetherWith(fadeOut(tween(SheetMotion.OUT_FADE_MS, delayMillis = hold)) + exit)
        .using(SizeTransform(clip = true) { _, _ -> if (morphHeight) tween(SheetMotion.PAGE_MS, delayMillis = hold) else snap() })
}

/**
 * Plays a cancelled back gesture backwards, from where the finger let go to the page it started
 * on, then settles there. Animating to [page] instead would start a new page change from the
 * gesture's target, replaying the page's entrance.
 */
private suspend fun <P : Any> SeekableTransitionState<P>.rewindTo(page: P, totalDurationNanos: Long) {
    val target = targetState
    val from = fraction
    if (target != page && from > 0f) {
        val durationNanos = (totalDurationNanos * from).toLong().coerceIn(1L, MAX_REWIND_NANOS)
        val start = withFrameNanos { it }
        while (true) {
            val elapsed = withFrameNanos { it } - start
            val t = (elapsed.toFloat() / durationNanos).coerceAtMost(1f)
            seekTo(from * (1f - FastOutSlowInEasing.transform(t)), targetState = target)
            if (t >= 1f) break
        }
    }
    snapTo(page)
}

/** A back gesture released this soon is a flick: it is not scrubbed. */
private const val QUICK_BACK_MS = 150L

/** Downward drag distance representing a full 0 -> 1 collapse back to the previous modal state. */
private const val SWIPE_DOWN_COLLAPSE_DP = 260f
private const val SWIPE_DOWN_COMMIT_FRACTION = 0.28f
private const val SWIPE_DOWN_FLICK_DP_PER_SEC = 350f

/**
 * Whether the page change under way follows a back gesture's finger, rather than running on its
 * own (a tap, the back arrow, a flick). A page can play its leaving differently for each.
 */
val LocalSheetBackScrub = compositionLocalOf<() -> Boolean> { { false } }

/**
 * The height a page's body can fill when the sheet sizes itself from its pages, or null where the
 * parent offers no bounded height. A page that must always be full height can take this with
 * [Modifier.requiredHeight]: its size morph then targets the full sheet from the first frame,
 * instead of first targeting the page's shorter content and expanding the rest afterwards.
 */
val LocalSheetPageMaxHeight = compositionLocalOf<Dp?> { null }

/** The longest a cancelled gesture takes to rewind, however far it went. */
private const val MAX_REWIND_NANOS = 450_000_000L

/**
 * [value], or — while it is null — the last non-null value it had. For a page that is sliding out
 * after the state it renders was cleared (a confirm page whose item was just acted on, a result
 * page whose outcome was consumed): it keeps showing what it showed until it is gone.
 */
@Composable
fun <T : Any> rememberLastNonNull(value: T?): T? {
    val last = remember { LastValue<T>() }
    SideEffect { if (value != null) last.value = value }
    return value ?: last.value
}

private class LastValue<T : Any> {
    var value: T? = null
}
