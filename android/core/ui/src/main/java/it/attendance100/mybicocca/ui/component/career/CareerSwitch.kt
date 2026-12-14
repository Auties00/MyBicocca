package it.attendance100.mybicocca.ui.component.career

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.model.career.shortName
import kotlin.math.roundToInt

/** Test tags of [CareerSwitch]. */
object CareerSwitchTestTags {
    const val ROOT = "career_switch"
    fun segment(id: CareerId) = "career_switch_${id.value}"
}

/**
 * The career control at the foot of a career-dependent sheet: one segment per career, the open
 * ones first, each labelled with the career's short name over "Attiva" or "Inattiva". A segment
 * that is not in view carries a dot with the number of things that career has to do ([todo]), so
 * switching away never hides a deadline. Up to three careers share the width; from four the row
 * scrolls, keeping the one in view on screen. Renders nothing for a single career, since there is
 * nothing to switch between.
 */
@Composable
fun CareerSwitch(
    view: CareerInView,
    onSelect: (CareerId) -> Unit,
    modifier: Modifier = Modifier,
    todo: Map<CareerId, Int> = emptyMap(),
) = CareerSwitch(view.careers, view.id, view.names, onSelect, modifier, todo)

/** [CareerSwitch] over a [CareerPager]: the thumb follows the pager as it is swiped. */
@Composable
fun CareerSwitch(
    state: CareerPagerState,
    modifier: Modifier = Modifier,
    todo: Map<CareerId, Int> = emptyMap(),
) = CareerSwitch(
    careers = state.view.careers,
    selected = state.targetId,
    names = state.view.names,
    onSelect = state::select,
    modifier = modifier,
    todo = todo,
    position = { state.position },
)

/**
 * [CareerSwitch] over [careers] as listed, with [selected] in view and [names] as labels. With
 * [position] (in segments) the thumb sits there instead of animating to [selected].
 */
@Composable
fun CareerSwitch(
    careers: List<Career>,
    selected: CareerId,
    names: Map<CareerId, String>,
    onSelect: (CareerId) -> Unit,
    modifier: Modifier = Modifier,
    todo: Map<CareerId, Int> = emptyMap(),
    position: (() -> Float)? = null,
) {
    if (careers.size <= 1) return
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val selectedIndex = careers.indexOfFirst { it.id == selected }.coerceAtLeast(0)
    val shape = RoundedCornerShape(100.dp)

    BoxWithConstraints(
        modifier = modifier
            .fillMaxWidth()
            .testTag(CareerSwitchTestTags.ROOT),
    ) {
        val scrolls = careers.size > MAX_SHARED_SEGMENTS
        val innerWidth = maxWidth - 10.dp
        val segmentWidth = if (scrolls) ScrollingSegmentWidth else innerWidth / careers.size
        val density = LocalDensity.current
        val segmentPx = with(density) { segmentWidth.toPx() }
        val thumb = remember { Animatable(selectedIndex * segmentPx) }
        LaunchedEffect(selectedIndex, segmentPx) { thumb.animateTo(selectedIndex * segmentPx, tween(300)) }
        val scroll = rememberScrollState()
        if (scrolls) {
            LaunchedEffect(selectedIndex, segmentPx) { scroll.keepInView(selectedIndex, segmentPx, with(density) { innerWidth.toPx() }) }
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(SwitchHeight)
                .clip(shape)
                .background(scheme.surfaceContainerHigh)
                .border(1.dp, scheme.outline.copy(alpha = 0.5f), shape)
                .padding(5.dp)
                .then(if (scrolls) Modifier.fadingEnd(scroll) else Modifier),
        ) {
            Box(
                modifier = Modifier
                    .then(if (scrolls) Modifier.horizontalScroll(scroll) else Modifier)
                    .fillMaxHeight(),
            ) {
                Box(
                    modifier = Modifier
                        .offset {
                            val x = if (position != null) position() * segmentPx else thumb.value
                            IntOffset(x.roundToInt(), 0)
                        }
                        .width(segmentWidth)
                        .fillMaxHeight()
                        .clip(shape)
                        .background(scheme.primaryContainer),
                )
                Row(Modifier.fillMaxHeight().selectableGroup()) {
                    careers.forEach { career ->
                        val current = career.id == selected
                        Segment(
                            career = career,
                            name = names[career.id] ?: career.shortName(),
                            selected = current,
                            todo = if (current) 0 else todo[career.id] ?: 0,
                            onClick = {
                                if (!current) {
                                    haptic.tap()
                                    onSelect(career.id)
                                }
                            },
                            modifier = Modifier.width(segmentWidth),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Segment(
    career: Career,
    name: String,
    selected: Boolean,
    todo: Int,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val open = career.status.isOpen
    val state = stringResource(if (open) R.string.career_state_active else R.string.career_state_inactive)
    val todoLabel = if (todo > 0) pluralStringResource(R.plurals.career_switch_todo, todo, todo) else null
    val color = when {
        selected -> scheme.onPrimaryContainer
        open -> scheme.onSurface
        else -> scheme.onSurfaceVariant
    }
    Box(
        modifier = modifier
            .fillMaxHeight()
            .clip(RoundedCornerShape(100.dp))
            .selectable(selected = selected, role = Role.Tab, onClick = onClick)
            .semantics { contentDescription = listOfNotNull(name, state, todoLabel).joinToString(", ") }
            .testTag(CareerSwitchTestTags.segment(career.id)),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(horizontal = 12.dp),
        ) {
            Text(
                text = name,
                style = MaterialTheme.typography.labelLarge,
                fontWeight = if (open || selected) FontWeight.SemiBold else FontWeight.Medium,
                color = color,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = state,
                style = MaterialTheme.typography.labelSmall,
                color = color.copy(alpha = 0.8f),
                maxLines = 1,
            )
        }
        if (todo > 0) TodoDot(count = todo, modifier = Modifier.align(Alignment.TopEnd))
    }
}

/** The R8 count: a small brand pill in the segment's corner. */
@Composable
private fun TodoDot(count: Int, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Box(
        modifier = modifier
            .padding(top = 3.dp, end = 8.dp)
            .defaultMinSize(minWidth = 16.dp)
            .height(16.dp)
            .clip(CircleShape)
            .background(scheme.primary)
            .padding(horizontal = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = if (count > 9) "9+" else count.toString(),
            color = scheme.onPrimary,
            fontSize = 10.sp,
            lineHeight = 10.sp,
            fontWeight = FontWeight.Bold,
        )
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

private const val MAX_SHARED_SEGMENTS = 3
private val ScrollingSegmentWidth = 132.dp
private val SwitchHeight = 60.dp
