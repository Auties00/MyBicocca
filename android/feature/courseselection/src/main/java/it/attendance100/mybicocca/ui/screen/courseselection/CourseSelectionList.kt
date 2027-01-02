package it.attendance100.mybicocca.ui.screen.courseselection

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.shimmer.ShimmerBounds
import it.attendance100.mybicocca.ui.component.shimmer.rememberShimmer
import it.attendance100.mybicocca.ui.component.shimmer.shimmer
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.AddedCourse
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.CourseYear
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.model.courseselection.SplitControl
import it.attendance100.mybicocca.domain.model.courseselection.SplitLabel
import it.attendance100.mybicocca.domain.model.courseselection.academicYearLabel
import it.attendance100.mybicocca.domain.model.courseselection.splitControl
import it.attendance100.mybicocca.ui.component.button.MorphKnob
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.shimmer.ShimmerBox
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.ext.italianTitleCase
import it.attendance100.mybicocca.ui.screen.registry.theme.RegistryAccent
import it.attendance100.mybicocca.ui.screen.registry.theme.registryAccent
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.accentMark
import it.attendance100.mybicocca.ui.theme.accentText
import java.time.LocalDate

/**
 * The courses of a career with what the student chose so far: the list both onboarding's Courses
 * step and the calendar's "Manage courses" show. It stands for the states of the catalog behind
 * it: loading, the plan listed while its editions still load ([CourseCatalog.outline]), loaded,
 * and failed with a retry.
 *
 * @param containerColor The colour of whatever the list sits on; the sticky year headers are
 *   painted with it so rows scroll underneath them.
 * @param onAddCourse Opens the search for a course of another programme to add to a year; null
 *   leaves the action out of the year headers.
 */
@Composable
fun CourseSelectionContent(
    loading: Boolean,
    error: Throwable?,
    catalog: CourseCatalog?,
    draft: CourseSelectionDraft,
    containerColor: Color,
    onToggle: (String) -> Unit,
    onPickSplit: (SelectableCourse) -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    contentPadding: PaddingValues = PaddingValues(),
    onAddCourse: ((CourseYear) -> Unit)? = null,
    year: CourseYear? = null,
) {
    val failed = error != null && !loading
    when {
        // An outline is worth showing only while what completes it is on its way.
        catalog != null && catalog.courses.isNotEmpty() && !(catalog.outline && failed) -> CourseSelectionList(
            catalog = catalog,
            draft = draft,
            containerColor = containerColor,
            onToggle = onToggle,
            onPickSplit = onPickSplit,
            modifier = modifier,
            contentPadding = contentPadding,
            onAddCourse = onAddCourse,
            year = year,
        )

        catalog != null && !catalog.outline -> Box(modifier = modifier.padding(horizontal = 24.dp), contentAlignment = Alignment.Center) {
            SheetMessage(
                icon = Icons.Outlined.School,
                title = stringResource(R.string.course_selection_empty_title),
                body = stringResource(R.string.course_selection_empty_body),
                modifier = Modifier.testTag(CourseSelectionTestTags.EMPTY),
            )
        }

        error != null && !loading -> Box(modifier = modifier.padding(horizontal = 24.dp), contentAlignment = Alignment.Center) {
            SheetMessage(
                icon = Icons.Outlined.CloudOff,
                title = stringResource(R.string.course_selection_error_title),
                body = stringResource(error.friendlyMessage()),
                action = { RetryButton(onClick = onRetry) },
                modifier = Modifier.testTag(CourseSelectionTestTags.ERROR),
            )
        }

        else -> Box(modifier = modifier, contentAlignment = Alignment.Center) {
            SheetLoadingIndicator(
                label = stringResource(R.string.course_selection_loading),
                modifier = Modifier.testTag(CourseSelectionTestTags.LOADING),
            )
        }
    }
}

/**
 * The courses grouped under their year of course, each year with its academic year and, where a
 * course of another programme can join it, the action that adds one. A year's courses are the
 * connected tiles the study plan uses: the check, the course's name over where the student stands
 * with it, and the split control. While the catalog is an outline the tiles cannot be touched and
 * a placeholder stands where the split control will be. The same placeholder stands on a course
 * whose timetable is still being read, which can be checked meanwhile.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun CourseSelectionList(
    catalog: CourseCatalog,
    draft: CourseSelectionDraft,
    containerColor: Color,
    onToggle: (String) -> Unit,
    onPickSplit: (SelectableCourse) -> Unit,
    modifier: Modifier = Modifier,
    contentPadding: PaddingValues = PaddingValues(),
    onAddCourse: ((CourseYear) -> Unit)? = null,
    year: CourseYear? = null,
) {
    val years = remember(catalog, year) { year?.let(::listOf) ?: catalog.years }
    val showYearHeaders = year == null
    LazyColumn(
        modifier = modifier.testTag(CourseSelectionTestTags.LIST),
        contentPadding = contentPadding,
    ) {
        if (catalog.outline) {
            item(key = "details", contentType = "details") { DetailsLoadingRow(Modifier.animateItem()) }
        }
        years.forEach { currentYear ->
            if (showYearHeaders) {
                stickyHeader(key = "year-${currentYear.courseYear}", contentType = "year") {
                    CourseYearHeader(
                        year = currentYear,
                        containerColor = containerColor,
                        onAddCourse = onAddCourse?.takeIf { catalog.acceptsAddedCourses(currentYear) }?.let { add -> { add(currentYear) } },
                    )
                }
            }
            itemsIndexed(items = currentYear.courses, key = { _, course -> course.activityCode }, contentType = { _, _ -> "course" }) { index, course ->
                CourseTile(
                    course = course,
                    currentYear = catalog.currentAcademicYear,
                    pending = catalog.outline,
                    splitPending = course.activityCode in catalog.pendingSplits,
                    checked = draft.isChecked(course.activityCode),
                    control = course.splitControl(catalog.currentAcademicYear, draft.splitOf(course.activityCode)),
                    isFirst = index == 0,
                    isLast = index == currentYear.courses.lastIndex,
                    onToggle = { onToggle(course.activityCode) },
                    onPickSplit = { onPickSplit(course) },
                    modifier = Modifier
                        .animateItem()
                        .padding(horizontal = 16.dp)
                        .padding(bottom = if (index == currentYear.courses.lastIndex) 0.dp else 2.dp),
                )
            }
        }
    }
}

/** Says, above an outline, that the rest of each course is on its way. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun DetailsLoadingRow(modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 24.dp, vertical = 6.dp)
            .testTag(CourseSelectionTestTags.DETAILS_LOADING),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        LoadingIndicator(modifier = Modifier.size(24.dp))
        Spacer(Modifier.width(10.dp))
        Text(
            text = stringResource(R.string.course_selection_loading_details),
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun CourseYearHeader(year: CourseYear, containerColor: Color, onAddCourse: (() -> Unit)?) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val label = courseYearLabel(year.courseYear)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(containerColor)
            .heightIn(min = 52.dp)
            .padding(start = 24.dp, end = 12.dp, top = 4.dp)
            .testTag(CourseSelectionTestTags.year(year.courseYear)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.SemiBold,
            color = scheme.accentText(),
            modifier = Modifier.semantics { heading() },
        )
        if (year.academicYear > 0) {
            Spacer(Modifier.width(8.dp))
            Text(
                text = academicYearLabel(year.academicYear),
                style = MaterialTheme.typography.labelMedium,
                color = scheme.onSurfaceVariant,
            )
        }
        Spacer(Modifier.weight(1f))
        if (onAddCourse != null) {
            val description = stringResource(R.string.course_selection_add_to, label)
            TextButton(
                onClick = { haptic.tap(); onAddCourse() },
                contentPadding = PaddingValues(start = 10.dp, end = 14.dp),
                modifier = Modifier
                    .semantics { contentDescription = description }
                    .testTag(CourseSelectionTestTags.addCourse(year.courseYear)),
            ) {
                Icon(imageVector = Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(text = stringResource(R.string.course_selection_add), style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}

@Composable
private fun CourseTile(
    course: SelectableCourse,
    currentYear: Int,
    pending: Boolean,
    splitPending: Boolean,
    checked: Boolean,
    control: SplitControl,
    isFirst: Boolean,
    isLast: Boolean,
    onToggle: () -> Unit,
    onPickSplit: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val name = italianTitleCase(course.course.name)
    Surface(
        color = scheme.surfaceContainer,
        contentColor = scheme.onSurface,
        shape = segmentedShape(isFirst = isFirst, isLast = isLast),
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .toggleable(
                    value = checked,
                    enabled = !pending,
                    role = Role.Checkbox,
                    onValueChange = { haptic.feather(); onToggle() },
                )
                .heightIn(min = 64.dp)
                .padding(start = 12.dp, end = 8.dp, top = 10.dp, bottom = 10.dp)
                .testTag(CourseSelectionTestTags.course(course.activityCode)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            MorphKnob(
                checked = checked,
                modifier = Modifier
                    .alpha(if (pending) PENDING_ALPHA else 1f)
                    .testTag(CourseSelectionTestTags.checkbox(course.activityCode)),
            )
            Spacer(Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = name,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (course.course.status == CourseStatus.Passed) {
                        Icon(
                            imageVector = Icons.Filled.CheckCircle,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.accentMark(registryAccent(RegistryAccent.Success)),
                            modifier = Modifier.size(14.dp),
                        )
                        Spacer(Modifier.width(4.dp))
                    }
                    if (course.course.added) {
                        AddedBadge()
                        Spacer(Modifier.width(6.dp))
                    }
                    Text(
                        text = course.supportingLabel(currentYear, detailed = !pending),
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Spacer(Modifier.width(8.dp))
            when {
                pending || splitPending -> ShimmerBox(
                    modifier = Modifier
                        .padding(end = 6.dp)
                        .shimmer(rememberShimmer(ShimmerBounds.Window))
                        .size(width = 52.dp, height = 24.dp),
                    shape = CircleShape,
                )
                control == SplitControl.NoLessons -> Unit
                control == SplitControl.Single -> Text(
                    text = stringResource(R.string.course_selection_split_single),
                    style = MaterialTheme.typography.labelLarge,
                    color = scheme.onSurfaceVariant,
                    modifier = Modifier
                        .padding(horizontal = 10.dp)
                        .testTag(CourseSelectionTestTags.split(course.activityCode)),
                )
                else -> SplitPill(
                    control = control,
                    emphasized = checked,
                    courseName = name,
                    onClick = { haptic.tap(); onPickSplit() },
                    modifier = Modifier.testTag(CourseSelectionTestTags.split(course.activityCode)),
                )
            }
        }
    }
}

/** Marks a course the student added from another programme. */
@Composable
private fun AddedBadge() {
    val scheme = MaterialTheme.colorScheme
    Text(
        text = stringResource(R.string.course_selection_added),
        style = MaterialTheme.typography.labelSmall,
        fontWeight = FontWeight.SemiBold,
        color = scheme.onTertiaryContainer,
        modifier = Modifier
            .background(scheme.tertiaryContainer, CircleShape)
            .padding(horizontal = 7.dp, vertical = 2.dp),
    )
}

/**
 * The split of a course that has one to choose: the chosen split, or "Scegli" until there is one.
 * "Scegli" stands out only on a checked course, where the choice changes what the calendar shows.
 */
@Composable
private fun SplitPill(
    control: SplitControl,
    emphasized: Boolean,
    courseName: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val chosen = control as? SplitControl.Chosen
    val label = chosen?.labels
        ?.map { part -> part.text(short = part is SplitLabel.Group && chosen.labels.size > 1) }
        ?.joinToString(" · ")
        ?: stringResource(R.string.course_selection_split_choose)
    val action = stringResource(R.string.course_selection_split_change, courseName)
    val prompt = chosen == null && emphasized
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = if (prompt) scheme.primaryContainer else scheme.surfaceContainerHighest,
        contentColor = if (prompt) scheme.onPrimaryContainer else scheme.onSurface,
        modifier = modifier.semantics { contentDescription = "$label. $action" },
    ) {
        Row(
            modifier = Modifier
                .heightIn(min = 36.dp)
                .padding(start = 14.dp, end = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelLarge,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.widthIn(max = 116.dp),
            )
            Icon(imageVector = Icons.Rounded.ArrowDropDown, contentDescription = null, modifier = Modifier.size(20.dp))
        }
    }
}

private const val PENDING_ALPHA = 0.38f

/** A small catalog that shows every kind of row: used by this file's and the steps' previews. */
fun previewCourseCatalog(): CourseCatalog {
    fun partition(code: String, description: String, areaId: Long, start: LocalDate) =
        CoursePartition(code = code, description = description, periodCode = "S1", areaId = areaId, start = start)

    fun course(
        code: String,
        name: String,
        year: Int,
        offerYear: Int,
        status: CourseStatus,
        grade: Int? = null,
        partitions: List<CoursePartition> = listOf(partition("N0", "Nessun partizionamento", code.hashCode().toLong(), LocalDate.of(offerYear, 10, 1))),
    ) = SelectableCourse(
        course = PlanCourse(code, name, year, offerYear, "E3101Q", status, grade),
        editions = mapOf(offerYear to CourseEdition(offerYear, partitions)),
    )

    val start = LocalDate.of(2026, 10, 1)
    return CourseCatalog(
        careerId = CareerId(1L),
        currentAcademicYear = 2026,
        today = LocalDate.of(2026, 12, 3),
        courses = listOf(
            course("E3101Q101", "PROGRAMMAZIONE 1", 1, 2024, CourseStatus.Passed, grade = 28),
            course("E3101Q103", "ANALISI MATEMATICA", 1, 2024, CourseStatus.Attended),
            course(
                "E3101Q130", "FISICA", 2, 2025, CourseStatus.Attended,
                partitions = listOf(
                    partition("T1", "T1 FRONTALE TURNO 1", 1L, LocalDate.of(2025, 10, 1)),
                    partition("T2", "T2 FRONTALE TURNO 2", 2L, LocalDate.of(2025, 10, 1)),
                ),
            ),
            course(
                "E3101Q117", "RICERCA OPERATIVA E PIANIFICAZIONE DELLE RISORSE", 3, 2026, CourseStatus.Planned,
                partitions = listOf(
                    partition("T1", "T1 FRONTALE TURNO 1", 3L, start),
                    partition("T2", "T2 FRONTALE TURNO 2", 4L, start),
                    partition("T1GEA", "T1GEA ESER TURNO 1 GRUPPO A", 5L, start),
                    partition("T1GEB", "T1GEB ESER TURNO 1 GRUPPO B", 6L, start),
                ),
            ),
            course("E3101Q128", "INGEGNERIA DEL SOFTWARE", 3, 2026, CourseStatus.Planned),
            course("E3101Q199", "PROVA FINALE", 3, 2026, CourseStatus.NotStarted, partitions = emptyList()),
        ),
    ).adding(
        AddedCourse("E4104B012", "BASI DI DATI", 2025, "E4104B", "STATISTICA E GESTIONE DELLE INFORMAZIONI"),
        mapOf(2025 to CourseEdition(2025, listOf(partition("N0", "Nessun partizionamento", 9L, LocalDate.of(2025, 10, 1))))),
    )
}

@Preview(showBackground = true, widthDp = 390, heightDp = 720)
@Composable
private fun CourseSelectionListPreview() {
    val catalog = previewCourseCatalog()
    BicoccaTheme(dark = false) {
        CourseSelectionList(
            catalog = catalog,
            draft = CourseSelectionDraft.defaultOf(catalog)
                .check("E4104B012")
                .withSplit("E3101Q117", SplitChoice(stream = "T1", exerciseGroup = "T1GEA")),
            containerColor = MaterialTheme.colorScheme.surface,
            onToggle = {},
            onPickSplit = {},
            modifier = Modifier.fillMaxSize(),
            onAddCourse = {},
        )
    }
}
