package it.attendance100.mybicocca.ui.screen.calendar.subscreen.folderShare

import android.content.ClipData
import android.content.Intent
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.FolderCourse
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.image.QrCodeImage
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import kotlinx.coroutines.launch

object FolderShareTestTags {
    const val ROOT = "folder_share_root"
    const val EXAMS = "folder_share_exams"
    const val NEXT = "folder_share_next"
    const val QR = "folder_share_qr"
    const val COPY = "folder_share_copy"
    const val SEND = "folder_share_send"
    fun course(code: String) = "folder_share_course_$code"
}

/** Header of the share: the folder's name, then which of the two steps is showing. */
@Composable
fun folderShareHeader(state: FolderShareState?): SheetHeaderSpec = SheetHeaderSpec(
    title = state?.folder?.name?.let { stringResource(R.string.folder_share_title, it) } ?: stringResource(R.string.calendars_share),
    subtitle = stringResource(if (state?.onCode == true) R.string.folder_share_step_code else R.string.folder_share_step_choose),
)

/**
 * Sharing a folder ([SheetRoute.FolderShare]) in two steps. First what goes in: lessons always,
 * exam dates if the student wants, and which courses, all of them to start with. Then the link
 * and its QR code, big enough for the person beside to read, with the system share sheet and a
 * copy of the link. The link holds the folder itself: nothing is kept on a server.
 */
@Composable
fun FolderSharePage(
    state: FolderShareState?,
    onToggleCourse: (String) -> Unit,
    onToggleAll: () -> Unit,
    onExamsChange: (Boolean) -> Unit,
    onNext: () -> Unit,
    onRetry: () -> Unit,
    onCopied: () -> Unit,
) {
    val folder = state?.folder
    when {
        state == null || state.loading -> SheetLoadingIndicator(
            label = stringResource(R.string.common_loading),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 240.dp),
        )
        state.error != null -> Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(stringResource(state.error.friendlyMessage()), style = MaterialTheme.typography.bodyMedium)
            Spacer(Modifier.height(12.dp))
            RetryButton(onClick = onRetry)
        }
        folder == null || folder.courses.isEmpty() -> Text(
            text = stringResource(R.string.folder_share_no_courses),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(24.dp),
        )
        else -> AnimatedContent(targetState = state.onCode, label = "folder_share_step") { onCode ->
            if (onCode) CodeStep(state, onCopied) else ChooseStep(state, onToggleCourse, onToggleAll, onExamsChange, onNext)
        }
    }
}

@Composable
private fun ChooseStep(
    state: FolderShareState,
    onToggleCourse: (String) -> Unit,
    onToggleAll: () -> Unit,
    onExamsChange: (Boolean) -> Unit,
    onNext: () -> Unit,
) {
    val folder = state.folder ?: return
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    Column(modifier = Modifier.testTag(FolderShareTestTags.ROOT)) {
        Column(
            modifier = Modifier
                .weight(1f, fill = false)
                .heightIn(max = 560.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            SectionLabel(stringResource(R.string.folder_share_what))
            ToggleRow(
                title = stringResource(R.string.calendars_lessons),
                subtitle = stringResource(R.string.folder_share_lessons_description),
                checked = true,
                enabled = false,
                onChange = {},
                first = true,
                last = false,
            )
            ToggleRow(
                title = stringResource(R.string.calendars_exam_dates),
                subtitle = stringResource(R.string.folder_share_exams_description),
                checked = state.exams,
                enabled = true,
                onChange = onExamsChange,
                first = false,
                last = true,
                modifier = Modifier.testTag(FolderShareTestTags.EXAMS),
            )
            Spacer(Modifier.height(12.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                SectionLabel(
                    stringResource(R.string.folder_share_courses, state.chosen.size, folder.courses.size),
                    modifier = Modifier.weight(1f),
                )
                TextButton(onClick = { haptic.tap(); onToggleAll() }) {
                    Text(stringResource(if (state.chosen.size == folder.courses.size) R.string.folder_share_none else R.string.folder_share_all))
                }
            }
            folder.courses.forEachIndexed { index, course ->
                CourseRow(
                    course = course,
                    checked = course.activityCode in state.chosen,
                    onToggle = { onToggleCourse(course.activityCode) },
                    first = index == 0,
                    last = index == folder.courses.lastIndex,
                )
            }
            Spacer(Modifier.height(12.dp))
            Text(
                text = stringResource(R.string.folder_share_note),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 8.dp),
            )
        }
        Button(
            onClick = { haptic.tap(); onNext() },
            enabled = state.chosen.isNotEmpty(),
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp)
                .height(52.dp)
                .testTag(FolderShareTestTags.NEXT),
        ) {
            Text(stringResource(R.string.folder_share_next), fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
private fun CodeStep(state: FolderShareState, onCopied: () -> Unit) {
    val shared = state.shared ?: return
    val link = state.link ?: return
    val haptic = rememberHapticManager()
    val context = LocalContext.current
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    val scheme = MaterialTheme.colorScheme
    val count = shared.courses.size
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp)
            .padding(bottom = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = pluralStringResource(
                if (shared.include.exams) R.plurals.folder_share_summary_exams else R.plurals.folder_share_summary_lessons,
                count,
                count,
            ),
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.SemiBold,
        )
        Spacer(Modifier.height(16.dp))
        QrCodeImage(
            text = link,
            description = stringResource(R.string.folder_share_qr_description),
            modifier = Modifier
                .widthIn(max = 300.dp)
                .fillMaxWidth()
                .testTag(FolderShareTestTags.QR),
        )
        Spacer(Modifier.height(16.dp))
        Surface(color = scheme.surfaceContainer, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
                Text(stringResource(R.string.folder_share_link), style = MaterialTheme.typography.labelMedium, color = scheme.onSurfaceVariant)
                Text(
                    text = link,
                    style = MaterialTheme.typography.bodySmall,
                    fontFamily = FontFamily.Monospace,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Spacer(Modifier.height(16.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            FilledTonalButton(
                onClick = {
                    haptic.tap()
                    scope.launch {
                        clipboard.setClipEntry(ClipEntry(ClipData.newPlainText(shared.name, link)))
                        onCopied()
                    }
                },
                modifier = Modifier
                    .weight(1f)
                    .height(52.dp)
                    .testTag(FolderShareTestTags.COPY),
            ) {
                Icon(Icons.Outlined.ContentCopy, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.folder_share_copy))
            }
            Button(
                onClick = {
                    haptic.tap()
                    val send = Intent(Intent.ACTION_SEND)
                        .setType("text/plain")
                        .putExtra(Intent.EXTRA_SUBJECT, shared.name)
                        .putExtra(Intent.EXTRA_TEXT, link)
                    runCatching { context.startActivity(Intent.createChooser(send, null)) }
                },
                modifier = Modifier
                    .weight(1f)
                    .height(52.dp)
                    .testTag(FolderShareTestTags.SEND),
            ) {
                Icon(Icons.Outlined.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.calendars_share))
            }
        }
        Spacer(Modifier.height(12.dp))
        Text(
            text = stringResource(R.string.folder_share_footer),
            style = MaterialTheme.typography.bodySmall,
            color = scheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun SectionLabel(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        style = MaterialTheme.typography.titleSmall,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.primary,
        modifier = modifier.padding(start = 8.dp, top = 8.dp, bottom = 8.dp),
    )
}

@Composable
private fun ToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    enabled: Boolean,
    onChange: (Boolean) -> Unit,
    first: Boolean,
    last: Boolean,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainer,
        shape = segmentedShape(first, last),
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (enabled) {
                Switch(checked = checked, onCheckedChange = { haptic.feather(); onChange(it) })
            } else {
                // A disabled switch reads as off in dark theme; what cannot change is just stated.
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Outlined.Check,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(18.dp),
                    )
                    Text(
                        text = stringResource(R.string.folder_share_always_included),
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(start = 6.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun CourseRow(course: FolderCourse, checked: Boolean, onToggle: () -> Unit, first: Boolean, last: Boolean) {
    val haptic = rememberHapticManager()
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainer,
        shape = segmentedShape(first, last),
        modifier = Modifier
            .fillMaxWidth()
            .testTag(FolderShareTestTags.course(course.activityCode)),
    ) {
        Row(
            modifier = Modifier
                .clickable { haptic.tap(); onToggle() }
                .padding(start = 8.dp, end = 16.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Checkbox(checked = checked, onCheckedChange = { haptic.tap(); onToggle() })
            Column(modifier = Modifier.weight(1f)) {
                Text(course.name, style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                folderCourseDetail(course)?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

/** What else a folder's course says: its year, the stream and groups chosen. */
@Composable
fun folderCourseDetail(course: FolderCourse): String? {
    val parts = listOfNotNull(
        course.courseYear.takeIf { it > 0 }?.let { stringResource(R.string.folder_course_year, it) },
        course.stream?.let { stringResource(R.string.folder_course_stream, it) },
        course.exerciseGroup?.let { stringResource(R.string.folder_course_exercise_group, it) },
        course.labGroup?.let { stringResource(R.string.folder_course_lab_group, it) },
    )
    return parts.joinToString(" · ").ifEmpty { null }
}
