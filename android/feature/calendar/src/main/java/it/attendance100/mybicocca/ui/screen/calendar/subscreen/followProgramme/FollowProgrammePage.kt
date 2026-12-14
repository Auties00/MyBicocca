package it.attendance100.mybicocca.ui.screen.calendar.subscreen.followProgramme

import androidx.compose.foundation.clickable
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
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSelectionContent
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSplitPickerSheet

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

@Composable
private fun ProgrammeStep(state: FollowProgrammeState, actions: FollowProgrammeActions) {
    val haptic = rememberHapticManager()
    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        Text(
            text = stringResource(R.string.follow_programme_year),
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.padding(start = 8.dp, bottom = 8.dp),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            state.years.forEach { year ->
                FilterChip(
                    selected = year == state.academicYear,
                    onClick = { haptic.tap(); actions.onYear(year) },
                    label = { Text("$year/${(year + 1) % 100}") },
                    modifier = Modifier.testTag(FollowProgrammeTestTags.year(year)),
                )
            }
        }
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = state.query,
            onValueChange = actions.onQuery,
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
            placeholder = { Text(stringResource(R.string.follow_programme_search)) },
            singleLine = true,
            modifier = Modifier
                .fillMaxWidth()
                .testTag(FollowProgrammeTestTags.SEARCH),
        )
        Spacer(Modifier.height(12.dp))
        val programmes = state.programmes
        when {
            state.programmesError != null && programmes == null -> Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Text(stringResource(state.programmesError.friendlyMessage()), style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(12.dp))
                RetryButton(onClick = actions.onRetryProgrammes)
            }
            programmes == null -> SheetLoadingIndicator(
                label = stringResource(R.string.common_loading),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            )
            else -> {
                val matching = state.matching
                if (matching.isEmpty()) {
                    Text(
                        stringResource(R.string.follow_programme_no_programmes),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(16.dp),
                    )
                }
                LazyColumn(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth(),
                    contentPadding = PaddingValues(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    itemsIndexed(matching, key = { _, it -> it.code }) { index, programme ->
                        ProgrammeRow(programme, index == 0, index == matching.lastIndex) { actions.onPickProgramme(programme) }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProgrammeRow(programme: OfferedProgramme, first: Boolean, last: Boolean, onClick: () -> Unit) {
    val haptic = rememberHapticManager()
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainer,
        shape = segmentedShape(first, last),
        modifier = Modifier
            .fillMaxWidth()
            .testTag(FollowProgrammeTestTags.programme(programme.code)),
    ) {
        Row(
            modifier = Modifier
                .clickable { haptic.tap(); onClick() }
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(programme.name, style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(
                    listOfNotNull(programme.code, programme.typeCode).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun CoursesStep(state: FollowProgrammeState, actions: FollowProgrammeActions) {
    val haptic = rememberHapticManager()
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
            )
            state.createError?.let {
                Spacer(Modifier.height(8.dp))
                Text(stringResource(it.friendlyMessage()), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            }
            Button(
                onClick = { haptic.tap(); actions.onCreate() },
                enabled = state.canCreate,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 12.dp, bottom = 24.dp)
                    .height(52.dp)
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
