package it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSelectionContent
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSelectionTestTags
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSplitPickerSheet
import it.attendance100.mybicocca.ui.screen.courseselection.previewCourseCatalog
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalIsOnline

/**
 * Pinned header of "Gestisci corsi" ([SheetRoute.ManageCourses]): the title over how many courses
 * are checked, or over what the sheet is for while the courses load.
 */
@Composable
fun manageCoursesHeader(state: ManageCoursesUiState): SheetHeaderSpec = SheetHeaderSpec(
    title = stringResource(R.string.manage_courses_title),
    subtitle = if (state.catalog == null) {
        stringResource(R.string.manage_courses_subtitle_loading)
    } else {
        val count = state.draft.checked.count { state.catalog.find(it) != null }
        pluralStringResource(R.plurals.manage_courses_subtitle, count, count)
    },
)

/**
 * The calendar's "Gestisci corsi" page ([SheetRoute.ManageCourses]): the same list as onboarding's
 * Courses step, over a Save button that is enabled once something changed.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun ManageCoursesPage(
    state: ManageCoursesUiState,
    onToggleCourse: (String) -> Unit,
    onSplitChange: (String, SplitChoice) -> Unit,
    onRetry: () -> Unit,
    onSave: () -> Unit,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    var pickingSplitOf by rememberSaveable { mutableStateOf<String?>(null) }
    val catalog = state.catalog

    Column(modifier = Modifier.fillMaxWidth()) {
        CourseSelectionContent(
            loading = state.loading,
            error = state.error,
            catalog = catalog,
            draft = state.draft,
            containerColor = scheme.surfaceContainerLow,
            onToggle = onToggleCourse,
            onPickSplit = { pickingSplitOf = it.activityCode },
            onRetry = onRetry,
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .heightIn(min = 220.dp, max = 560.dp),
            contentPadding = PaddingValues(bottom = 8.dp),
        )
        if (catalog != null) {
            if (state.saveFailed) {
                Text(
                    text = stringResource(R.string.manage_courses_save_failed),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.error,
                    modifier = Modifier.padding(horizontal = 24.dp, vertical = 4.dp),
                )
            }
            Button(
                onClick = { haptic.tap(); onSave() },
                enabled = state.dirty && !state.saving && LocalIsOnline.current,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp)
                    .padding(top = 8.dp, bottom = 20.dp)
                    .heightIn(min = 52.dp)
                    .testTag(CourseSelectionTestTags.SAVE),
            ) {
                if (state.saving) {
                    LoadingIndicator(modifier = Modifier.size(24.dp), color = scheme.onPrimary)
                } else {
                    Text(
                        text = stringResource(R.string.manage_courses_save),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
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

@Preview(showBackground = true, widthDp = 390, heightDp = 720)
@Composable
private fun ManageCoursesPagePreview() {
    val catalog = previewCourseCatalog()
    BicoccaTheme(dark = false) {
        ManageCoursesPage(
            state = ManageCoursesUiState(catalog = catalog, draft = CourseSelectionDraft.defaultOf(catalog)),
            onToggleCourse = {},
            onSplitChange = { _, _ -> },
            onRetry = {},
            onSave = {},
        )
    }
}
