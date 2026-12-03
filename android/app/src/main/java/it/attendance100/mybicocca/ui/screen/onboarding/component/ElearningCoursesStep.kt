package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.ElearningEnrolment
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.MoodleSpaceRole
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.screen.courseselection.spaceRoleLabel
import it.attendance100.mybicocca.ui.screen.onboarding.ElearningCoursesStepState
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.ext.toDisplayCase
import it.attendance100.mybicocca.ui.theme.LocalIsOnline

/**
 * The e-learning spaces of the courses the student picked: enrolled, open to subscribe, closed,
 * or none. One action subscribes to every open space of the student's own split. A space the
 * app cannot subscribe to opens in the browser instead.
 */
@Composable
internal fun ElearningCoursesStepPage(
    state: ElearningCoursesStepState,
    applySystemBarPadding: Boolean,
    onSubscribe: (ElearningSpace) -> Unit,
    onSubscribeAll: () -> Unit,
    onRetry: () -> Unit,
    onContinue: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val courses = state.courses
    val subscribable = state.subscribable
    OnboardingListStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        title = stringResource(R.string.onboarding_elearning_courses_title),
        body = stringResource(R.string.onboarding_elearning_courses_body),
        modifier = modifier,
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_continue),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                primaryEnabled = !state.loading,
                primaryLoading = state.subscribing.isNotEmpty(),
                primaryTestTag = OnboardingTestTags.ELEARNING_COURSES_CONTINUE,
                onPrimaryClick = onContinue,
                secondaryText = stringResource(R.string.course_space_subscribe_all)
                    .takeIf { subscribable.isNotEmpty() && LocalIsOnline.current },
                onSecondaryClick = onSubscribeAll.takeIf { subscribable.isNotEmpty() },
                secondaryTestTag = OnboardingTestTags.ELEARNING_COURSES_SUBSCRIBE_ALL,
            )
        },
    ) {
        when {
            courses != null && courses.isNotEmpty() -> ElearningSpacesList(
                courses = courses,
                subscribing = state.subscribing,
                onSubscribe = onSubscribe,
                modifier = Modifier.fillMaxSize(),
            )

            courses != null -> Box(Modifier.fillMaxSize().padding(horizontal = 24.dp), contentAlignment = Alignment.Center) {
                SheetMessage(
                    icon = Icons.Outlined.School,
                    title = stringResource(R.string.course_space_none),
                    body = stringResource(R.string.onboarding_elearning_courses_empty),
                )
            }

            state.error != null && !state.loading -> Box(Modifier.fillMaxSize().padding(horizontal = 24.dp), contentAlignment = Alignment.Center) {
                SheetMessage(
                    icon = Icons.Outlined.CloudOff,
                    title = stringResource(R.string.onboarding_elearning_courses_error),
                    body = stringResource(state.error.friendlyMessage()),
                    action = { RetryButton(onClick = onRetry) },
                )
            }

            else -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                SheetLoadingIndicator(label = stringResource(R.string.onboarding_elearning_courses_loading))
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ElearningSpacesList(
    courses: List<CourseElearningSpaces>,
    subscribing: Set<Int>,
    onSubscribe: (ElearningSpace) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    LazyColumn(
        modifier = modifier.testTag(OnboardingTestTags.ELEARNING_COURSES_LIST),
        contentPadding = PaddingValues(bottom = 12.dp),
    ) {
        courses.forEach { course ->
            stickyHeader(key = "course-${course.activityCode}", contentType = "course") {
                Text(
                    text = course.name.toDisplayCase(),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.primary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(scheme.surface)
                        .padding(horizontal = 24.dp, vertical = 10.dp)
                        .semantics { heading() },
                )
            }
            if (course.spaces.isEmpty()) {
                item(key = "none-${course.activityCode}", contentType = "none") {
                    ListItem(
                        headlineContent = {
                            Text(
                                text = stringResource(R.string.course_space_none),
                                color = scheme.onSurfaceVariant,
                            )
                        },
                        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                        modifier = Modifier.padding(horizontal = 8.dp),
                    )
                }
            } else {
                items(
                    items = course.spaces,
                    key = { "${course.activityCode}-${it.courseId}" },
                    contentType = { "space" },
                ) { space ->
                    ElearningSpaceRow(
                        space = space,
                        subscribing = space.courseId in subscribing,
                        onSubscribe = { onSubscribe(space) },
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ElearningSpaceRow(
    space: ElearningSpace,
    subscribing: Boolean,
    onSubscribe: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    ListItem(
        headlineContent = {
            Text(
                text = spaceRoleLabel(space.role, space.unitCode, space.variant, space.studentsOwn, space.host),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        },
        supportingContent = {
            Text(text = space.name.ifBlank { space.shortName }, maxLines = 2, overflow = TextOverflow.Ellipsis)
        },
        trailingContent = {
            when (space.enrolment) {
                ElearningEnrolment.Enrolled -> Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.CheckCircle,
                        contentDescription = null,
                        tint = scheme.primary,
                        modifier = Modifier.size(18.dp),
                    )
                    Text(
                        text = stringResource(R.string.course_space_enrolled),
                        style = MaterialTheme.typography.labelLarge,
                        color = scheme.primary,
                    )
                }

                ElearningEnrolment.Open -> FilledTonalButton(
                    onClick = { haptic.tap(); onSubscribe() },
                    enabled = !subscribing,
                    modifier = Modifier.testTag(OnboardingTestTags.elearningSubscribe(space.courseId)),
                ) {
                    if (subscribing) {
                        LoadingIndicator(modifier = Modifier.size(20.dp))
                    } else {
                        Text(stringResource(R.string.course_space_subscribe))
                    }
                }

                ElearningEnrolment.Closed -> Text(
                    text = stringResource(R.string.course_space_closed),
                    style = MaterialTheme.typography.labelLarge,
                    color = scheme.onSurfaceVariant,
                )
            }
        },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier = Modifier
            .padding(horizontal = 8.dp)
            .testTag(OnboardingTestTags.elearningSpace(space.courseId)),
    )
}

internal val PreviewElearningCourses = listOf(
    CourseElearningSpaces(
        activityCode = "E3101Q130",
        name = "FISICA",
        spaces = listOf(
            ElearningSpace(1, "2627-2-E3101Q130", "Fisica", MoodleSpaceRole.Base, enrolment = ElearningEnrolment.Enrolled, url = ""),
            ElearningSpace(
                2, "2627-2-E3101Q130-T1", "Fisica - Turno 1", MoodleSpaceRole.Variant, variant = "T1", studentsOwn = true,
                enrolment = ElearningEnrolment.Open, enrolInstanceId = 9, url = "",
            ),
            ElearningSpace(3, "2627-2-E3101Q130-T2", "Fisica - Turno 2", MoodleSpaceRole.Variant, variant = "T2", enrolment = ElearningEnrolment.Open, enrolInstanceId = 10, url = ""),
        ),
    ),
    CourseElearningSpaces(
        activityCode = "E3101Q142",
        name = "MATEMATICA II",
        spaces = listOf(
            ElearningSpace(4, "2627-1-ESM02Q005", "Matematica II", MoodleSpaceRole.Base, host = true, enrolment = ElearningEnrolment.Closed, url = ""),
        ),
    ),
    CourseElearningSpaces(activityCode = "E3101Q199", name = "PROVA FINALE", spaces = emptyList()),
)

@OnboardingScreenPreviews
@Composable
private fun ElearningCoursesStepPagePreview() {
    OnboardingPreviewTheme {
        ElearningCoursesStepPage(
            state = ElearningCoursesStepState(courses = PreviewElearningCourses),
            applySystemBarPadding = false,
            onSubscribe = {},
            onSubscribeAll = {},
            onRetry = {},
            onContinue = {},
        )
    }
}
