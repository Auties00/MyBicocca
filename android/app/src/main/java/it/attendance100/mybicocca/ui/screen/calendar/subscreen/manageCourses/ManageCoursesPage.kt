package it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.SheetConfirmPage
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.modal.rememberLastNonNull
import it.attendance100.mybicocca.ui.screen.courseselection.CourseAddSheet
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSelectionContent
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSelectionTestTags
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSplitPickerSheet
import it.attendance100.mybicocca.ui.screen.courseselection.previewCourseCatalog
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.ext.italianTitleCase
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.LocalIsOnline

object ManageCoursesTestTags {
    const val ROOT = "manage_courses_root"
    const val SAVE_ERROR = "manage_courses_save_error"
    const val CONFIRM_DISCARD = "manage_courses_confirm_discard"
}

/** The sheet's pages: the course list, and the question asked before unsaved changes are lost. */
private enum class ManageCoursesDisplay(val depth: Int) { List(0), ConfirmDiscard(1) }

/**
 * The calendar's "Gestisci corsi" sheet ([SheetRoute.ManageCourses]): the same list as onboarding's
 * Courses step for the active career, over a Save button that is enabled once something changed.
 * The header names the career and counts the checked courses as the student edits.
 *
 * Closing the sheet (swipe, scrim, back) with edits not saved yet morphs into a page offering to
 * save or discard them, and the sheet stays put while a save runs.
 *
 * @param onDiscard closes the sheet, dropping the edits.
 * @param onSplitsNeeded a course's split picker opens: its timetable is read if it was not yet.
 */
@Composable
fun ManageCoursesPage(
    state: ManageCoursesUiState,
    onToggleCourse: (String) -> Unit,
    onSplitChange: (String, SplitChoice) -> Unit,
    onRetry: () -> Unit,
    onSearchCourses: suspend (academicYear: Int, query: String) -> CourseSearchResult,
    onAddCourse: suspend (OfferedCourse) -> Unit,
    onSave: () -> Unit,
    onDiscard: () -> Unit,
    onSplitsNeeded: (String) -> Unit = {},
) {
    var confirmDiscard by rememberSaveable { mutableStateOf(false) }
    val display = if (confirmDiscard) ManageCoursesDisplay.ConfirmDiscard else ManageCoursesDisplay.List

    val control = LocalSheetDismissControl.current
    val edited = rememberUpdatedState(state.edited)
    val saving = rememberUpdatedState(state.saving)
    val onConfirmDismiss = remember {
        {
            when {
                saving.value -> false
                edited.value -> { confirmDiscard = true; false }
                else -> true
            }
        }
    }
    SideEffect {
        control?.gesturesEnabled = !saving.value
        control?.confirmDismiss = onConfirmDismiss
    }

    SheetPager(
        page = display,
        depth = { it.depth },
        backTo = ManageCoursesDisplay.List.takeIf { confirmDiscard && !state.saving },
        onBack = { confirmDiscard = false },
        modifier = Modifier.testTag(ManageCoursesTestTags.ROOT),
        header = { page ->
            when (page) {
                ManageCoursesDisplay.List -> manageCoursesHeader(state)
                ManageCoursesDisplay.ConfirmDiscard -> SheetHeaderSpec(
                    title = stringResource(R.string.manage_courses_discard_title),
                    subtitle = stringResource(R.string.manage_courses_title),
                    showBack = !state.saving,
                )
            }
        },
    ) { page ->
        when (page) {
            ManageCoursesDisplay.List -> ManageCoursesList(
                state = state,
                onToggleCourse = onToggleCourse,
                onSplitChange = onSplitChange,
                onRetry = onRetry,
                onSearchCourses = onSearchCourses,
                onAddCourse = onAddCourse,
                onSave = onSave,
                onSplitsNeeded = onSplitsNeeded,
            )

            ManageCoursesDisplay.ConfirmDiscard -> SheetConfirmPage(
                body = stringResource(R.string.manage_courses_discard_body),
                onConfirm = onDiscard,
                // Saving closes the sheet when it goes through; a failed one is reported on the list.
                onKeep = { confirmDiscard = false; onSave() },
                confirmLabel = stringResource(R.string.manage_courses_discard),
                keepLabel = stringResource(R.string.manage_courses_save),
                modifier = Modifier.testTag(ManageCoursesTestTags.CONFIRM_DISCARD),
            )
        }
    }
}

/**
 * Header of the list page: the title over how many courses are checked, picked out in the brand
 * colour, and the career they belong to. Until the courses are read it says what the sheet is for.
 */
@Composable
private fun manageCoursesHeader(state: ManageCoursesUiState): SheetHeaderSpec {
    val scheme = MaterialTheme.colorScheme
    val career = state.careerName?.let(::italianTitleCase)
    return SheetHeaderSpec(
        title = stringResource(R.string.manage_courses_title),
        subtitle = if (!state.ready) {
            career ?: stringResource(R.string.manage_courses_subtitle_loading)
        } else {
            val count = pluralStringResource(R.plurals.manage_courses_subtitle, state.selectedCount, state.selectedCount)
            buildAnnotatedString {
                withStyle(SpanStyle(color = scheme.primary, fontWeight = FontWeight.Bold)) { append(count) }
                if (career != null) append(" · $career")
            }
        },
    )
}

@Composable
private fun ManageCoursesList(
    state: ManageCoursesUiState,
    onToggleCourse: (String) -> Unit,
    onSplitChange: (String, SplitChoice) -> Unit,
    onRetry: () -> Unit,
    onSearchCourses: suspend (academicYear: Int, query: String) -> CourseSearchResult,
    onAddCourse: suspend (OfferedCourse) -> Unit,
    onSave: () -> Unit,
    onSplitsNeeded: (String) -> Unit,
) {
    var pickingSplitOf by rememberSaveable { mutableStateOf<String?>(null) }
    var addingToYear by rememberSaveable { mutableStateOf<Int?>(null) }
    val catalog = state.catalog

    Column(modifier = Modifier.fillMaxWidth()) {
        CourseSelectionContent(
            loading = state.loading,
            error = state.error,
            catalog = catalog,
            draft = state.draft,
            containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
            onToggle = { if (!state.saving) onToggleCourse(it) },
            onPickSplit = {
                if (!state.saving) {
                    onSplitsNeeded(it.activityCode)
                    pickingSplitOf = it.activityCode
                }
            },
            onRetry = onRetry,
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .heightIn(min = 220.dp, max = 560.dp),
            contentPadding = PaddingValues(bottom = 8.dp),
            onAddCourse = { if (!state.saving) addingToYear = it.courseYear },
        )
        // A career with no courses has nothing to save, unless saving is what clears an old selection.
        if (state.ready && (catalog?.courses?.isNotEmpty() == true || state.dirty)) {
            SaveBar(state = state, onSave = onSave)
        }
    }

    val addingTo = addingToYear?.let { year -> catalog?.years?.firstOrNull { it.courseYear == year } }
    if (addingTo != null) {
        CourseAddSheet(
            courseYear = addingTo.courseYear,
            academicYear = addingTo.academicYear,
            search = { query -> onSearchCourses(addingTo.academicYear, query) },
            add = onAddCourse,
            onDismiss = { addingToYear = null },
        )
    }

    val picking = pickingSplitOf?.let { catalog?.find(it) }
    if (picking != null && catalog != null) {
        CourseSplitPickerSheet(
            course = picking,
            currentAcademicYear = catalog.currentAcademicYear,
            choice = state.draft.splitOf(picking.activityCode),
            onChoiceChange = { onSplitChange(picking.activityCode, it) },
            onDismiss = { pickingSplitOf = null },
        )
    }
}

/** The Save button, under the reason the last save failed when one did. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun SaveBar(state: ManageCoursesUiState, onSave: () -> Unit) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val brandBg = if (dark) scheme.primaryContainer else scheme.primary
    val brandFg = if (dark) scheme.onPrimaryContainer else Color.White

    Column(modifier = Modifier.fillMaxWidth()) {
        // Kept while the row collapses after the error is cleared.
        val cause = rememberLastNonNull(state.saveError)
        AnimatedVisibility(visible = state.saveError != null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp)
                    .padding(top = 8.dp)
                    .semantics { liveRegion = LiveRegionMode.Polite }
                    .testTag(ManageCoursesTestTags.SAVE_ERROR),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(
                    imageVector = Icons.Outlined.ErrorOutline,
                    contentDescription = null,
                    tint = scheme.error,
                    modifier = Modifier.size(18.dp),
                )
                Column {
                    Text(
                        text = stringResource(R.string.manage_courses_save_failed),
                        style = MaterialTheme.typography.labelLarge,
                        color = scheme.error,
                    )
                    if (cause != null) {
                        Text(
                            text = stringResource(cause.friendlyMessage()),
                            style = MaterialTheme.typography.bodySmall,
                            color = scheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
        Button(
            onClick = { haptic.tap(); onSave() },
            // Stays filled while saving, so the spinner does not sit on a dimmed button.
            enabled = (state.canSave && LocalIsOnline.current) || state.saving,
            shapes = ButtonDefaults.shapes(),
            colors = ButtonDefaults.buttonColors(containerColor = brandBg, contentColor = brandFg),
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp)
                .height(56.dp)
                .testTag(CourseSelectionTestTags.SAVE),
        ) {
            if (state.saving) {
                LoadingIndicator(modifier = Modifier.size(24.dp), color = brandFg)
            } else {
                Text(text = stringResource(R.string.manage_courses_save), fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Preview(showBackground = true, widthDp = 390, heightDp = 720)
@Composable
private fun ManageCoursesPagePreview() {
    val catalog = previewCourseCatalog()
    BicoccaTheme(dark = false) {
        ManageCoursesPage(
            state = ManageCoursesUiState(
                careerName = "INFORMATICA",
                catalog = catalog,
                draft = CourseSelectionDraft.defaultOf(catalog),
            ),
            onToggleCourse = {},
            onSplitChange = { _, _ -> },
            onRetry = {},
            onSearchCourses = { _, _ -> CourseSearchResult(emptyList()) },
            onAddCourse = {},
            onSave = {},
            onDiscard = {},
        )
    }
}
