package it.attendance100.mybicocca.ui.component.career

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.model.career.shortName
import it.attendance100.mybicocca.ui.component.input.SegmentedSwitch

/** Test tags of [CareerSwitch]. */
object CareerSwitchTestTags {
    const val ROOT = "career_switch"
    fun segment(id: CareerId) = "career_switch_${id.value}"
}

/**
 * The career control at the foot of a career-dependent sheet: one segment per career, the open
 * ones first, each labelled with the career's short name over "Attiva" or "Inattiva". A segment
 * that is not in view carries a dot with the number of things that career has to do ([todo]), so
 * switching away never hides a deadline. Up to three careers share the width (with tap, slide, and
 * fling via [SegmentedSwitch]); from four the row scrolls, keeping the one in view on screen.
 * Renders nothing for a single career, since there is nothing to switch between.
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
    val scheme = MaterialTheme.colorScheme
    val selectedCareer = careers.firstOrNull { it.id == selected } ?: careers.first()

    SegmentedSwitch(
        options = careers,
        selected = selectedCareer,
        onSelected = { career -> if (career.id != selected) onSelect(career.id) },
        modifier = modifier.testTag(CareerSwitchTestTags.ROOT),
        containerColor = scheme.surfaceContainerHigh,
        height = SwitchHeight,
        maxSharedSegments = MAX_SHARED_SEGMENTS,
        position = position,
        segmentRole = Role.Tab,
        segmentModifier = { career, _ -> Modifier.testTag(CareerSwitchTestTags.segment(career.id)) },
    ) { career, isSelected ->
        val open = career.status.isOpen
        val name = names[career.id] ?: career.shortName()
        val state = stringResource(if (open) R.string.career_state_active else R.string.career_state_inactive)
        val count = if (isSelected) 0 else todo[career.id] ?: 0
        val todoLabel = if (count > 0) pluralStringResource(R.plurals.career_switch_todo, count, count) else null
        val color = when {
            isSelected -> scheme.onPrimaryContainer
            open -> scheme.onSurface
            else -> scheme.onSurfaceVariant
        }

        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier
                .padding(horizontal = 12.dp)
                .semantics { contentDescription = listOfNotNull(name, state, todoLabel).joinToString(", ") },
        ) {
            Text(
                text = name,
                style = MaterialTheme.typography.labelLarge,
                fontWeight = if (open || isSelected) FontWeight.SemiBold else FontWeight.Medium,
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
        if (count > 0) TodoDot(count = count, modifier = Modifier.align(Alignment.TopEnd))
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

private const val MAX_SHARED_SEGMENTS = 3
private val SwitchHeight = 60.dp
