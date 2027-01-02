package it.attendance100.mybicocca.ui.component.search

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.search.bodyMatchRanges
import it.attendance100.mybicocca.ui.navigation.LocalSearchFocusCoordinator
import it.attendance100.mybicocca.ui.navigation.SearchDelayedAction
import it.attendance100.mybicocca.ui.theme.accentMark
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.PI
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Symmetric slow-in -> fast-center -> slow-out curve for drawing the expressive search squiggle
 * left-to-right once the target row has been centered on screen.
 */
val SquiggleDrawEasing = CubicBezierEasing(0.76f, 0.0f, 0.24f, 1.0f)

private const val SQUIGGLE_DRAW_MS = 1_040
private const val SQUIGGLE_HOLD_MS = 1_500L
private const val SQUIGGLE_FADE_MS = 420
private const val DELAYED_ACTION_WAIT_MS = 500L

/** Lead-in before the highlight when the target was already on screen and nothing scrolled. */
private const val NO_SCROLL_LEAD_IN_MS = 300L

private const val LAYOUT_SETTLE_MS = 180L
private const val LAYOUT_SETTLE_MAX_MS = 1_200L

/**
 * Live animation state provided to children of a focused search target so title [Text] nodes can
 * draw the wavy squiggle directly under their exact rendered text width.
 */
@Stable
class SearchSquiggleState {
    var drawProgress by mutableStateOf(0f)
        internal set
    var lineAlpha by mutableStateOf(0f)
        internal set
    var pulseAlpha by mutableStateOf(0f)
        internal set
    var claimedByTitleText by mutableStateOf(false)

    /** The searched words to underline in the body; null underlines the title. */
    var matchQuery by mutableStateOf<String?>(null)
        internal set

    val isVisible: Boolean
        get() = lineAlpha > 0.005f && drawProgress > 0.005f
}

val LocalSearchSquiggleState = compositionLocalOf<SearchSquiggleState?> { null }

/**
 * Runs the post-scroll highlight timeline:
 * an optional delayed quick action at +500 ms, the left-to-right squiggle draw-on (skipped when
 * [underline] is false) with a gentle surface pulse, a 2-second hold, then a smooth fade-out.
 */
suspend fun SearchSquiggleState.playHighlightSequence(
    delayedAction: SearchDelayedAction? = null,
    onDelayedAction: ((SearchDelayedAction) -> Unit)? = null,
    underline: Boolean = true,
) {
    val drawAnim = Animatable(0f)
    val lineAlphaAnim = Animatable(if (underline) 1f else 0f)
    val pulseAnim = Animatable(0f)

    drawProgress = 0f
    lineAlpha = lineAlphaAnim.value
    pulseAlpha = 0f

    coroutineScope {
        if (delayedAction != null && onDelayedAction != null) {
            launch {
                delay(DELAYED_ACTION_WAIT_MS)
                onDelayedAction(delayedAction)
            }
        }

        val pulseJob = launch {
            pulseAnim.animateTo(1f, tween(260, easing = FastOutSlowInEasing)) {
                pulseAlpha = value
            }
            pulseAnim.animateTo(0.45f, tween(SQUIGGLE_DRAW_MS + 400, easing = FastOutSlowInEasing)) {
                pulseAlpha = value
            }
        }

        drawAnim.animateTo(1f, tween(SQUIGGLE_DRAW_MS, easing = SquiggleDrawEasing)) {
            drawProgress = value
        }

        delay(SQUIGGLE_HOLD_MS)
        pulseJob.cancel()

        launch {
            pulseAnim.animateTo(0f, tween(SQUIGGLE_FADE_MS, easing = FastOutSlowInEasing)) {
                pulseAlpha = value
            }
        }
        if (underline) {
            lineAlphaAnim.animateTo(0f, tween(SQUIGGLE_FADE_MS, easing = FastOutSlowInEasing)) {
                lineAlpha = value
            }
        } else {
            delay(SQUIGGLE_FADE_MS.toLong())
        }
    }

    drawProgress = 0f
    lineAlpha = 0f
    pulseAlpha = 0f
}

/**
 * Wraps a row inside a [ScrollState]-driven eager `Column` (`verticalScroll(scrollState)`).
 * When [LocalSearchFocusCoordinator] emits [targetKey], smoothly scrolls the row to the vertical
 * center of the viewport, fires [onDelayedAction] if requested, and plays the alpha pulse +
 * progressive squiggly underline animation.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@Composable
fun SearchScrollFocusBox(
    targetKey: String,
    scrollState: ScrollState,
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(20.dp),
    onBeforeScroll: (suspend () -> Unit)? = null,
    onDelayedAction: ((SearchDelayedAction) -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val coordinator = LocalSearchFocusCoordinator.current
    val request = coordinator?.current?.collectAsStateWithLifecycle()?.value
    val squiggleState = remember { SearchSquiggleState() }
    var itemCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var positionedTick by remember { mutableIntStateOf(0) }
    var playToken by remember { mutableIntStateOf(0) }
    var pendingDelayedAction by remember { mutableStateOf<SearchDelayedAction?>(null) }
    var pendingUnderline by remember { mutableStateOf(true) }
    val bringIntoView = remember { BringIntoViewRequester() }
    val density = LocalDensity.current

    LaunchedEffect(request?.id, request?.targetKey) {
        val active = request ?: return@LaunchedEffect
        if (active.targetKey != targetKey) return@LaunchedEffect

        onBeforeScroll?.invoke()

        // Wait briefly for modal sheet composition & layout measurement to settle.
        withTimeoutOrNull(1_500L) {
            snapshotFlow { positionedTick to (itemCoords?.isAttached == true) }
                .filter { (_, attached) -> attached && itemCoords != null }
                .first()
        }
        // Content above the row can still be expanding in (a section shown once its setting
        // loads), which would leave a target measured now short of the row.
        withTimeoutOrNull(LAYOUT_SETTLE_MAX_MS) {
            snapshotFlow { scrollState.maxValue }
                .mapLatest { delay(LAYOUT_SETTLE_MS) }
                .first()
        }

        val startScroll = scrollState.value
        val coords = itemCoords
        if (coords != null && coords.isAttached) {
            val scrollOffsetDelta = computeCenterScrollTarget(coords, scrollState)
            if (scrollOffsetDelta != null) {
                scrollState.animateScrollTo(
                    value = scrollOffsetDelta,
                    animationSpec = tween(durationMillis = 380, easing = FastOutSlowInEasing),
                )
            }
            // The centring guess can fall short inside sheets; make sure the whole row shows.
            val margin = with(density) { BRING_INTO_VIEW_MARGIN.toPx() }
            bringIntoView.bringIntoView(
                Rect(0f, -margin, coords.size.width.toFloat(), coords.size.height + margin),
            )
        }
        if (scrollState.value == startScroll) delay(NO_SCROLL_LEAD_IN_MS)

        // Trigger the highlight animation in its own LaunchedEffect BEFORE consuming the request,
        // because coordinator.consume() flips `request` to null and cancels this effect.
        pendingDelayedAction = active.delayedAction
        pendingUnderline = active.underline
        playToken++
        coordinator.consume(active.id)
    }

    LaunchedEffect(playToken) {
        if (playToken > 0) {
            val action = pendingDelayedAction
            pendingDelayedAction = null
            squiggleState.playHighlightSequence(
                delayedAction = action,
                onDelayedAction = onDelayedAction,
                underline = pendingUnderline,
            )
        }
    }

    val primary = MaterialTheme.colorScheme.primary
    CompositionLocalProvider(LocalSearchSquiggleState provides squiggleState) {
        Box(
            modifier = modifier
                .bringIntoViewRequester(bringIntoView)
                .onGloballyPositioned { coords ->
                    itemCoords = coords
                    positionedTick++
                }
                .searchHighlightDecoration(
                    state = squiggleState,
                    color = primary,
                    shape = shape,
                ),
        ) {
            content()
        }
    }
}

/**
 * Wraps an item inside a `LazyColumn` whose centering scroll is driven by the parent list's
 * [LazyListState] via [animateScrollAndCenterItem]. Once [playToken] increments (> 0), plays the
 * container pulse + progressive title squiggly underline.
 */
@Composable
fun SearchLazyFocusBox(
    playToken: Int,
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(20.dp),
    delayedAction: SearchDelayedAction? = null,
    onDelayedAction: ((SearchDelayedAction) -> Unit)? = null,
    underline: Boolean = true,
    matchQuery: String? = null,
    content: @Composable () -> Unit,
) {
    val squiggleState = remember { SearchSquiggleState() }
    squiggleState.matchQuery = matchQuery.takeIf { playToken > 0 }
    LaunchedEffect(playToken) {
        if (playToken > 0) {
            squiggleState.playHighlightSequence(
                delayedAction = delayedAction,
                onDelayedAction = onDelayedAction,
                underline = underline,
            )
        }
    }

    val primary = MaterialTheme.colorScheme.primary
    CompositionLocalProvider(LocalSearchSquiggleState provides squiggleState) {
        Box(
            modifier = modifier.searchHighlightDecoration(
                state = squiggleState,
                color = primary,
                shape = shape,
            ),
        ) {
            content()
        }
    }
}

/**
 * Two-step smooth scroll that brings [targetIndex] into view and centers it accurately inside a
 * [LazyColumn] even when off-screen cards have variable heights.
 */
suspend fun LazyListState.animateScrollAndCenterItem(targetIndex: Int) {
    if (targetIndex < 0) return
    withTimeoutOrNull(1_500L) {
        snapshotFlow { layoutInfo.viewportSize.height }
            .filter { it > 0 && layoutInfo.totalItemsCount > targetIndex }
            .first()
    }
    val viewportHeight = layoutInfo.viewportSize.height
    if (viewportHeight <= 0 || targetIndex >= layoutInfo.totalItemsCount) return

    val startIndex = firstVisibleItemIndex
    val startOffset = firstVisibleItemScrollOffset
    val alreadyVisible = layoutInfo.visibleItemsInfo.firstOrNull { it.index == targetIndex }
    if (alreadyVisible == null) {
        animateScrollToItem(
            index = targetIndex,
            scrollOffset = -(viewportHeight / 3),
        )
    }

    val settled = layoutInfo.visibleItemsInfo.firstOrNull { it.index == targetIndex } ?: return
    // A row taller than the viewport is aligned to its top instead of centred.
    val desiredOffset = ((viewportHeight - settled.size) / 2).coerceAtLeast(0)
    val delta = (settled.offset - desiredOffset).toFloat()
    if (kotlin.math.abs(delta) > 4f) {
        animateScrollBy(
            value = delta,
            animationSpec = tween(durationMillis = 320, easing = FastOutSlowInEasing),
        )
    }
    if (firstVisibleItemIndex == startIndex && firstVisibleItemScrollOffset == startOffset) {
        delay(NO_SCROLL_LEAD_IN_MS)
    }
}

private val BRING_INTO_VIEW_MARGIN = 24.dp

/**
 * Attaches to a title [Text] modifier alongside `onTextLayout = { layoutResult = it }`. When an
 * ancestor [SearchScrollFocusBox] or [SearchLazyFocusBox] is active, draws the progressive wavy
 * squiggle directly underneath the rendered width of the title text!
 */
@Composable
fun Modifier.drawTitleSearchSquiggle(
    textLayoutResult: TextLayoutResult?,
    color: Color = MaterialTheme.colorScheme.accentMark(),
    verticalOffset: Dp = 2.5.dp,
): Modifier {
    val state = LocalSearchSquiggleState.current ?: return this
    LaunchedEffect(state, textLayoutResult != null) {
        if (textLayoutResult != null) {
            state.claimedByTitleText = true
        }
    }
    return this.drawWithContent {
        drawContent()
        if (state.isVisible && state.matchQuery == null && textLayoutResult != null && textLayoutResult.lineCount > 0) {
            val targetLine = (textLayoutResult.lineCount - 1).coerceAtLeast(0)
            val startX = textLayoutResult.getLineLeft(0).coerceAtLeast(0f)
            val endX = maxOf(
                textLayoutResult.getLineRight(0),
                textLayoutResult.getLineRight(targetLine),
            ).coerceAtMost(size.width)
            val y = (textLayoutResult.getLineBottom(targetLine) + verticalOffset.toPx())
                .coerceAtMost(size.height + 3.dp.toPx())
            if (endX - startX > 8.dp.toPx()) {
                drawProgressiveSquiggle(
                    startX = startX,
                    endX = endX,
                    centerY = y,
                    progress = state.drawProgress,
                    color = color.copy(alpha = state.lineAlpha),
                )
            }
        }
    }
}

/**
 * Draws the squiggle under every searched word of a body [text] while a highlight with a match
 * query plays, and scrolls the first one into view, since a section can run past the screen.
 */
@Composable
fun Modifier.drawMatchedWordsSquiggle(
    text: String,
    textLayoutResult: TextLayoutResult?,
    color: Color = MaterialTheme.colorScheme.accentMark(),
): Modifier {
    val state = LocalSearchSquiggleState.current ?: return this
    val query = state.matchQuery ?: return this
    val ranges = remember(query, text) { bodyMatchRanges(query, text) }
    if (ranges.isEmpty()) return this
    val bringIntoView = remember { BringIntoViewRequester() }
    val playing by remember(state) { derivedStateOf { state.pulseAlpha > 0f } }
    LaunchedEffect(playing, textLayoutResult != null) {
        val layout = textLayoutResult ?: return@LaunchedEffect
        if (!playing) return@LaunchedEffect
        val line = layout.getLineForOffset(ranges.first().first.coerceAtMost(layout.layoutInput.text.length))
        val margin = layout.size.height / layout.lineCount.coerceAtLeast(1) * 2f
        bringIntoView.bringIntoView(
            Rect(0f, layout.getLineTop(line) - margin, layout.size.width.toFloat(), layout.getLineBottom(line) + margin),
        )
    }
    return this
        .bringIntoViewRequester(bringIntoView)
        .drawWithContent {
            drawContent()
            val layout = textLayoutResult
            if (!state.isVisible || layout == null) return@drawWithContent
            for (range in ranges) {
                val end = range.last.coerceAtMost(layout.layoutInput.text.lastIndex)
                if (range.first > end) continue
                for (line in layout.getLineForOffset(range.first)..layout.getLineForOffset(end)) {
                    if (line >= layout.lineCount || layout.isLineEllipsized(line)) continue
                    val from = maxOf(range.first, layout.getLineStart(line))
                    val to = minOf(end, layout.getLineEnd(line, visibleEnd = true) - 1)
                    if (from > to) continue
                    drawProgressiveSquiggle(
                        startX = layout.getBoundingBox(from).left,
                        endX = layout.getBoundingBox(to).right,
                        centerY = layout.getLineBaseline(line) + 4.dp.toPx(),
                        progress = state.drawProgress,
                        color = color.copy(alpha = state.lineAlpha),
                        amplitude = 1.4.dp,
                        strokeWidth = 1.8.dp,
                    )
                }
            }
        }
}

private fun Modifier.searchHighlightDecoration(
    state: SearchSquiggleState,
    color: Color,
    shape: Shape,
): Modifier = this.drawWithContent {
    drawContent()
    if (state.pulseAlpha > 0.005f) {
        val outline: Outline = shape.createOutline(size, layoutDirection, this)
        drawOutline(
            outline = outline,
            color = color.copy(alpha = 0.11f * state.pulseAlpha),
        )
    }
    // Fallback squiggle if no inner title Text claimed the underline directly.
    if (state.isVisible && !state.claimedByTitleText && state.matchQuery == null) {
        val inset = 16.dp.toPx()
        val endX = (size.width * 0.62f).coerceAtLeast(inset + 32.dp.toPx()).coerceAtMost(size.width - inset)
        drawProgressiveSquiggle(
            startX = inset,
            endX = endX,
            centerY = size.height - 5.dp.toPx(),
            progress = state.drawProgress,
            color = color.copy(alpha = state.lineAlpha),
        )
    }
}

/**
 * Draws a smooth rounded M3 Expressive sine-wave squiggle from [startX] to [endX], progressively
 * revealed left-to-right according to [progress] (0..1).
 */
fun DrawScope.drawProgressiveSquiggle(
    startX: Float,
    endX: Float,
    centerY: Float,
    progress: Float,
    color: Color,
    wavelength: Dp = 10.dp,
    amplitude: Dp = 2.1.dp,
    strokeWidth: Dp = 2.3.dp,
) {
    val span = endX - startX
    if (span <= 2f || progress <= 0f) return

    val wavePx = wavelength.toPx().coerceAtLeast(4f)
    val ampPx = amplitude.toPx()
    val steps = ((span / wavePx) * 16f).roundToInt().coerceIn(16, 320)

    val fullPath = Path()
    for (i in 0..steps) {
        val t = i.toFloat() / steps.toFloat()
        val x = startX + span * t
        // Taper the very first & last 6% so the endpoints settle gracefully on the baseline.
        val envelope = when {
            t < 0.06f -> t / 0.06f
            t > 0.94f -> (1f - t) / 0.06f
            else -> 1f
        }
        val phase = ((x - startX) / wavePx) * (2f * PI.toFloat())
        val y = centerY + sin(phase) * ampPx * envelope
        if (i == 0) fullPath.moveTo(x, y) else fullPath.lineTo(x, y)
    }

    val measure = PathMeasure()
    measure.setPath(fullPath, false)
    val length = measure.length
    if (length <= 0f) return

    val partial = Path()
    measure.getSegment(
        startDistance = 0f,
        stopDistance = (length * progress.coerceIn(0f, 1f)),
        destination = partial,
        startWithMoveTo = true,
    )

    drawPath(
        path = partial,
        color = color,
        style = Stroke(
            width = strokeWidth.toPx(),
            cap = StrokeCap.Round,
            join = StrokeJoin.Round,
        ),
    )
}

private fun computeCenterScrollTarget(
    itemCoords: LayoutCoordinates,
    scrollState: ScrollState,
): Int? {
    // Walk up the parent chain to find the scrollable container (whose child height > viewport height
    // by roughly scrollState.maxValue).
    var cursor: LayoutCoordinates? = itemCoords.parentLayoutCoordinates
    var viewportCoords: LayoutCoordinates? = null
    while (cursor != null) {
        val parent = cursor.parentLayoutCoordinates
        if (parent != null) {
            val heightDiff = cursor.size.height - parent.size.height
            if (scrollState.maxValue > 0 && kotlin.math.abs(heightDiff - scrollState.maxValue) <= 64) {
                viewportCoords = parent
                break
            }
        }
        viewportCoords = cursor
        cursor = parent
    }
    val viewport = viewportCoords ?: return null
    if (!viewport.isAttached || !itemCoords.isAttached) return null

    val itemPosInViewport = viewport.localPositionOf(itemCoords, Offset.Zero)
    val itemTopInContent = scrollState.value + itemPosInViewport.y
    val viewportHeight = viewport.size.height.toFloat()
    val itemHeight = itemCoords.size.height.toFloat()
    val centered = (itemTopInContent - (viewportHeight - itemHeight) / 2f).roundToInt()
    return centered.coerceIn(0, scrollState.maxValue)
}
