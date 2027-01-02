package it.attendance100.mybicocca.ui.screen.courseselection

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.model.courseselection.SplitOption
import it.attendance100.mybicocca.domain.model.courseselection.SplitOptions
import it.attendance100.mybicocca.ui.component.button.MorphKnob
import it.attendance100.mybicocca.ui.component.button.PrimaryActionButton
import it.attendance100.mybicocca.ui.component.directory.SegmentedTile
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.ext.italianTitleCase
import it.attendance100.mybicocca.ui.theme.accentText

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
    PredictiveModalBottomSheet(onDismiss = onDismiss, height = SheetHeight.WrapContent) {
        SheetPage(
            header = SheetHeaderSpec(
                title = italianTitleCase(course.course.name),
                subtitle = stringResource(R.string.course_selection_picker_subtitle),
                showBack = false,
            ),
        ) {
            CourseSplitPickerContent(
                options = options,
                choice = options.sanitize(choice),
                onChoiceChange = onChoiceChange,
                onDone = onDismiss,
            )
        }
    }
}

@Composable
internal fun CourseSplitPickerContent(
    options: SplitOptions,
    choice: SplitChoice,
    onChoiceChange: (SplitChoice) -> Unit,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val exerciseGroups = options.exerciseGroups(choice.stream)
    val labGroups = options.labGroups(choice.stream)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .testTag(CourseSelectionTestTags.SPLIT_PICKER),
    ) {
        Column(
            modifier = Modifier
                .weight(1f, fill = false)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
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
        PrimaryActionButton(
            text = stringResource(R.string.course_selection_picker_done),
            onClick = onDone,
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 20.dp)
                .testTag(CourseSelectionTestTags.SPLIT_PICKER_DONE),
        )
    }
}

/** One part of the choice: a titled group of single-choice tiles, "Tutti" first. */
@Composable
private fun SplitSection(
    title: String,
    options: List<SplitOption>,
    selected: String?,
    onSelect: (String?) -> Unit,
) {
    Text(
        text = title,
        style = MaterialTheme.typography.labelLarge,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.accentText(),
        modifier = Modifier
            .padding(start = 8.dp, top = 12.dp, bottom = 8.dp)
            .semantics { heading() },
    )
    val all = listOf<SplitOption?>(null) + options
    Column(modifier = Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        all.forEachIndexed { index, option ->
            val isSelected = option?.code == selected
            SegmentedTile(
                isFirst = index == 0,
                isLast = index == all.lastIndex,
                title = option?.label?.text() ?: stringResource(R.string.course_selection_picker_all),
                onClick = { onSelect(option?.code) },
                role = Role.RadioButton,
                trailing = {
                    Spacer(Modifier.width(10.dp))
                    MorphKnob(checked = isSelected, uncheckedIcon = null)
                },
                modifier = Modifier
                    .semantics { this.selected = isSelected }
                    .testTag(CourseSelectionTestTags.splitOption(option?.code)),
            )
        }
    }
}
