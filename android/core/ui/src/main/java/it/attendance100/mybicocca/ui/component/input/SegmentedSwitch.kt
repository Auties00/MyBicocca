package it.attendance100.mybicocca.ui.component.input

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationSpec
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected as semanticsSelected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.abs
import kotlin.math.roundToInt

private val FlingVelocityThreshold = 450.dp
private val DefaultScrollingSegmentWidth = 132.dp
private const val PagerCatchUpTimeoutMs = 600L

/**
 * Shared tap / drag / fling thumb physics for segmented controls ([SegmentedSwitch] and custom
 * segmented bars such as the calendar view switcher).
 *
 * - **Drag**: follows the finger in real time, ticking haptics and invoking selection as soon as
 *   a segment boundary is crossed.
 * - **Fling**: a quick horizontal flick (`>= 450.dp/s`) that hasn't already crossed into another
 *   segment steps ±1 in the flick direction, so 2-segment (and 3-segment) switches respond to a
 *   brief flick without having to drag past the midpoint.
 * - **External pager tracking**: when [externalPosition] is provided and the user is not actively
 *   dragging the switch itself, [thumbOffsetPx] reads `externalPosition() * segmentWidthPx` so a
 *   linked `HorizontalPager` / `CareerPager` moves the thumb continuously.
 */
@Stable
class SegmentedThumbController internal constructor(
    private val segmentWidthPx: Float,
    private val count: Int,
    private val externalPosition: (() -> Float)?,
    internal val offsetAnimatable: Animatable<Float, *>,
    internal val isDraggingProvider: () -> Boolean,
    val dragModifier: Modifier,
) {
    /** Current horizontal pixel offset of the sliding selection thumb. */
    fun thumbOffsetPx(): Float {
        if (isDraggingProvider()) return offsetAnimatable.value
        val external = externalPosition
        if (external != null) {
            val maxPos = (count - 1).coerceAtLeast(0).toFloat()
            return external().coerceIn(0f, maxPos) * segmentWidthPx
        }
        return offsetAnimatable.value
    }

    /** Current thumb position expressed in segment indices (`0f..(count - 1)`). */
    fun thumbFraction(): Float =
        if (segmentWidthPx > 0f) thumbOffsetPx() / segmentWidthPx else 0f
}

/**
 * Creates and remembers a [SegmentedThumbController] for a segmented control with [count] equal
 * slots of [segmentWidthPx] each.
 */
@Composable
fun rememberSegmentedThumbController(
    selectedIndex: Int,
    count: Int,
    segmentWidthPx: Float,
    onSelectIndex: (Int) -> Unit,
    externalPosition: (() -> Float)? = null,
    animationSpec: AnimationSpec<Float> = tween(300),
    dragEnabled: Boolean = true,
    canInteract: () -> Boolean = { true },
): SegmentedThumbController {
    val coroutineScope = rememberCoroutineScope()
    val haptic = rememberHapticManager()
    val density = LocalDensity.current
    val flingThresholdPx = with(density) { FlingVelocityThreshold.toPx() }

    val clampedSelected = selectedIndex.coerceIn(0, (count - 1).coerceAtLeast(0))
    val currentSelectedIndex by rememberUpdatedState(clampedSelected)
    val currentOnSelectIndex by rememberUpdatedState(onSelectIndex)
    val currentExternalPosition by rememberUpdatedState(externalPosition)
    val currentDragEnabled by rememberUpdatedState(dragEnabled)
    val currentCanInteract by rememberUpdatedState(canInteract)

    val offsetAnimatable = remember { Animatable(clampedSelected * segmentWidthPx) }
    var rawDragX by remember { mutableFloatStateOf(clampedSelected * segmentWidthPx) }
    var dragStartIndex by remember { mutableIntStateOf(clampedSelected) }
    var currentDragIndex by remember { mutableIntStateOf(clampedSelected) }
    var isDragging by remember { mutableStateOf(false) }
    var dragGeneration by remember { mutableIntStateOf(0) }

    // If input gets disabled mid-drag (e.g. crossing a boundary triggered a cooldown), release the
    // drag on the segment just chosen: the host may apply it later, and the selection effect below
    // follows once it does.
    LaunchedEffect(dragEnabled) {
        if (!dragEnabled && isDragging) {
            isDragging = false
            offsetAnimatable.animateTo(currentDragIndex * segmentWidthPx, tween(200))
        }
    }

    LaunchedEffect(clampedSelected, segmentWidthPx) {
        if (!isDragging) {
            offsetAnimatable.animateTo(clampedSelected * segmentWidthPx, animationSpec)
        }
    }

    val maxOffsetPx = segmentWidthPx * (count - 1).coerceAtLeast(0)

    val dragModifier = Modifier.pointerInput(segmentWidthPx, count) {
        if (count <= 1 || segmentWidthPx <= 0f) return@pointerInput
        val velocityTracker = VelocityTracker()
        detectHorizontalDragGestures(
            onDragStart = {
                if (!currentDragEnabled || !currentCanInteract()) return@detectHorizontalDragGestures
                velocityTracker.resetTracking()
                isDragging = true
                dragGeneration++
                val external = currentExternalPosition
                val startPx = if (external != null) {
                    external().coerceIn(0f, (count - 1).toFloat()) * segmentWidthPx
                } else {
                    offsetAnimatable.value
                }.coerceIn(0f, maxOffsetPx)
                rawDragX = startPx
                coroutineScope.launch { offsetAnimatable.snapTo(startPx) }
                val startIdx = (startPx / segmentWidthPx).roundToInt().coerceIn(0, count - 1)
                dragStartIndex = startIdx
                currentDragIndex = startIdx
            },
            onDragEnd = {
                if (!isDragging) return@detectHorizontalDragGestures
                val velocityX = velocityTracker.calculateVelocity().x
                val target = if (currentDragIndex == dragStartIndex && abs(velocityX) >= flingThresholdPx) {
                    val direction = if (velocityX > 0f) 1 else -1
                    (dragStartIndex + direction).coerceIn(0, count - 1)
                } else {
                    currentDragIndex
                }
                if (target != currentDragIndex) {
                    haptic.tap()
                }
                if (target != currentSelectedIndex) {
                    currentOnSelectIndex(target)
                }
                val generation = dragGeneration
                coroutineScope.launch {
                    offsetAnimatable.animateTo(target * segmentWidthPx, tween(200))
                    // A linked pager may still be scrolling: hold the thumb on the target until the
                    // pager catches up, so handing it back does not jump towards the old page.
                    val external = currentExternalPosition
                    if (external != null) {
                        withTimeoutOrNull(PagerCatchUpTimeoutMs) {
                            snapshotFlow { abs(external() - target) < 0.01f }.first { it }
                        }
                    }
                    if (generation != dragGeneration) return@launch
                    isDragging = false
                    // The host may refuse the change (e.g. throttled); if the selection hasn't
                    // followed by now, glide back to what is actually selected.
                    delay(250)
                    if (!isDragging && currentExternalPosition == null) {
                        val settledIdx = currentSelectedIndex
                        if (settledIdx != target) {
                            offsetAnimatable.animateTo(settledIdx * segmentWidthPx, tween(200))
                        }
                    }
                }
            },
            onDragCancel = {
                if (!isDragging) return@detectHorizontalDragGestures
                isDragging = false
                coroutineScope.launch {
                    offsetAnimatable.animateTo(currentSelectedIndex * segmentWidthPx, tween(200))
                }
            },
        ) { change, dragAmount ->
            if (!isDragging) return@detectHorizontalDragGestures
            if (!currentDragEnabled || !currentCanInteract()) {
                isDragging = false
                val target = currentDragIndex
                coroutineScope.launch {
                    offsetAnimatable.animateTo(target * segmentWidthPx, tween(200))
                }
                return@detectHorizontalDragGestures
            }
            change.consume()
            velocityTracker.addPosition(change.uptimeMillis, change.position)
            rawDragX = (rawDragX + dragAmount).coerceIn(0f, maxOffsetPx)
            coroutineScope.launch { offsetAnimatable.snapTo(rawDragX) }

            val newIndex = (rawDragX / segmentWidthPx).roundToInt().coerceIn(0, count - 1)
            if (newIndex != currentDragIndex) {
                currentDragIndex = newIndex
                haptic.tap()
                if (newIndex != currentSelectedIndex) {
                    currentOnSelectIndex(newIndex)
                }
                if (!currentDragEnabled || !currentCanInteract()) {
                    isDragging = false
                    coroutineScope.launch {
                        offsetAnimatable.animateTo(newIndex * segmentWidthPx, tween(200))
                    }
                }
            }
        }
    }

    return remember(segmentWidthPx, count, externalPosition, offsetAnimatable, dragModifier) {
        SegmentedThumbController(
            segmentWidthPx = segmentWidthPx,
            count = count,
            externalPosition = externalPosition,
            offsetAnimatable = offsetAnimatable,
            isDraggingProvider = { isDragging },
            dragModifier = dragModifier,
        )
    }
}

/**
 * Full-width pill switch over equal-width segments with a sliding selection thumb. Supports tap,
 * live horizontal drag (crossing into a new segment ticks haptics and fires [onSelected]
 * immediately), and quick horizontal flings (stepping ±1 without needing to pass the midpoint).
 * Selection is hoisted — when [selected] changes from outside a drag, the thumb animates over to
 * it (or tracks [position] continuously when paired with a pager).
 */
@Composable
fun <T> SegmentedSwitch(
    options: List<T>,
    selected: T,
    onSelected: (T) -> Unit,
    label: @Composable (T) -> String,
    modifier: Modifier = Modifier,
    borderColor: Color = Color.Unspecified,
    rippleEnabled: Boolean = true,
    enabled: Boolean = true,
    canInteract: () -> Boolean = { true },
    containerColor: Color = Color.Transparent,
    height: Dp = 56.dp,
    position: (() -> Float)? = null,
) {
    SegmentedSwitch(
        options = options,
        selected = selected,
        onSelected = onSelected,
        modifier = modifier,
        borderColor = borderColor,
        containerColor = containerColor,
        height = height,
        rippleEnabled = rippleEnabled,
        enabled = enabled,
        canInteract = canInteract,
        position = position,
    ) { option, isSelected ->
        Text(
            text = label(option),
            color = if (isSelected) {
                MaterialTheme.colorScheme.onPrimaryContainer
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center,
            maxLines = 1,
        )
    }
}

/**
 * Custom-content [SegmentedSwitch] supporting multi-line labels, badges, continuous pager
 * tracking ([position]), and horizontal scrolling with a trailing fade when [options] exceeds
 * [maxSharedSegments].
 */
@Composable
fun <T> SegmentedSwitch(
    options: List<T>,
    selected: T,
    onSelected: (T) -> Unit,
    modifier: Modifier = Modifier,
    borderColor: Color = Color.Unspecified,
    containerColor: Color = Color.Transparent,
    height: Dp = 56.dp,
    rippleEnabled: Boolean = true,
    enabled: Boolean = true,
    canInteract: () -> Boolean = { true },
    maxSharedSegments: Int = Int.MAX_VALUE,
    scrollingSegmentWidth: Dp = DefaultScrollingSegmentWidth,
    position: (() -> Float)? = null,
    segmentRole: Role? = null,
    segmentModifier: (option: T, selected: Boolean) -> Modifier = { _, _ -> Modifier },
    segmentContent: @Composable BoxScope.(option: T, selected: Boolean) -> Unit,
) {
    require(options.isNotEmpty()) { "SegmentedSwitch needs at least one option" }

    val cornerRadius = 100.dp
    val shape = RoundedCornerShape(cornerRadius)
    val haptic = rememberHapticManager()
    val currentSelected by rememberUpdatedState(selected)
    val currentOnSelected by rememberUpdatedState(onSelected)
    val currentCanInteract by rememberUpdatedState(canInteract)
    val resolvedBorder = if (borderColor == Color.Unspecified) {
        MaterialTheme.colorScheme.outline.copy(alpha = 0.5f)
    } else {
        borderColor
    }

    val selectedIndex = options.indexOf(selected).coerceAtLeast(0)
    val scrolls = options.size > maxSharedSegments
    val scroll = rememberScrollState()

    BoxWithConstraints(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .clip(shape)
            .background(containerColor)
            .border(1.dp, resolvedBorder, shape)
            .padding(5.dp)
            .then(if (scrolls) Modifier.fadingEnd(scroll) else Modifier),
    ) {
        val count = options.size
        val segmentWidth = if (scrolls) scrollingSegmentWidth else maxWidth / count
        val density = LocalDensity.current
        val segmentWidthPx = with(density) { segmentWidth.toPx() }

        if (scrolls) {
            LaunchedEffect(selectedIndex, segmentWidthPx) {
                scroll.keepInView(selectedIndex, segmentWidthPx, with(density) { maxWidth.toPx() })
            }
        }

        val controller = rememberSegmentedThumbController(
            selectedIndex = selectedIndex,
            count = count,
            segmentWidthPx = segmentWidthPx,
            onSelectIndex = { idx ->
                val option = options[idx]
                if (option != currentSelected) currentOnSelected(option)
            },
            externalPosition = position,
            dragEnabled = !scrolls && enabled,
            canInteract = canInteract,
        )

        Box(
            modifier = Modifier
                .then(if (scrolls) Modifier.horizontalScroll(scroll) else Modifier.fillMaxSize())
                .fillMaxHeight()
                .then(if (!scrolls) controller.dragModifier else Modifier),
        ) {
            Box(
                modifier = Modifier
                    .offset { IntOffset(controller.thumbOffsetPx().roundToInt(), 0) }
                    .width(segmentWidth)
                    .fillMaxHeight()
                    .clip(shape)
                    .background(MaterialTheme.colorScheme.primaryContainer),
            )

            Row(
                modifier = Modifier
                    .then(if (scrolls) Modifier.fillMaxHeight() else Modifier.fillMaxSize())
                    .selectableGroup(),
            ) {
                options.forEach { option ->
                    val isSelected = option == selected
                    val interactionSource = remember(option) { MutableInteractionSource() }
                    val itemWidthModifier = if (scrolls) Modifier.width(segmentWidth) else Modifier.weight(1f)
                    // Click and ripple are explicit (not Surface's onClick) so the ripple can be switched off.
                    Surface(
                        modifier = itemWidthModifier
                            .fillMaxHeight()
                            .clip(shape)
                            .clickable(
                                enabled = enabled,
                                interactionSource = interactionSource,
                                indication = if (rippleEnabled && enabled) ripple() else null,
                                role = segmentRole,
                                onClick = {
                                    if (!currentCanInteract()) return@clickable
                                    currentOnSelected(option)
                                    haptic.tap()
                                },
                            )
                            .semantics { semanticsSelected = isSelected }
                            .then(segmentModifier(option, isSelected)),
                        color = Color.Transparent,
                        shape = shape,
                    ) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier.fillMaxSize(),
                        ) {
                            segmentContent(option, isSelected)
                        }
                    }
                }
            }
        }
    }
}

/** Scrolls the least needed to show the segment at [index] whole, with a segment's margin. */
private suspend fun ScrollState.keepInView(index: Int, segmentPx: Float, viewportPx: Float) {
    val start = index * segmentPx
    val end = start + segmentPx
    val target = when {
        start < value -> (start - segmentPx / 2).coerceAtLeast(0f)
        end > value + viewportPx -> end - viewportPx + segmentPx / 2
        else -> return
    }
    animateScrollTo(target.roundToInt().coerceIn(0, maxValue))
}

/** Fades the row out at the end edge while there is more to scroll to. */
private fun Modifier.fadingEnd(scroll: ScrollState): Modifier = this
    .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
    .drawWithContent {
        drawContent()
        if (scroll.value < scroll.maxValue) {
            val fade = 28.dp.toPx()
            drawRect(
                brush = Brush.horizontalGradient(
                    colors = listOf(Color.Black, Color.Transparent),
                    startX = size.width - fade,
                    endX = size.width,
                ),
                blendMode = BlendMode.DstIn,
            )
        }
    }
