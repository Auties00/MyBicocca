package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.LibraryBooks
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.ElearningEnrolment
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.MoodleSpaceRole
import it.attendance100.mybicocca.domain.model.courseselection.academicYearLabel
import it.attendance100.mybicocca.ui.component.shimmer.ShimmerBounds
import it.attendance100.mybicocca.ui.component.shimmer.rememberShimmer
import it.attendance100.mybicocca.ui.component.shimmer.shimmer
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.shimmer.ShimmerBox
import it.attendance100.mybicocca.ui.component.shimmer.ShimmerCircle
import it.attendance100.mybicocca.ui.screen.courseselection.courseYearLabel
import it.attendance100.mybicocca.ui.screen.courseselection.spaceRoleLabel
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.addCourse.component.CourseEnrolButton
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.addCourse.component.groupedShape
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.addCourse.state.EnrolmentStatus
import it.attendance100.mybicocca.ui.screen.onboarding.ElearningCourseGroup
import it.attendance100.mybicocca.ui.screen.onboarding.ElearningCourseYear
import it.attendance100.mybicocca.ui.screen.onboarding.ElearningCoursesOverview
import it.attendance100.mybicocca.ui.screen.onboarding.ElearningCoursesStepState
import it.attendance100.mybicocca.ui.screen.onboarding.ElearningSpaceItem
import it.attendance100.mybicocca.ui.screen.onboarding.ElearningSpaceStatus
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.overview
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.ext.italianTitleCase
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import it.attendance100.mybicocca.ui.theme.accentMark
import it.attendance100.mybicocca.ui.theme.accentText
import java.io.IOException

/**
 * The e-learning spaces of the courses the student picked, one group per course: the spaces of
 * their own split first, the other streams after. Each space is enrolled, open to subscribe,
 * closed, or the course has none. One action subscribes to every open space of the student's own
 * split. A space the app cannot subscribe to opens in the browser instead.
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
    yearIndex: Int = 0,
    yearForward: Boolean = true,
) {
    val overview = remember(state) { state.overview() }
    val slots = remember(state.plannedYears, overview, state.loadedYears) {
        if (state.plannedYears.isNotEmpty()) {
            val overviewYears = overview?.years.orEmpty()
            state.plannedYears.map { planned ->
                val matched = overviewYears.firstOrNull { it.courseYear == planned.courseYear }
                    ?: overviewYears.singleOrNull()?.takeIf {
                        state.plannedYears.size == 1 && state.isYearReady(planned.courseYear)
                    }
                ElearningYearSlot(
                    courseYear = planned.courseYear,
                    academicYear = planned.academicYear,
                    courseCount = planned.courseCount,
                    loaded = matched,
                )
            }
        } else {
            overview?.years.orEmpty().map { year ->
                ElearningYearSlot(
                    courseYear = year.courseYear,
                    academicYear = year.academicYear,
                    courseCount = year.groups.size,
                    loaded = year,
                )
            }
        }
    }
    val safeYearIndex = if (slots.isEmpty()) 0 else yearIndex.coerceIn(0, slots.lastIndex)
    val activeSlot = slots.getOrNull(safeYearIndex)
    val activeReady = if (activeSlot != null) state.isYearReady(activeSlot.courseYear) else (overview != null && !state.loading)
    val activeLoading = if (activeSlot != null) state.isYearLoading(activeSlot.courseYear) else state.loading
    val open = if (activeReady) activeSlot?.loaded?.ownOpen ?: 0 else 0

    Column(
        modifier = modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        AnimatedContent(
            targetState = activeSlot?.courseYear,
            transitionSpec = {
                if (initialState != null && targetState != null && initialState != targetState) {
                    onboardingSubPageSlide(forward = yearForward)
                } else {
                    fadeIn(tween(200)) togetherWith fadeOut(tween(150))
                }
            },
            contentKey = { it },
            label = "elearning_courses_year_sub_page",
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) { targetCourseYear ->
            val shownSlot = targetCourseYear?.let { code -> slots.firstOrNull { it.courseYear == code } }
            val yearReady = if (shownSlot != null) state.isYearReady(shownSlot.courseYear) else (overview != null && !state.loading)
            val yearError = if (shownSlot != null) state.yearError(shownSlot.courseYear) else state.error
            val yearLoading = if (shownSlot != null) state.isYearLoading(shownSlot.courseYear) else state.loading
            val bodyState = when {
                yearReady && shownSlot?.loaded != null && shownSlot.loaded.groups.isNotEmpty() -> ElearningYearBodyState.Ready
                yearReady -> ElearningYearBodyState.Empty
                yearError != null && !yearLoading -> ElearningYearBodyState.Error
                else -> ElearningYearBodyState.Loading
            }
            Column(
                modifier = Modifier.fillMaxSize(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                CenteredServiceStepCopy(
                    title = elearningStepTitle(shownSlot, hasMultipleYears = slots.size > 1),
                    body = elearningStepBody(shownSlot, ready = yearReady),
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
                        label = "elearning_courses_year_body",
                        modifier = Modifier.fillMaxSize(),
                    ) { body ->
                        when (body) {
                            ElearningYearBodyState.Ready -> {
                                val groups = shownSlot?.loaded?.groups.orEmpty()
                                ElearningSpacesList(
                                    groups = groups,
                                    onSubscribe = onSubscribe,
                                    modifier = Modifier.fillMaxSize(),
                                )
                            }

                            ElearningYearBodyState.Empty -> Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(horizontal = 24.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                SheetMessage(
                                    icon = Icons.Outlined.School,
                                    title = stringResource(R.string.course_space_none),
                                    body = stringResource(R.string.onboarding_elearning_courses_empty),
                                )
                            }

                            ElearningYearBodyState.Error -> Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(horizontal = 24.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                SheetMessage(
                                    icon = Icons.Outlined.CloudOff,
                                    title = stringResource(R.string.onboarding_elearning_courses_error),
                                    body = stringResource((yearError ?: IOException()).friendlyMessage()),
                                    action = { RetryButton(onClick = onRetry) },
                                )
                            }

                            ElearningYearBodyState.Loading -> ElearningSpacesSkeletonList(
                                count = shownSlot?.courseCount?.coerceIn(2, 5) ?: 3,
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
                primaryText = stringResource(R.string.onboarding_continue),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                primaryEnabled = !activeLoading,
                primaryLoading = state.subscribing.isNotEmpty(),
                primaryTestTag = OnboardingTestTags.ELEARNING_COURSES_CONTINUE,
                onPrimaryClick = onContinue,
                secondaryText = pluralStringResource(R.plurals.onboarding_elearning_courses_subscribe_own, open, open)
                    .takeIf { open > 0 && LocalIsOnline.current },
                onSecondaryClick = onSubscribeAll.takeIf { open > 0 },
                secondaryTestTag = OnboardingTestTags.ELEARNING_COURSES_SUBSCRIBE_ALL,
            )
        }
    }
}

private data class ElearningYearSlot(
    val courseYear: Int,
    val academicYear: Int,
    val courseCount: Int,
    val loaded: ElearningCourseYear?,
)

private enum class ElearningYearBodyState {
    Loading,
    Ready,
    Empty,
    Error,
}

/**
 * In-page placeholder matching [ElearningSpacesList]'s course header and grouped space rows while
 * a year's Moodle spaces load, so the final list fades in place without rearranging.
 */
@Composable
private fun ElearningSpacesSkeletonList(
    count: Int,
    modifier: Modifier = Modifier,
) {
    val shimmer = rememberShimmer(ShimmerBounds.Window)
    val scheme = MaterialTheme.colorScheme
    LazyColumn(
        modifier = modifier.shimmer(shimmer),
        userScrollEnabled = false,
        contentPadding = PaddingValues(bottom = 12.dp),
    ) {
        items(count = count) { courseIndex ->
            val headerFraction = ELEARNING_SKELETON_HEADER_WIDTHS[courseIndex % ELEARNING_SKELETON_HEADER_WIDTHS.size]
            val spaceRows = if (courseIndex == 0) 2 else 1
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                ShimmerBox(
                    modifier = Modifier
                        .fillMaxWidth(headerFraction)
                        .height(14.dp),
                )
                Spacer(Modifier.width(4.dp))
                ShimmerBox(
                    modifier = Modifier
                        .size(width = 64.dp, height = 12.dp),
                )
            }
            repeat(spaceRows) { rowIndex ->
                val isFirst = rowIndex == 0
                val isLast = rowIndex == spaceRows - 1
                Surface(
                    shape = groupedShape(isFirst = isFirst, isLast = isLast),
                    color = scheme.surfaceContainerHigh,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                        .padding(bottom = 2.dp),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        ShimmerBox(
                            modifier = Modifier.size(40.dp),
                            shape = RoundedCornerShape(13.dp),
                        )
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            ShimmerBox(
                                modifier = Modifier
                                    .fillMaxWidth(0.32f)
                                    .height(10.dp),
                            )
                            ShimmerBox(
                                modifier = Modifier
                                    .fillMaxWidth(if (rowIndex == 0) 0.78f else 0.64f)
                                    .height(14.dp),
                            )
                            ShimmerBox(
                                modifier = Modifier
                                    .fillMaxWidth(0.28f)
                                    .height(10.dp),
                            )
                        }
                        ShimmerCircle(size = 38.dp)
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}

private val ELEARNING_SKELETON_HEADER_WIDTHS = floatArrayOf(0.48f, 0.62f, 0.42f, 0.56f, 0.50f)

@Composable
private fun elearningStepTitle(slot: ElearningYearSlot?, hasMultipleYears: Boolean): String = when {
    slot == null -> stringResource(R.string.onboarding_elearning_courses_title)
    slot.courseYear > 0 -> stringResource(R.string.onboarding_elearning_courses_year_title, courseYearLabel(slot.courseYear))
    hasMultipleYears -> stringResource(R.string.onboarding_elearning_courses_year_title, courseYearLabel(slot.courseYear))
    else -> stringResource(R.string.onboarding_elearning_courses_title)
}

/** How many of their own spaces in this year the student follows, prefixed with the academic year when known. */
@Composable
private fun elearningStepBody(slot: ElearningYearSlot?, ready: Boolean): String {
    val year = if (ready) slot?.loaded else null
    val progress = when {
        year == null || year.ownTotal == 0 -> stringResource(R.string.onboarding_elearning_courses_body)
        year.ownEnrolled == year.ownTotal -> stringResource(R.string.onboarding_elearning_courses_all_enrolled)
        else -> pluralStringResource(
            R.plurals.onboarding_elearning_courses_progress,
            year.ownTotal,
            year.ownEnrolled,
            year.ownTotal,
        )
    }
    return if (slot != null && slot.academicYear > 0) {
        "${academicYearLabel(slot.academicYear)} · $progress"
    } else {
        progress
    }
}

@Composable
private fun ElearningSpacesList(
    groups: List<ElearningCourseGroup>,
    onSubscribe: (ElearningSpace) -> Unit,
    modifier: Modifier = Modifier,
) {
    LazyColumn(
        modifier = modifier.testTag(OnboardingTestTags.ELEARNING_COURSES_LIST),
        contentPadding = PaddingValues(bottom = 12.dp),
    ) {
        groups.forEach { group ->
            item(key = "course-${group.activityCode}", contentType = "course") {
                CourseHeader(group)
            }
            if (group.own.isEmpty() && group.others.isEmpty()) {
                item(key = "none-${group.activityCode}", contentType = "none") { NoSpaceRow() }
            }
            spaceRows(group.activityCode, group.own, onSubscribe)
            if (group.others.isNotEmpty()) {
                item(key = "others-${group.activityCode}", contentType = "others") {
                    Text(
                        text = stringResource(R.string.onboarding_elearning_courses_others),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier
                            .padding(horizontal = 30.dp)
                            .padding(top = if (group.own.isEmpty()) 0.dp else 10.dp, bottom = 6.dp),
                    )
                }
                spaceRows(group.activityCode, group.others, onSubscribe)
            }
            item(key = "end-${group.activityCode}", contentType = "end") { Spacer(Modifier.height(8.dp)) }
        }
    }
}

/** One block of spaces in the grouped-list shape the e-learning catalog uses. */
private fun LazyListScope.spaceRows(
    activityCode: String,
    items: List<ElearningSpaceItem>,
    onSubscribe: (ElearningSpace) -> Unit,
) {
    itemsIndexed(
        items = items,
        key = { _, item -> "$activityCode-${item.space.courseId}" },
        contentType = { _, _ -> "space" },
    ) { index, item ->
        ElearningSpaceRow(
            item = item,
            isFirst = index == 0,
            isLast = index == items.lastIndex,
            onSubscribe = { onSubscribe(item.space) },
            modifier = Modifier.padding(horizontal = 16.dp).padding(bottom = 2.dp),
        )
    }
}

/** The course as the Courses step names it, with its code. */
@Composable
private fun CourseHeader(group: ElearningCourseGroup) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(scheme.surface)
            .padding(horizontal = 24.dp, vertical = 10.dp)
            .semantics { heading() }
            .testTag(OnboardingTestTags.elearningCourse(group.activityCode)),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text = italianTitleCase(group.name),
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.SemiBold,
            color = scheme.accentText(),
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false),
        )
        Text(
            text = group.activityCode,
            style = MaterialTheme.typography.labelMedium,
            color = scheme.onSurfaceVariant,
            maxLines = 1,
        )
    }
}

/**
 * A space: what it is to the course over its Moodle name and where the student stands with it.
 * The space to follow is picked out in the brand colour. The trailing control is the catalog's
 * enrol button, so a tap subscribes, or tries again after a failure.
 */
@Composable
private fun ElearningSpaceRow(
    item: ElearningSpaceItem,
    isFirst: Boolean,
    isLast: Boolean,
    onSubscribe: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val space = item.space
    val brand = if (LocalDarkTheme.current) scheme.primaryContainer else scheme.primary
    Surface(
        shape = groupedShape(isFirst, isLast),
        color = scheme.surfaceContainerHigh,
        modifier = modifier
            .fillMaxWidth()
            .testTag(OnboardingTestTags.elearningSpace(space.courseId)),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            IconTile(icon = space.role.icon, highlighted = item.toFollow)
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = spaceRoleLabel(space.role, space.unitCode, space.variant, space.studentsOwn, space.host),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = if (item.toFollow) FontWeight.SemiBold else null,
                    color = if (item.toFollow) scheme.accentText() else scheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = space.name.ifBlank { space.shortName },
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = stringResource(item.status.label),
                    style = MaterialTheme.typography.bodySmall,
                    color = when (item.status) {
                        ElearningSpaceStatus.Enrolled -> scheme.accentText()
                        ElearningSpaceStatus.Failed -> scheme.error
                        else -> scheme.onSurfaceVariant
                    },
                )
            }
            val button = item.status.enrolButton
            if (button == null) {
                Box(modifier = Modifier.size(38.dp), contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Outlined.Lock,
                        contentDescription = null,
                        tint = scheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp),
                    )
                }
            } else {
                CourseEnrolButton(
                    status = button,
                    accent = brand,
                    onEnrol = onSubscribe,
                    modifier = Modifier.testTag(OnboardingTestTags.elearningSubscribe(space.courseId)),
                )
            }
        }
    }
}

/** A picked course with no space on e-learning: the stage, the final exam, a course not set up yet. */
@Composable
private fun NoSpaceRow() {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = groupedShape(isFirst = true, isLast = true),
        color = scheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            IconTile(icon = Icons.Outlined.SearchOff, highlighted = false)
            Text(
                text = stringResource(R.string.course_space_none),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun IconTile(icon: ImageVector, highlighted: Boolean) {
    val scheme = MaterialTheme.colorScheme
    Box(
        modifier = Modifier
            .size(40.dp)
            .clip(RoundedCornerShape(13.dp))
            .background(if (highlighted) scheme.primary.copy(alpha = 0.16f) else scheme.surfaceContainerHighest),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = if (highlighted) scheme.accentMark(tint = 0.16f) else scheme.onSurfaceVariant,
            modifier = Modifier.size(20.dp),
        )
    }
}

private val MoodleSpaceRole.icon: ImageVector
    get() = when (this) {
        MoodleSpaceRole.Base -> Icons.AutoMirrored.Rounded.MenuBook
        MoodleSpaceRole.Module -> Icons.AutoMirrored.Rounded.LibraryBooks
        MoodleSpaceRole.Variant -> Icons.Rounded.Groups
    }

private val ElearningSpaceStatus.label: Int
    get() = when (this) {
        ElearningSpaceStatus.Enrolled -> R.string.course_space_enrolled
        ElearningSpaceStatus.Subscribing -> R.string.onboarding_elearning_courses_subscribing
        ElearningSpaceStatus.Failed -> R.string.onboarding_elearning_courses_failed
        ElearningSpaceStatus.Open -> R.string.onboarding_elearning_courses_open
        ElearningSpaceStatus.Closed -> R.string.course_space_closed
    }

/** The catalog button's state for a space; a closed space has no button. */
private val ElearningSpaceStatus.enrolButton: EnrolmentStatus?
    get() = when (this) {
        ElearningSpaceStatus.Enrolled -> EnrolmentStatus.Enrolled
        ElearningSpaceStatus.Subscribing -> EnrolmentStatus.InProgress
        ElearningSpaceStatus.Failed -> EnrolmentStatus.Failed
        ElearningSpaceStatus.Open -> EnrolmentStatus.Idle
        ElearningSpaceStatus.Closed -> null
    }

/** Every kind of row: a stream of the student's, modules mid-subscription, a shared course, no space. */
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
        courseYear = 2,
        academicYear = 2025,
    ),
    CourseElearningSpaces(
        activityCode = "F1802Q151",
        name = "RICERCA OPERATIVA E PIANIFICAZIONE DELLE RISORSE",
        spaces = listOf(
            ElearningSpace(5, "2627-1-F1802Q151", "Ricerca operativa e pianificazione delle risorse", MoodleSpaceRole.Base, enrolment = ElearningEnrolment.Open, enrolInstanceId = 11, url = ""),
            ElearningSpace(
                6, "2627-1-F1802Q151-F1802Q15101", "Ricerca operativa", MoodleSpaceRole.Module, unitCode = "F1802Q15101",
                enrolment = ElearningEnrolment.Open, enrolInstanceId = 12, url = "",
            ),
            ElearningSpace(
                7, "2627-1-F1802Q151-F1802Q15102", "Pianificazione delle risorse", MoodleSpaceRole.Module, unitCode = "F1802Q15102",
                enrolment = ElearningEnrolment.Open, enrolInstanceId = 13, url = "",
            ),
        ),
        courseYear = 3,
        academicYear = 2026,
    ),
    CourseElearningSpaces(
        activityCode = "E3101Q142",
        name = "MATEMATICA II",
        spaces = listOf(
            ElearningSpace(8, "2627-2-E3101Q142", "Matematica II", MoodleSpaceRole.Base, enrolment = ElearningEnrolment.Enrolled, url = ""),
            ElearningSpace(4, "2627-1-ESM02Q005", "Analisi matematica II", MoodleSpaceRole.Base, host = true, enrolment = ElearningEnrolment.Closed, url = ""),
        ),
        courseYear = 2,
        academicYear = 2025,
    ),
    CourseElearningSpaces(
        activityCode = "E3101Q199",
        name = "PROVA FINALE",
        spaces = emptyList(),
        courseYear = 3,
        academicYear = 2026,
    ),
)

@Composable
private fun ElearningCoursesStepPreview(state: ElearningCoursesStepState) {
    OnboardingPreviewTheme {
        ElearningCoursesStepPage(
            state = state,
            applySystemBarPadding = false,
            onSubscribe = {},
            onSubscribeAll = {},
            onRetry = {},
            onContinue = {},
        )
    }
}

@OnboardingScreenPreviews
@Composable
private fun ElearningCoursesStepPagePreview() =
    ElearningCoursesStepPreview(ElearningCoursesStepState(courses = PreviewElearningCourses, subscribing = setOf(6), failed = setOf(7)))

@OnboardingScreenPreviews
@Composable
private fun ElearningCoursesStepPageLoadingPreview() =
    ElearningCoursesStepPreview(ElearningCoursesStepState(loading = true))

@OnboardingScreenPreviews
@Composable
private fun ElearningCoursesStepPageErrorPreview() =
    ElearningCoursesStepPreview(ElearningCoursesStepState(error = IOException()))
