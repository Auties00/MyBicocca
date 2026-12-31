package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.calendar.CalendarLinkError
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarCourse
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPair
import it.attendance100.mybicocca.ui.component.button.PairButtonLabel
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.modal.LocalFixedHeightSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarShare.externalCalendarCourseDetail
import it.attendance100.mybicocca.ui.theme.accentText

object CalendarImportTestTags {
    const val ROOT = "calendar_import_root"
    const val NAME = "calendar_import_name"
    const val LABEL = "calendar_import_label"
    const val ADD = "calendar_import_add"
    const val ERROR = "calendar_import_error"
    fun course(code: String) = "calendar_import_course_$code"
}

/** Header of the preview: what it is, then the calendar's programme and year once known. */
@Composable
fun calendarImportHeader(state: CalendarImportState?): SheetHeaderSpec {
    val calendar = state?.calendar
    return SheetHeaderSpec(
        title = stringResource(R.string.calendar_import_title),
        subtitle = calendar?.let {
            stringResource(
                R.string.calendar_import_subtitle,
                state.programme?.name ?: it.programmeCode,
                "${it.academicYear}/${(it.academicYear + 1) % 100}",
            )
        },
    )
}

/**
 * The preview of a shared calendar opened from a link or a QR code ([SheetRoute.CalendarImport]):
 * its name, which the student may change, what it shows, and its courses with the splits the
 * sharer chose, each with this week's lesson days and how it sits with the student's own week.
 * Adding it puts it beside the account's. A link that opens no calendar says why.
 */
@Composable
fun CalendarImportPage(
    state: CalendarImportState?,
    onNameChange: (String) -> Unit,
    onAdd: () -> Unit,
    onCancel: () -> Unit,
    onLabelChange: ((String) -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    val fixedHeight = LocalFixedHeightSheet.current
    val error = state?.error
    if (state == null) return
    if (error != null) {
        Column(
            modifier = Modifier
                .then(if (fixedHeight) Modifier.fillMaxSize() else Modifier.fillMaxWidth())
                .padding(24.dp)
                .testTag(CalendarImportTestTags.ERROR),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = scheme.error, modifier = Modifier.size(32.dp))
            Spacer(Modifier.height(12.dp))
            Text(
                text = stringResource(error.messageRes()),
                style = MaterialTheme.typography.bodyLarge,
                textAlign = TextAlign.Center,
            )
        }
        return
    }
    val calendar = state.calendar ?: return
    Column(
        modifier = Modifier
            .then(if (fixedHeight) Modifier.fillMaxSize() else Modifier.fillMaxWidth())
            .testTag(CalendarImportTestTags.ROOT),
    ) {
        Column(
            modifier = Modifier
                .weight(1f, fill = fixedHeight)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            OutlinedTextField(
                value = state.name,
                onValueChange = onNameChange,
                label = { Text(stringResource(R.string.calendars_editor_name)) },
                singleLine = true,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag(CalendarImportTestTags.NAME),
                colors = accentFieldColors(),
            )
            if (onLabelChange != null) {
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = state.label,
                    onValueChange = onLabelChange,
                    label = { Text(stringResource(R.string.calendars_editor_label)) },
                    placeholder = { Text(stringResource(R.string.calendars_editor_label_placeholder)) },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag(CalendarImportTestTags.LABEL),
                    colors = accentFieldColors(),
                )
            }
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                IncludeChip(stringResource(R.string.calendars_lessons))
                if (calendar.include.exams) IncludeChip(stringResource(R.string.calendars_exam_dates))
            }
            Spacer(Modifier.height(12.dp))
            Text(
                text = stringResource(R.string.calendar_import_courses, calendar.courses.size),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = scheme.accentText(),
                modifier = Modifier.padding(start = 8.dp, bottom = 8.dp),
            )
            calendar.courses.forEachIndexed { index, course ->
                CourseRow(
                    course = course,
                    calendarProgramme = calendar.programmeCode,
                    summary = state.lessonSummary[course.activityCode],
                    fit = state.fits[course.activityCode],
                    first = index == 0,
                    last = index == calendar.courses.lastIndex,
                )
            }
            Spacer(Modifier.height(12.dp))
            Row(modifier = Modifier.padding(horizontal = 8.dp), verticalAlignment = Alignment.Top) {
                Icon(Icons.Outlined.Lock, contentDescription = null, tint = scheme.onSurfaceVariant, modifier = Modifier.size(16.dp))
                Spacer(Modifier.size(8.dp))
                Text(
                    text = stringResource(R.string.calendar_import_privacy),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            }
            state.addError?.let {
                Spacer(Modifier.height(8.dp))
                Text(stringResource(it.friendlyMessage()), color = scheme.error, style = MaterialTheme.typography.bodySmall)
            }
        }
        ConnectedButtonPair(
            secondary = { PairButtonLabel(stringResource(R.string.common_cancel)) },
            onSecondary = onCancel,
            primary = { PairButtonLabel(stringResource(R.string.calendar_import_add)) },
            onPrimary = onAdd,
            primaryEnabled = state.canAdd,
            modifier = Modifier
                .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp)
                .testTag(CalendarImportTestTags.ADD),
        )
    }
}

@Composable
private fun IncludeChip(label: String) {
    AssistChip(
        onClick = {},
        label = { Text(label) },
        colors = AssistChipDefaults.assistChipColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
        border = null,
    )
}

@Composable
private fun CourseRow(
    course: ExternalCalendarCourse,
    calendarProgramme: String,
    summary: String?,
    fit: CourseFit?,
    first: Boolean,
    last: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        color = scheme.surfaceContainer,
        shape = segmentedShape(first, last),
        modifier = Modifier
            .fillMaxWidth()
            .testTag(CalendarImportTestTags.course(course.activityCode)),
    ) {
        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
            Text(course.name, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
            val details = listOfNotNull(
                externalCalendarCourseDetail(course),
                summary,
                course.programmeCode?.takeIf { it != calendarProgramme }?.let { stringResource(R.string.calendar_import_from_programme, it) },
                stringResource(R.string.calendar_import_shared_units).takeIf { course.unitIds.isNotEmpty() },
            )
            if (details.isNotEmpty()) {
                Text(details.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
            }
            when (fit) {
                CourseFit.AlreadyThere -> Text(
                    stringResource(R.string.calendar_import_already),
                    style = MaterialTheme.typography.labelMedium,
                    color = scheme.accentText(),
                )
                is CourseFit.Overlaps -> Text(
                    stringResource(R.string.calendar_import_overlaps, fit.title),
                    style = MaterialTheme.typography.labelMedium,
                    color = scheme.accentText(scheme.tertiary),
                )
                null -> Unit
            }
        }
    }
}

/** Why a link opens no calendar, in the student's words. */
fun CalendarLinkError.messageRes(): Int = when (this) {
    CalendarLinkError.MALFORMED -> R.string.calendar_import_error_malformed
    CalendarLinkError.NEWER_VERSION -> R.string.calendar_import_error_newer
    CalendarLinkError.EMPTY -> R.string.calendar_import_error_empty
}
