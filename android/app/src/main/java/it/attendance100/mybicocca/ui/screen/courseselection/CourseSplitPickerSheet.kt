package it.attendance100.mybicocca.ui.screen.courseselection

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.model.courseselection.SplitOption
import it.attendance100.mybicocca.domain.model.courseselection.SplitOptions
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.ext.toDisplayCase

/**
 * The sheet a course row's split control opens: the lecture stream when the course has several,
 * then, for the stream chosen, its exercise group and its lab group when it has several of each.
 * Every part can stay on "Tutti": a course with nothing chosen shows all its lessons. The choice
 * is reported as the student makes it; "Fatto" just closes the sheet.
 */
@Composable
fun CourseSplitPickerSheet(
    course: SelectableCourse,
    currentAcademicYear: Int,
    choice: SplitChoice,
    onChoiceChange: (SplitChoice) -> Unit,
    onDismiss: () -> Unit,
) {
    val options = remember(course, currentAcademicYear) { SplitOptions.of(course.shownEdition(currentAcademicYear)) }
    PredictiveModalBottomSheet(onDismiss = onDismiss) {
        CourseSplitPickerContent(
            title = course.course.name.toDisplayCase(),
            options = options,
            choice = options.sanitize(choice),
            onChoiceChange = onChoiceChange,
            onDone = onDismiss,
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CourseSplitPickerContent(
    title: String,
    options: SplitOptions,
    choice: SplitChoice,
    onChoiceChange: (SplitChoice) -> Unit,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val exerciseGroups = options.exerciseGroups(choice.stream)
    val labGroups = options.labGroups(choice.stream)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .testTag(CourseSelectionTestTags.SPLIT_PICKER),
    ) {
        Column(modifier = Modifier.padding(horizontal = 24.dp)) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleLargeEmphasized,
                fontWeight = FontWeight.SemiBold,
                color = scheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = stringResource(R.string.course_selection_picker_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp, bottom = 8.dp),
            )
        }
        Column(
            modifier = Modifier
                .weight(1f, fill = false)
                .heightIn(max = 460.dp)
                .verticalScroll(rememberScrollState()),
        ) {
            if (options.streams.isNotEmpty()) {
                SplitSection(
                    title = stringResource(R.string.course_selection_picker_stream),
                    options = options.streams,
                    selected = choice.stream,
                    // The groups belong to a stream: changing it lets go of the ones chosen for the other.
                    onSelect = { onChoiceChange(SplitChoice(stream = it)) },
                )
            }
            if (exerciseGroups.isNotEmpty()) {
                SplitSection(
                    title = stringResource(R.string.course_selection_picker_exercise),
                    options = exerciseGroups,
                    selected = choice.exerciseGroup,
                    onSelect = { onChoiceChange(choice.copy(exerciseGroup = it)) },
                )
            }
            if (labGroups.isNotEmpty()) {
                SplitSection(
                    title = stringResource(R.string.course_selection_picker_lab),
                    options = labGroups,
                    selected = choice.labGroup,
                    onSelect = { onChoiceChange(choice.copy(labGroup = it)) },
                )
            }
        }
        Button(
            onClick = { haptic.tap(); onDone() },
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp)
                .padding(top = 12.dp, bottom = 20.dp)
                .heightIn(min = 52.dp)
                .testTag(CourseSelectionTestTags.SPLIT_PICKER_DONE),
        ) {
            Text(
                text = stringResource(R.string.course_selection_picker_done),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

/** One part of the choice: a titled group of radio rows, "Tutti" first. */
@Composable
private fun SplitSection(
    title: String,
    options: List<SplitOption>,
    selected: String?,
    onSelect: (String?) -> Unit,
) {
    val haptic = rememberHapticManager()
    Text(
        text = title,
        style = MaterialTheme.typography.titleSmall,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier
            .padding(horizontal = 24.dp)
            .padding(top = 12.dp, bottom = 2.dp)
            .semantics { heading() },
    )
    Column(modifier = Modifier.selectableGroup()) {
        (listOf<SplitOption?>(null) + options).forEach { option ->
            val isSelected = option?.code == selected
            ListItem(
                headlineContent = {
                    Text(option?.label?.text() ?: stringResource(R.string.course_selection_picker_all))
                },
                leadingContent = { RadioButton(selected = isSelected, onClick = null) },
                colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                modifier = Modifier
                    .selectable(
                        selected = isSelected,
                        role = Role.RadioButton,
                        onClick = { haptic.feather(); onSelect(option?.code) },
                    )
                    .padding(horizontal = 8.dp)
                    .testTag(CourseSelectionTestTags.splitOption(option?.code)),
            )
        }
    }
}

