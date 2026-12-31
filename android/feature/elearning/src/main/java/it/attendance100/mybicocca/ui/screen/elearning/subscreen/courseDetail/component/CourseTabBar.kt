package it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.component

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import it.attendance100.mybicocca.core.resources.R
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ColorProducer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail.state.CourseTab
import it.attendance100.mybicocca.ui.theme.accentText
import kotlin.math.abs

/**
 * The bar's resting top padding. It stays constant in layout; at full pin the scaffold slides
 * exactly this much under the global bar, rather than the bar animating its padding away,
 * which would remeasure the bar — and through it the pager — on every frame of the morph.
 */
val CourseTabBarBreathingRoom = 14.dp

/**
 * Tab strip that morphs with [pinProgress]: at 0 it is a row of full-width filled pills (each
 * cell weighted by its label so nothing truncates on narrow screens); at 1 the selection has
 * melted into an M3-expressive indicator under the active label.
 *
 * Every selection visual — the resting pills, the moving selection, the label tints — derives
 * from the pager's continuous position and the pin progress, and is evaluated in the draw
 * phase: swipes and the collapse morph redraw the bar without recomposing or remeasuring it.
 * [pinProgress] is folded into cached draw-phase lambdas, so callers must pass a lambda whose
 * identity is stable across recompositions. Cell geometry depends only on the bar's size and
 * is resolved once per measure, not on every swipe frame, and selection semantics key off the
 * settled page, which changes once per landed page, so nothing recomposes mid-swipe.
 *
 * The selection is drawn after the resting pills, so it glides over them rather than vanishing
 * underneath a neighbour cell mid-swipe, and the labels tint by how much the selection covers
 * them, so colors track the finger rather than flipping on a timer at the midpoint.
 */
@Composable
fun CourseTabBar(
    pagerState: PagerState,
    onSelect: (CourseTab) -> Unit,
    modifier: Modifier = Modifier,
    pinProgress: () -> Float = { 0f },
) {
    val scheme = MaterialTheme.colorScheme
    val tabs = CourseTab.entries
    val labels = tabs.map { stringResource(tabLabelRes(it)) }
    val weights = labels.map { it.length + 4f }

    val restingColor = scheme.surfaceContainerHigh
    val selectionColor = scheme.primary
    val inactiveLabel = scheme.onSurfaceVariant
    val activeLabelOnPill = scheme.onPrimary
    val activeLabelPinned = scheme.accentText()

    val typography = MaterialTheme.typography
    val labelStyle = remember(typography) {
        typography.labelLarge.copy(fontWeight = FontWeight.SemiBold)
    }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(scheme.surfaceContainer)
            .padding(horizontal = 16.dp)
            .padding(top = CourseTabBarBreathingRoom, bottom = 8.dp)
            .drawWithCache {
                val spacingPx = CellSpacing.toPx()
                val weightSum = weights.sum()
                val available = size.width - spacingPx * (tabs.size - 1)
                val widths = FloatArray(tabs.size)
                val lefts = FloatArray(tabs.size)
                var x = 0f
                for (i in tabs.indices) {
                    widths[i] = available * weights[i] / weightSum
                    lefts[i] = x
                    x += widths[i] + spacingPx
                }
                val indicatorHeightPx = IndicatorHeight.toPx()
                onDrawBehind {
                    val p = pinProgress().coerceIn(0f, 1f)
                    if (p < 1f) {
                        val restAlpha = 1f - p
                        for (i in tabs.indices) {
                            drawRoundRect(
                                color = restingColor,
                                topLeft = Offset(lefts[i], 0f),
                                size = Size(widths[i], size.height),
                                cornerRadius = CornerRadius(size.height / 2f),
                                alpha = restAlpha,
                            )
                        }
                    }

                    val position = (pagerState.currentPage + pagerState.currentPageOffsetFraction)
                        .coerceIn(0f, (tabs.size - 1).toFloat())
                    val from = position.toInt().coerceAtMost(tabs.size - 2)
                    val fraction = position - from
                    val cellLeft = lerp(lefts[from], lefts[from + 1], fraction)
                    val cellWidth = lerp(widths[from], widths[from + 1], fraction)

                    val indicatorWidth = cellWidth * IndicatorWidthFraction
                    val left = lerp(cellLeft, cellLeft + (cellWidth - indicatorWidth) / 2f, p)
                    val top = lerp(0f, size.height - indicatorHeightPx, p)
                    val width = lerp(cellWidth, indicatorWidth, p)
                    val height = lerp(size.height, indicatorHeightPx, p)
                    drawRoundRect(
                        color = lerp(selectionColor, activeLabelPinned, p),
                        topLeft = Offset(left, top),
                        size = Size(width, height),
                        cornerRadius = CornerRadius(lerp(size.height / 2f, height / 2f, p)),
                    )
                }
            },
        horizontalArrangement = Arrangement.spacedBy(CellSpacing),
    ) {
        tabs.forEachIndexed { index, tab ->
            val selected = pagerState.settledPage == index
            val labelColor = remember(
                pagerState, pinProgress, inactiveLabel, activeLabelOnPill, activeLabelPinned,
            ) {
                ColorProducer {
                    val p = pinProgress().coerceIn(0f, 1f)
                    val position = pagerState.currentPage + pagerState.currentPageOffsetFraction
                    val coverage = (1f - abs(position - index)).coerceIn(0f, 1f)
                    lerp(inactiveLabel, lerp(activeLabelOnPill, activeLabelPinned, p), coverage)
                }
            }
            Box(
                modifier = Modifier
                    .weight(weights[index])
                    .clip(CellShape)
                    .selectable(selected = selected, role = Role.Tab) { onSelect(tab) }
                    .padding(vertical = 10.dp),
                contentAlignment = Alignment.Center,
            ) {
                BasicText(
                    text = labels[index],
                    style = labelStyle,
                    color = labelColor,
                    maxLines = 1,
                    softWrap = false,
                )
            }
        }
    }
}

/**
 * Resource id for a tab's caption. The label is resolved once in the composable so its length
 * can also drive the proportional cell width — long captions like "Contenuti" keep their share.
 */
private fun tabLabelRes(tab: CourseTab): Int = when (tab) {
    CourseTab.Syllabus -> R.string.elearning_course_tab_overview
    CourseTab.Content -> R.string.elearning_course_tab_content
    CourseTab.Quiz -> R.string.elearning_course_tab_quiz
    CourseTab.Assignments -> R.string.elearning_course_tab_assignments
    CourseTab.Forum -> R.string.elearning_course_tab_forum
}

private val CellShape = RoundedCornerShape(999.dp)
private val CellSpacing = 6.dp
private val IndicatorHeight = 4.dp
private const val IndicatorWidthFraction = 0.6f
