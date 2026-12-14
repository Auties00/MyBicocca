package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.shortNames
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.ui.screen.courseselection.CourseAddSheet
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSelectionContent
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSplitPickerSheet
import it.attendance100.mybicocca.ui.screen.courseselection.previewCourseCatalog
import it.attendance100.mybicocca.ui.screen.onboarding.CoursesStepState
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import java.io.IOException

/**
 * The student picks the courses whose lessons go in the calendar, and the split of each course
 * that has several, and can add courses of other degree programmes to a year. With more than one
 * followed career a career control above the list switches between their courses; each career
 * keeps its own picks, and the ones not on screen load meanwhile. The courses are
 * listed as soon as the plan is read and can be picked once their editions are. When the courses
 * cannot be read the step offers a retry and can still be skipped: the calendar then works out
 * the default selection by itself.
 */
@Composable
internal fun CoursesStepPage(
    state: CoursesStepState,
    applySystemBarPadding: Boolean,
    onToggleCourse: (String) -> Unit,
    onSplitChange: (String, SplitChoice) -> Unit,
    onRetry: () -> Unit,
    onSearchCourses: suspend (academicYear: Int, query: String) -> CourseSearchResult,
    onAddCourse: suspend (OfferedCourse) -> Unit,
    onContinue: () -> Unit,
    modifier: Modifier = Modifier,
    onSplitsNeeded: (String) -> Unit = {},
    careers: List<Career> = emptyList(),
    onSelectCareer: (CareerId) -> Unit = {},
) {
    var pickingSplitOf by rememberSaveable { mutableStateOf<String?>(null) }
    var addingToYear by rememberSaveable { mutableStateOf<Int?>(null) }
    val catalog = state.catalog
    val ready = catalog != null && !catalog.outline
    val failed = !ready && state.error != null && !state.loading

    OnboardingListStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        title = stringResource(R.string.onboarding_courses_title),
        body = stringResource(R.string.onboarding_courses_body),
        modifier = modifier,
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(if (failed) R.string.onboarding_courses_skip else R.string.onboarding_continue),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                primaryEnabled = ready || failed,
                primaryTestTag = OnboardingTestTags.COURSES_CONTINUE,
                onPrimaryClick = onContinue,
            )
        },
    ) {
        Column(Modifier.fillMaxSize()) {
            val careerId = state.careerId
            if (careers.size > 1 && careerId != null) {
                CareerSwitch(
                    careers = careers,
                    selected = careerId,
                    names = remember(careers) { careers.shortNames() },
                    onSelect = onSelectCareer,
                    modifier = Modifier
                        .padding(horizontal = 20.dp)
                        .padding(bottom = 12.dp)
                        .testTag(OnboardingTestTags.COURSES_CAREERS),
                )
            }
            CourseSelectionContent(
                loading = state.loading,
                error = state.error,
                catalog = catalog,
                draft = state.draft,
                containerColor = MaterialTheme.colorScheme.surface,
                onToggle = onToggleCourse,
                onPickSplit = {
                    onSplitsNeeded(it.activityCode)
                    pickingSplitOf = it.activityCode
                },
                onRetry = onRetry,
                modifier = Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(bottom = 12.dp),
                onAddCourse = { addingToYear = it.courseYear },
            )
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

@OnboardingScreenPreviews
@Composable
private fun CoursesStepPagePreview() {
    val catalog = previewCourseCatalog()
    OnboardingPreviewTheme {
        CoursesStepPage(
            state = CoursesStepState(catalog = catalog, draft = CourseSelectionDraft.defaultOf(catalog).check("E4104B012")),
            applySystemBarPadding = false,
            onToggleCourse = {},
            onSplitChange = { _, _ -> },
            onRetry = {},
            onSearchCourses = { _, _ -> CourseSearchResult(emptyList()) },
            onAddCourse = {},
            onContinue = {},
        )
    }
}

@OnboardingScreenPreviews
@Composable
private fun CoursesStepPageLoadingPreview() {
    OnboardingPreviewTheme {
        CoursesStepPage(
            state = CoursesStepState(loading = true),
            applySystemBarPadding = false,
            onToggleCourse = {},
            onSplitChange = { _, _ -> },
            onRetry = {},
            onSearchCourses = { _, _ -> CourseSearchResult(emptyList()) },
            onAddCourse = {},
            onContinue = {},
        )
    }
}

@OnboardingScreenPreviews
@Composable
private fun CoursesStepPageErrorPreview() {
    OnboardingPreviewTheme {
        CoursesStepPage(
            state = CoursesStepState(error = IOException()),
            applySystemBarPadding = false,
            onToggleCourse = {},
            onSplitChange = { _, _ -> },
            onRetry = {},
            onSearchCourses = { _, _ -> CourseSearchResult(emptyList()) },
            onAddCourse = {},
            onContinue = {},
        )
    }
}
