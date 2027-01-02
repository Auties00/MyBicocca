package it.attendance100.mybicocca.ui.screen.calendar.subscreen.followProgramme

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.repository.OfferedProgramme
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSelectionContent
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSplitPickerSheet
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.core.tween
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.addCourse.component.AddCourseSearchField
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.ext.italianTitleCase
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

object FollowProgrammeTestTags {
    const val ROOT = "follow_programme_root"
    const val SEARCH = "follow_programme_search"
    const val NAME = "follow_programme_name"
    const val CREATE = "follow_programme_create"
    fun year(year: Int) = "follow_programme_year_$year"
    fun programme(code: String) = "follow_programme_programme_$code"
}

/** Header of "Segui un corso di studi": the programme once picked, with how many of its courses are checked. */
@Composable
fun followProgrammeHeader(state: FollowProgrammeState?): SheetHeaderSpec {
    val programme = state?.programme
    return SheetHeaderSpec(
        title = stringResource(R.string.calendars_follow_programme),
        subtitle = if (programme == null) {
            stringResource(R.string.follow_programme_subtitle)
        } else {
            val count = state.selectedCount
            pluralStringResource(R.plurals.follow_programme_selected, count, count) + " · " + programme.name
        },
    )
}

/**
 * "Segui un corso di studi" ([SheetRoute.FollowProgramme]): an external calendar of another
 * programme's courses. First the academic year and the programme, searched by name or code among
 * the ones the public offer lists; then the programme's courses, checked and split as in "Gestisci
 * corsi", what the calendar shows (lessons, exam dates or both), and its name.
 */
@Composable
fun FollowProgrammePage(
    state: FollowProgrammeState?,
    actions: FollowProgrammeActions,
) {
    if (state == null) return
    Column(modifier = Modifier.fillMaxSize().testTag(FollowProgrammeTestTags.ROOT)) {
        if (state.programme == null) ProgrammeStep(state, actions) else CoursesStep(state, actions)
    }
}

class FollowProgrammeActions(
    val onYear: (Int) -> Unit,
    val onQuery: (String) -> Unit,
    val onRetryProgrammes: () -> Unit,
    val onPickProgramme: (OfferedProgramme) -> Unit,
    val onToggleCourse: (String) -> Unit,
    val onSplitChange: (String, SplitChoice) -> Unit,
    val onSplitsNeeded: (String) -> Unit,
    val onRetryCatalog: () -> Unit,
    val onLessons: (Boolean) -> Unit,
    val onExams: (Boolean) -> Unit,
    val onName: (String) -> Unit,
    val onCreate: () -> Unit,
)

/**
 * The programme picker, laid out like "Aggiungi corso": the search field on top, the academic
 * years under it, then the matching programmes or a message saying why there are none.
 */
@Composable
private fun ProgrammeStep(state: FollowProgrammeState, actions: FollowProgrammeActions) {
    val haptic = rememberHapticManager()
    Column(modifier = Modifier.fillSheetPage()) {
        AddCourseSearchField(
            query = state.query,
            placeholder = stringResource(R.string.follow_programme_search),
            onQueryChange = actions.onQuery,
            modifier = Modifier
                .padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 10.dp)
                .testTag(FollowProgrammeTestTags.SEARCH),
        )
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 10.dp),
        ) {
            state.years.forEach { year ->
                FilterChip(
                    selected = year == state.academicYear,
                    onClick = { haptic.tap(); actions.onYear(year) },
                    label = { Text("$year/${(year + 1) % 100}") },
                    modifier = Modifier.testTag(FollowProgrammeTestTags.year(year)),
                )
            }
        }
        val programmes = state.programmes
        val shown = when {
            state.programmesError != null && programmes == null -> ProgrammeListState.Failed
            programmes == null -> ProgrammeListState.Loading
            state.matching.isEmpty() -> ProgrammeListState.Empty
            else -> ProgrammeListState.Found
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
        ) {
            AnimatedContent(
                targetState = shown,
                transitionSpec = { fadeIn(tween(STATE_FADE_MS)) togetherWith fadeOut(tween(STATE_FADE_MS)) },
                label = "programmeList",
            ) { list ->
                when (list) {
                    ProgrammeListState.Failed -> ProgrammeMessage {
                        SheetMessage(
                            icon = Icons.Outlined.CloudOff,
                            title = stringResource(R.string.course_selection_search_error_title),
                            body = state.programmesError?.let { stringResource(it.friendlyMessage()) },
                            action = { RetryButton(onClick = actions.onRetryProgrammes) },
                        )
                    }
                    ProgrammeListState.Loading -> ProgrammeMessage {
                        SheetLoadingIndicator(label = stringResource(R.string.common_loading))
                    }
                    ProgrammeListState.Empty -> ProgrammeMessage {
                        SheetMessage(
                            icon = Icons.Outlined.SearchOff,
                            title = stringResource(R.string.follow_programme_no_programmes),
                        )
                    }
                    ProgrammeListState.Found -> {
                        val matching = state.matching
                        LazyColumn(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(horizontal = 16.dp)
                                .sheetScrollClip(),
                            contentPadding = PaddingValues(bottom = 24.dp),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            itemsIndexed(matching, key = { _, it -> it.code }) { index, programme ->
                                ProgrammeRow(
                                    programme = programme,
                                    first = index == 0,
                                    last = index == matching.lastIndex,
                                    onClick = { actions.onPickProgramme(programme) },
                                    modifier = Modifier.animateItem(),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

private enum class ProgrammeListState { Loading, Failed, Empty, Found }

@Composable
private fun ProgrammeMessage(content: @Composable () -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 8.dp),
        contentAlignment = Alignment.TopCenter,
    ) { content() }
}

/** A programme to follow: its name over its code and degree type, like a course in "Aggiungi corso". */
@Composable
private fun ProgrammeRow(
    programme: OfferedProgramme,
    first: Boolean,
    last: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    Surface(
        onClick = { haptic.tap(); onClick() },
        color = scheme.surfaceContainer,
        contentColor = scheme.onSurface,
        shape = segmentedShape(first, last),
        modifier = modifier
            .fillMaxWidth()
            .testTag(FollowProgrammeTestTags.programme(programme.code)),
    ) {
        Row(
            modifier = Modifier
                .heightIn(min = 64.dp)
                .padding(start = 16.dp, end = 14.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = italianTitleCase(programme.name),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = listOfNotNull(programme.code, programme.typeCode).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.width(12.dp))
            Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = scheme.onSurfaceVariant)
        }
    }
}

private const val STATE_FADE_MS = 220


@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CoursesStep(state: FollowProgrammeState, actions: FollowProgrammeActions) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val brandBg = if (dark) scheme.primaryContainer else scheme.primary
    val brandFg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    var pickingSplitOf by rememberSaveable { mutableStateOf<String?>(null) }
    val catalog = state.catalog
    Column(modifier = Modifier.fillMaxSize()) {
        CourseSelectionContent(
            loading = state.catalogLoading,
            error = state.catalogError,
            catalog = catalog,
            draft = state.draft,
            containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
            onToggle = actions.onToggleCourse,
            onPickSplit = {
                actions.onSplitsNeeded(it.activityCode)
                pickingSplitOf = it.activityCode
            },
            onRetry = actions.onRetryCatalog,
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            contentPadding = PaddingValues(bottom = 8.dp),
        )
        Column(modifier = Modifier.padding(horizontal = 16.dp)) {
            Spacer(Modifier.height(8.dp))
            ShowRow(stringResource(R.string.calendars_lessons), state.lessons, actions.onLessons, first = true, last = false)
            ShowRow(stringResource(R.string.calendars_exam_dates), state.exams, actions.onExams, first = false, last = true)
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = state.name,
                onValueChange = actions.onName,
                label = { Text(stringResource(R.string.calendars_editor_name)) },
                singleLine = true,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag(FollowProgrammeTestTags.NAME),
                colors = accentFieldColors(),
            )
            state.createError?.let {
                Spacer(Modifier.height(8.dp))
                Text(stringResource(it.friendlyMessage()), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            }
            Button(
                onClick = { haptic.tap(); actions.onCreate() },
                enabled = state.canCreate,
                shapes = ButtonDefaults.shapes(),
                colors = ButtonDefaults.buttonColors(containerColor = brandBg, contentColor = brandFg),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 12.dp, bottom = 24.dp)
                    .height(56.dp)
                    .testTag(FollowProgrammeTestTags.CREATE),
            ) {
                Text(stringResource(R.string.follow_programme_create), fontWeight = FontWeight.SemiBold)
            }
        }
    }
    val picking = pickingSplitOf?.let { catalog?.find(it) }
    if (picking != null && catalog != null) {
        CourseSplitPickerSheet(
            course = picking,
            currentAcademicYear = catalog.currentAcademicYear,
            choice = state.draft.splitOf(picking.activityCode),
            onChoiceChange = { actions.onSplitChange(picking.activityCode, it) },
            onDismiss = { pickingSplitOf = null },
        )
    }
}

@Composable
private fun ShowRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit, first: Boolean, last: Boolean) {
    val haptic = rememberHapticManager()
    Surface(color = MaterialTheme.colorScheme.surfaceContainer, shape = segmentedShape(first, last), modifier = Modifier.fillMaxWidth().padding(bottom = 2.dp)) {
        Row(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            Switch(checked = checked, onCheckedChange = { haptic.feather(); onChange(it) })
        }
    }
    Spacer(Modifier.size(0.dp))
}
