package it.attendance100.mybicocca.ui.screen.elearning.component

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonColors
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.material3.ToggleButtonShapes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilter
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilterOptions
import it.attendance100.mybicocca.ui.screen.elearning.ElearningTestTags
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

private val ButtonHeight = 44.dp
private val TwoLineButtonHeight = 56.dp
private val SegmentSpacing = 2.dp
private val OuterCornerRadius = 24.dp
private val InnerCornerRadius = 6.dp

/**
 * Course-home filter bar: a horizontally scrollable connected toggle group with "Tutti",
 * "Preferiti", one segment per year of course of each career with courses (two lines: "2° anno"
 * over "Informatica L", the career left out when only one career has courses), one per external
 * calendar with courses, and "Altri corsi" for the courses no career or external calendar claims.
 * Segments share an outer pill silhouette (large corners on the group's ends, tight corners
 * between neighbours) and exactly one is always checked; the checked segment fills with the brand
 * colour (its container in dark mode) and gains a leading check glyph.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun HomeFilterBar(
    selected: CourseFilter,
    options: CourseFilterOptions,
    onSelect: (CourseFilter) -> Unit,
    modifier: Modifier = Modifier,
) {
    val all = stringResource(R.string.elearning_filter_all)
    val favourites = stringResource(R.string.elearning_filter_favourites)
    val others = stringResource(R.string.elearning_filter_others)
    val yearLabels = options.years.map { stringResource(R.string.elearning_filter_year, it.year) }
    val namesCareer = options.years.map { it.careerName }.distinct().size > 1
    val chips = remember(options, all, favourites, others, yearLabels, namesCareer) {
        buildList {
            add(FilterOption(CourseFilter.All, all))
            add(FilterOption(CourseFilter.Favourites, favourites))
            options.years.zip(yearLabels).forEach { (chip, label) ->
                add(FilterOption(chip.filter, label, chip.careerName.takeIf { namesCareer && it.isNotBlank() }))
            }
            options.externalCalendars.forEach { add(FilterOption(it.filter, it.name)) }
            if (options.others) add(FilterOption(CourseFilter.Others, others))
        }
    }

    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val colors = ToggleButtonDefaults.toggleButtonColors(
        containerColor = scheme.surfaceContainerHigh,
        contentColor = scheme.onSurface,
        checkedContainerColor = if (dark) scheme.primaryContainer else scheme.primary,
        checkedContentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
    )

    val scrollState = rememberScrollState()
    val haptic = rememberHapticManager()

    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(top = 12.dp, bottom = 10.dp)
            .horizontalScroll(scrollState)
            .padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(SegmentSpacing),
    ) {
        chips.forEachIndexed { index, opt ->
            FilterToggle(
                option = opt,
                active = opt.value == selected,
                shapes = shapesForIndex(index, chips.size),
                colors = colors,
                height = if (chips.any { it.secondary != null }) TwoLineButtonHeight else ButtonHeight,
                onCheck = {
                    haptic.tap()
                    onSelect(opt.value)
                },
                modifier = Modifier.testTag(ElearningTestTags.filterOption(opt.value.tagKey())),
            )
        }
    }
}

/** Stable per-option key for the filter toggle's testTag, e.g. "all", "year:700001:2", "calendar:abc". */
fun CourseFilter.tagKey(): String = when (this) {
    CourseFilter.All -> "all"
    CourseFilter.Favourites -> "favourites"
    CourseFilter.Others -> "others"
    is CourseFilter.ByYear -> "year:${careerId?.value}:$year"
    is CourseFilter.ByExternalCalendar -> "calendar:$calendarId"
}

private data class FilterOption(val value: CourseFilter, val label: String, val secondary: String? = null)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
private fun shapesForIndex(index: Int, count: Int): ToggleButtonShapes {
    val leadingOuter = index == 0
    val trailingOuter = index == count - 1
    val shape: Shape = RoundedCornerShape(
        topStart = if (leadingOuter) OuterCornerRadius else InnerCornerRadius,
        bottomStart = if (leadingOuter) OuterCornerRadius else InnerCornerRadius,
        topEnd = if (trailingOuter) OuterCornerRadius else InnerCornerRadius,
        bottomEnd = if (trailingOuter) OuterCornerRadius else InnerCornerRadius,
    )
    return ToggleButtonShapes(shape = shape, pressedShape = shape, checkedShape = shape)
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun FilterToggle(
    option: FilterOption,
    active: Boolean,
    shapes: ToggleButtonShapes,
    colors: ToggleButtonColors,
    height: Dp,
    onCheck: () -> Unit,
    modifier: Modifier = Modifier,
) {
    ToggleButton(
        checked = active,
        onCheckedChange = { if (it) onCheck() },
        modifier = modifier.height(height),
        shapes = shapes,
        colors = colors,
        contentPadding = PaddingValues(horizontal = 20.dp),
    ) {
        if (active) {
            Icon(
                imageVector = Icons.Rounded.Check,
                contentDescription = null,
                modifier = Modifier.size(14.dp),
            )
            Spacer(Modifier.width(6.dp))
        }
        Column(horizontalAlignment = Alignment.Start) {
            Text(
                text = option.label,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 0.1.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (option.secondary != null) {
                Text(
                    text = option.secondary,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                    letterSpacing = 0.1.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.alpha(0.8f),
                )
            }
        }
    }
}
