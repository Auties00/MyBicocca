package it.attendance100.mybicocca.ui.screen.elearning.component

import android.content.res.Configuration
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenuGroup
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.DropdownMenuPopup
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonColors
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.material3.ToggleButtonShapes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilter
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilterOptions
import it.attendance100.mybicocca.domain.model.elearning.course.CourseYearChip
import it.attendance100.mybicocca.ui.screen.elearning.ElearningTestTags
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

private val ButtonHeight = 44.dp
private val SegmentSpacing = 2.dp
private val CareerPickerGap = 8.dp
private val OuterCornerRadius = 24.dp
private val InnerCornerRadius = 6.dp

/**
 * Course-home filter bar: a slim single-line horizontally scrollable M3 Expressive connected
 * toggle group with "Tutti", "Preferiti", one segment per year of course, one per external
 * calendar with courses, and "Altri corsi".
 *
 * When courses span multiple careers, a leading M3 Expressive career picker pill scopes which
 * career's year segments are shown in the connected group, keeping the whole bar single-line
 * (`44.dp`) and preventing horizontal sprawl.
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

    val careerIds = remember(options.years) { options.years.map { it.careerId }.distinct() }
    val careers = careerIds.mapIndexed { index, id ->
        val name = options.years.first { it.careerId == id }.careerName
        id to name.ifBlank { stringResource(R.string.elearning_filter_career_unnamed, index + 1) }
    }
    val hasMultipleCareers = careers.size > 1

    // Not keyed on the chips, so hiding a course does not undo the student's pick.
    var pickedCareerId by remember { mutableStateOf<CareerId?>(null) }
    LaunchedEffect(selected) {
        (selected as? CourseFilter.ByYear)?.careerId?.let { pickedCareerId = it }
    }
    val activeCareerId = pickedCareerId?.takeIf { it in careerIds }
        ?: (selected as? CourseFilter.ByYear)?.careerId?.takeIf { it in careerIds }
        ?: options.newestOpenCareer?.takeIf { it in careerIds }
        ?: careerIds.firstOrNull()

    val visibleYears = remember(options.years, hasMultipleCareers, activeCareerId) {
        if (hasMultipleCareers && activeCareerId != null) {
            options.years.filter { it.careerId == activeCareerId }
        } else {
            options.years
        }
    }
    val yearLabels = visibleYears.map { stringResource(R.string.elearning_filter_year, it.year) }

    val chips = remember(options, visibleYears, all, favourites, others, yearLabels) {
        buildList {
            add(FilterOption(CourseFilter.All, all))
            add(FilterOption(CourseFilter.Favourites, favourites))
            visibleYears.zip(yearLabels).forEach { (chip, label) ->
                add(FilterOption(chip.filter, label))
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
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (hasMultipleCareers && activeCareerId != null) {
            val activeName = careers.firstOrNull { it.first == activeCareerId }?.second ?: careers.first().second
            CareerPickerPill(
                careers = careers,
                selectedCareerId = activeCareerId,
                selectedCareerName = activeName,
                yearFilterActive = selected is CourseFilter.ByYear,
                onSelectCareer = { chosenId ->
                    pickedCareerId = chosenId
                    if (selected is CourseFilter.ByYear) {
                        val careerYears = options.years.filter { it.careerId == chosenId }
                        val target = careerYears.firstOrNull { it.year == selected.year }
                            ?: careerYears.firstOrNull()
                        if (target != null) onSelect(target.filter)
                    }
                },
            )
            Spacer(Modifier.width(CareerPickerGap))
        }

        Row(horizontalArrangement = Arrangement.spacedBy(SegmentSpacing)) {
            chips.forEachIndexed { index, opt ->
                FilterToggle(
                    option = opt,
                    active = opt.value == selected,
                    shapes = shapesForIndex(index, chips.size),
                    colors = colors,
                    onCheck = {
                        haptic.tap()
                        onSelect(opt.value)
                    },
                    modifier = Modifier.testTag(ElearningTestTags.filterOption(opt.value.tagKey())),
                )
            }
        }
    }
}

/**
 * Leading M3 Expressive dropdown pill shown when courses span 2+ careers, scoping which career's
 * year chips appear in the connected filter group.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CareerPickerPill(
    careers: List<Pair<CareerId, String>>,
    selectedCareerId: CareerId,
    selectedCareerName: String,
    yearFilterActive: Boolean,
    onSelectCareer: (CareerId) -> Unit,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    // In dark the selected chip is already primaryContainer, so the pill takes a softer tint of it.
    val activeContainer = if (LocalDarkTheme.current) {
        scheme.primaryContainer.copy(alpha = 0.5f).compositeOver(scheme.surfaceContainerHighest)
    } else {
        scheme.primaryContainer
    }
    var expanded by remember { mutableStateOf(false) }
    val arrowRotation by animateFloatAsState(
        targetValue = if (expanded) 180f else 0f,
        animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(),
        label = "career_picker_arrow",
    )

    Box {
        FilledTonalButton(
            onClick = {
                haptic.tap()
                expanded = true
            },
            shapes = ButtonDefaults.shapes(),
            colors = ButtonDefaults.filledTonalButtonColors(
                containerColor = if (yearFilterActive) activeContainer else scheme.surfaceContainerHighest,
                contentColor = if (yearFilterActive) scheme.onPrimaryContainer else scheme.onSurface,
            ),
            contentPadding = PaddingValues(start = 16.dp, end = 12.dp),
            modifier = Modifier
                .height(ButtonHeight)
                .semantics { role = Role.DropdownList },
        ) {
            Text(
                text = selectedCareerName,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 0.1.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.width(4.dp))
            Icon(
                imageVector = Icons.Outlined.KeyboardArrowDown,
                contentDescription = null,
                modifier = Modifier
                    .size(18.dp)
                    .rotate(arrowRotation),
            )
        }

        DropdownMenuPopup(expanded = expanded, onDismissRequest = { expanded = false }) {
            DropdownMenuGroup(shapes = MenuDefaults.groupShape(0, 1)) {
                careers.forEachIndexed { index, (careerId, careerName) ->
                    val isSelected = careerId == selectedCareerId
                    DropdownMenuItem(
                        selected = isSelected,
                        onClick = {
                            haptic.tap()
                            expanded = false
                            if (!isSelected) onSelectCareer(careerId)
                        },
                        text = { Text(careerName) },
                        shapes = MenuDefaults.itemShape(index, careers.size),
                        leadingIcon = if (isSelected) {
                            { Icon(Icons.Outlined.Check, contentDescription = null) }
                        } else {
                            null
                        },
                    )
                }
            }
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

private data class FilterOption(val value: CourseFilter, val label: String)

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
    onCheck: () -> Unit,
    modifier: Modifier = Modifier,
) {
    ToggleButton(
        checked = active,
        onCheckedChange = { if (it) onCheck() },
        modifier = modifier.height(ButtonHeight),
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
        Text(
            text = option.label,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = 0.1.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

private val PreviewYears = listOf(
    CourseYearChip(CareerId(1), 1, "Matematica L"),
    CourseYearChip(CareerId(2), 3, "Informatica L"),
)

@Preview(name = "Year selected", showBackground = true)
@Preview(name = "Year selected, dark", showBackground = true, uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun HomeFilterBarYearPreview() {
    HomeFilterBarPreview(selected = PreviewYears.first().filter)
}

@Preview(name = "All selected", showBackground = true)
@Preview(name = "All selected, dark", showBackground = true, uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun HomeFilterBarAllPreview() {
    HomeFilterBarPreview(selected = CourseFilter.All)
}

@Composable
private fun HomeFilterBarPreview(selected: CourseFilter) {
    val dark = (LocalConfiguration.current.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    BicoccaTheme(dark = dark) {
        HomeFilterBar(selected = selected, options = CourseFilterOptions(years = PreviewYears), onSelect = {})
    }
}
