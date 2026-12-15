package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.shortNames
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.domain.model.courseselection.CourseYear
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.model.courseselection.academicYearLabel
import it.attendance100.mybicocca.ui.component.shimmer.ShimmerBounds
import it.attendance100.mybicocca.ui.component.shimmer.rememberShimmer
import it.attendance100.mybicocca.ui.component.shimmer.shimmer
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.shimmer.ShimmerBox
import it.attendance100.mybicocca.ui.component.shimmer.ShimmerCircle
import it.attendance100.mybicocca.ui.screen.courseselection.CourseAddSheet
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSelectionList
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSelectionTestTags
import it.attendance100.mybicocca.ui.screen.courseselection.CourseSplitPickerSheet
import it.attendance100.mybicocca.ui.screen.courseselection.courseYearLabel
import it.attendance100.mybicocca.ui.screen.courseselection.previewCourseCatalog
import it.attendance100.mybicocca.ui.screen.onboarding.CoursesStepState
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import java.io.IOException

/**
 * The student picks the courses whose lessons go in the calendar, and the split of each course
 * that has several, one sub-page per year of course. The year and its academic year live in the
 * page title and subtitle rather than a sticky list header, and adding a course from another
 * programme is a secondary action beside Continue.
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
    yearIndex: Int = 0,
    yearForward: Boolean = true,
    onSplitsNeeded: (String) -> Unit = {},
    careers: List<Career> = emptyList(),
    onSelectCareer: (CareerId) -> Unit = {},
) {
    var pickingSplitOf by rememberSaveable { mutableStateOf<String?>(null) }
    var addingToYear by rememberSaveable { mutableStateOf<Int?>(null) }
    val catalog = state.catalog
    val years = remember(catalog) { catalog?.years.orEmpty() }
    val safeYearIndex = if (years.isEmpty()) 0 else yearIndex.coerceIn(0, years.lastIndex)
    val activeYear = years.getOrNull(safeYearIndex)
    val activeReady = activeYear != null && state.isYearReady(activeYear.courseYear)
    val activeError = if (activeYear != null) state.yearError(activeYear.courseYear) else state.error
    val activeLoading = if (activeYear != null) state.isYearLoading(activeYear.courseYear) else state.loading
    val activeFailed = !activeReady && activeError != null && !activeLoading
    val emptyDone = catalog != null && !catalog.outline && years.isEmpty() && !state.loading
    val canAddCourse = activeReady &&
        catalog != null &&
        activeYear.courseYear > 0 &&
        activeYear.academicYear in 1..catalog.currentAcademicYear

    Column(
        modifier = modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        val careerId = state.careerId
        if (careers.size > 1 && careerId != null) {
            CareerSwitch(
                careers = careers,
                selected = careerId,
                names = remember(careers) { careers.shortNames() },
                onSelect = onSelectCareer,
                modifier = Modifier
                    .widthIn(max = 560.dp)
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp)
                    .padding(top = 4.dp, bottom = 8.dp)
                    .testTag(OnboardingTestTags.COURSES_CAREERS),
            )
        }

        AnimatedContent(
            targetState = activeYear?.courseYear,
            transitionSpec = {
                if (initialState != null && targetState != null && initialState != targetState) {
                    onboardingSubPageSlide(forward = yearForward)
                } else {
                    fadeIn(tween(200)) togetherWith fadeOut(tween(150))
                }
            },
            contentKey = { it },
            label = "courses_year_sub_page",
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) { targetCourseYear ->
            val shownYear = targetCourseYear?.let { code -> years.firstOrNull { it.courseYear == code } }
            val yearReady = shownYear != null && state.isYearReady(shownYear.courseYear)
            val yearError = if (shownYear != null) state.yearError(shownYear.courseYear) else state.error
            val yearLoading = if (shownYear != null) state.isYearLoading(shownYear.courseYear) else state.loading
            val bodyState = when {
                yearReady && shownYear.courses.isNotEmpty() -> CoursesYearBodyState.Ready
                yearReady || emptyDone -> CoursesYearBodyState.Empty
                yearError != null && !yearLoading -> CoursesYearBodyState.Error
                else -> CoursesYearBodyState.Loading
            }
            Column(
                modifier = Modifier.fillMaxSize(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                // The year is not worth naming until its courses are in: there may be none left.
                val loadingCopy = bodyState == CoursesYearBodyState.Loading
                CenteredServiceStepCopy(
                    title = if (loadingCopy) stringResource(R.string.onboarding_courses_loading_title) else coursesStepTitle(shownYear),
                    body = if (loadingCopy) stringResource(R.string.onboarding_courses_loading_body) else coursesStepBody(shownYear),
                    modifier = Modifier
                        .padding(horizontal = 24.dp)
                        .padding(top = 8.dp, bottom = 12.dp)
                        .widthIn(max = 420.dp),
                )
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .widthIn(max = 560.dp)
                        .fillMaxWidth(),
                ) {
                    AnimatedContent(
                        targetState = bodyState,
                        transitionSpec = { fadeIn(tween(240)) togetherWith fadeOut(tween(160)) },
                        label = "courses_year_body",
                        modifier = Modifier.fillMaxSize(),
                    ) { body ->
                        when (body) {
                            CoursesYearBodyState.Ready -> {
                                val resolvedCatalog = catalog
                                if (resolvedCatalog != null && shownYear != null) {
                                    CourseSelectionList(
                                        catalog = resolvedCatalog.copy(outline = false),
                                        draft = state.draft,
                                        containerColor = MaterialTheme.colorScheme.surface,
                                        onToggle = onToggleCourse,
                                        onPickSplit = {
                                            onSplitsNeeded(it.activityCode)
                                            pickingSplitOf = it.activityCode
                                        },
                                        modifier = Modifier.fillMaxSize(),
                                        contentPadding = PaddingValues(bottom = 12.dp),
                                        year = shownYear,
                                    )
                                }
                            }

                            CoursesYearBodyState.Empty -> Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(horizontal = 24.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                SheetMessage(
                                    icon = Icons.Outlined.School,
                                    title = stringResource(R.string.onboarding_courses_none_title),
                                    body = stringResource(R.string.onboarding_courses_none_body),
                                    modifier = Modifier.testTag(CourseSelectionTestTags.EMPTY),
                                )
                            }

                            CoursesYearBodyState.Error -> Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(horizontal = 24.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                SheetMessage(
                                    icon = Icons.Outlined.CloudOff,
                                    title = stringResource(R.string.course_selection_error_title),
                                    body = stringResource((yearError ?: IOException()).friendlyMessage()),
                                    action = { RetryButton(onClick = onRetry) },
                                    modifier = Modifier.testTag(CourseSelectionTestTags.ERROR),
                                )
                            }

                            CoursesYearBodyState.Loading -> CourseSelectionSkeletonList(
                                count = shownYear?.courses?.size?.coerceIn(3, 8) ?: 6,
                                modifier = Modifier.fillMaxSize(),
                            )
                        }
                    }
                }
            }
        }

        OnboardingBottomActionDock(
            applySystemBarPadding = applySystemBarPadding,
            modifier = Modifier.widthIn(max = 460.dp),
        ) {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(if (activeFailed) R.string.onboarding_courses_skip else R.string.onboarding_continue),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                primaryEnabled = activeReady || activeFailed || emptyDone,
                primaryTestTag = OnboardingTestTags.COURSES_CONTINUE,
                onPrimaryClick = onContinue,
                secondaryText = stringResource(R.string.course_selection_add).takeIf { canAddCourse },
                secondaryLeadingIcon = Icons.Rounded.Add,
                onSecondaryClick = if (canAddCourse) {
                    { addingToYear = activeYear.courseYear }
                } else {
                    null
                },
                secondaryTestTag = OnboardingTestTags.COURSES_ADD,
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

private enum class CoursesYearBodyState {
    Loading,
    Ready,
    Empty,
    Error,
}

/**
 * In-page placeholder matching [CourseSelectionList]'s segmented tiles while a year's editions
 * and EasyStaff splits load, so the final sorted list appears in place with no rearranging.
 */
@Composable
private fun CourseSelectionSkeletonList(
    count: Int,
    modifier: Modifier = Modifier,
) {
    val shimmer = rememberShimmer(ShimmerBounds.Window)
    val scheme = MaterialTheme.colorScheme
    // The sweep masks what it wraps, so it covers each card's placeholders and not the cards.
    LazyColumn(
        modifier = modifier.testTag(CourseSelectionTestTags.LOADING),
        userScrollEnabled = false,
        contentPadding = PaddingValues(bottom = 12.dp),
    ) {
        items(count = count) { index ->
            val titleFraction = COURSE_SKELETON_TITLE_WIDTHS[index % COURSE_SKELETON_TITLE_WIDTHS.size]
            val subtitleFraction = COURSE_SKELETON_SUBTITLE_WIDTHS[index % COURSE_SKELETON_SUBTITLE_WIDTHS.size]
            Surface(
                color = scheme.surfaceContainer,
                shape = segmentedShape(isFirst = index == 0, isLast = index == count - 1),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .padding(bottom = if (index == count - 1) 0.dp else 2.dp),
            ) {
                Row(
                    modifier = Modifier
                        .shimmer(shimmer)
                        .heightIn(min = 64.dp)
                        .padding(start = 12.dp, end = 12.dp, top = 10.dp, bottom = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ShimmerCircle(size = 24.dp)
                    Spacer(Modifier.width(14.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        ShimmerBox(
                            modifier = Modifier
                                .fillMaxWidth(titleFraction)
                                .height(16.dp),
                        )
                        Spacer(Modifier.height(8.dp))
                        ShimmerBox(
                            modifier = Modifier
                                .fillMaxWidth(subtitleFraction)
                                .height(12.dp),
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    ShimmerBox(
                        modifier = Modifier.size(width = 58.dp, height = 28.dp),
                        shape = CircleShape,
                    )
                }
            }
        }
    }
}

private val COURSE_SKELETON_TITLE_WIDTHS = floatArrayOf(0.68f, 0.82f, 0.56f, 0.76f, 0.62f, 0.72f)
private val COURSE_SKELETON_SUBTITLE_WIDTHS = floatArrayOf(0.40f, 0.34f, 0.46f, 0.36f, 0.42f, 0.32f)

@Composable
private fun coursesStepTitle(year: CourseYear?): String = when {
    year == null -> stringResource(R.string.onboarding_courses_title)
    year.courseYear > 0 -> stringResource(R.string.onboarding_courses_year_title, courseYearLabel(year.courseYear))
    else -> courseYearLabel(year.courseYear)
}

@Composable
private fun coursesStepBody(year: CourseYear?): String = when {
    year != null && year.academicYear > 0 ->
        stringResource(R.string.onboarding_courses_year_body, academicYearLabel(year.academicYear))
    else -> stringResource(R.string.onboarding_courses_body)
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

@OnboardingScreenPreviews
@Composable
private fun CoursesStepPageNoneLeftPreview() {
    OnboardingPreviewTheme {
        CoursesStepPage(
            state = CoursesStepState(catalog = previewCourseCatalog().copy(courses = emptyList())),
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
