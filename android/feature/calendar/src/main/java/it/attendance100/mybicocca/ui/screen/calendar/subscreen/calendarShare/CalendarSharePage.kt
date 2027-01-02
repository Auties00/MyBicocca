package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarShare

import android.content.ClipData
import android.content.Intent
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.CalendarGroupVisibility
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarCourse
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.image.QrCodeImage
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.theme.accentText
import kotlinx.coroutines.launch
import android.nfc.NfcAdapter
import androidx.activity.compose.LocalActivity
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import it.attendance100.mybicocca.core.nfc.NdefShare
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip

object CalendarShareTestTags {
    const val ROOT = "calendar_share_root"
    const val EXAMS = "calendar_share_exams"
    const val NEXT = "calendar_share_next"
    const val QR = "calendar_share_qr"
    const val COPY = "calendar_share_copy"
    const val SEND = "calendar_share_send"
    fun group(id: String) = "calendar_share_group_$id"
    fun groupSwitch(id: String) = "calendar_share_group_switch_$id"
    fun course(code: String) = "calendar_share_course_$code"
}

/** Header of the share: the account or calendar's name, then which of the two steps is showing. */
@Composable
fun calendarShareHeader(state: CalendarShareState?): SheetHeaderSpec = SheetHeaderSpec(
    title = state?.title?.let { stringResource(R.string.calendar_share_title, it) } ?: stringResource(R.string.calendars_share),
    subtitle = stringResource(if (state?.onCode == true) R.string.calendar_share_step_code else R.string.calendar_share_step_choose),
)

/**
 * Sharing an account or calendar ([SheetRoute.CalendarShare]) in two steps. First what will be
 * visible to the other person: lessons always, exam dates if toggled, and which careers and
 * courses to include. Then the link and its QR code, big enough for the person beside to read,
 * with the system share sheet and a copy of the link. The link holds the shared calendar itself:
 * nothing is kept on a server.
 */
@Composable
fun CalendarSharePage(
    state: CalendarShareState?,
    onToggleCourse: (ShareCourseKey) -> Unit,
    onToggleGroup: (String) -> Unit,
    onToggleAll: () -> Unit,
    onExamsChange: (Boolean) -> Unit,
    onNext: () -> Unit,
    onRetry: () -> Unit,
    onCopied: () -> Unit,
) {
    when {
        state == null || state.loading -> SheetLoadingIndicator(
            label = stringResource(R.string.common_loading),
            modifier = Modifier.fillMaxSize(),
        )
        state.error != null -> Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Text(stringResource(state.error.friendlyMessage()), style = MaterialTheme.typography.bodyMedium)
            Spacer(Modifier.height(12.dp))
            RetryButton(onClick = onRetry)
        }
        state.totalCourses == 0 -> Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(24.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = stringResource(R.string.calendar_share_no_courses),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        else -> AnimatedContent(
            targetState = state.onCode,
            modifier = Modifier.fillMaxSize(),
            label = "calendar_share_step",
        ) { onCode ->
            if (onCode) {
                CodeStep(state, onCopied)
            } else {
                ChooseStep(state, onToggleCourse, onToggleGroup, onToggleAll, onExamsChange, onNext)
            }
        }
    }
}

@Composable
private fun ChooseStep(
    state: CalendarShareState,
    onToggleCourse: (ShareCourseKey) -> Unit,
    onToggleGroup: (String) -> Unit,
    onToggleAll: () -> Unit,
    onExamsChange: (Boolean) -> Unit,
    onNext: () -> Unit,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val total = state.totalCourses
    Column(modifier = Modifier.fillMaxSize().testTag(CalendarShareTestTags.ROOT)) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .sheetScrollClip(aboveFooter = true)
                .verticalScroll(rememberScrollState())
                .padding(bottom = 8.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            SectionLabel(stringResource(R.string.calendar_share_what))
            ToggleRow(
                title = stringResource(R.string.calendars_lessons),
                subtitle = stringResource(R.string.calendar_share_lessons_description),
                checked = true,
                enabled = false,
                onChange = {},
                first = true,
                last = false,
            )
            ToggleRow(
                title = stringResource(R.string.calendars_exam_dates),
                subtitle = stringResource(R.string.calendar_share_exams_description),
                checked = state.exams,
                enabled = true,
                onChange = onExamsChange,
                first = false,
                last = true,
                modifier = Modifier.testTag(CalendarShareTestTags.EXAMS),
            )
            Spacer(Modifier.height(12.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                SectionLabel(
                    stringResource(R.string.calendar_share_courses, state.chosen.size, total),
                    modifier = Modifier.weight(1f),
                )
                TextButton(onClick = { haptic.tap(); onToggleAll() }) {
                    Text(stringResource(if (state.chosen.size == total) R.string.calendar_share_none else R.string.calendar_share_all))
                }
            }
            if (state.groups.size == 1) {
                val group = state.groups.first()
                group.courses.forEachIndexed { index, course ->
                    val key = ShareCourseKey(group.id, course.activityCode)
                    CourseRow(
                        course = course,
                        checked = key in state.chosen,
                        onToggle = { onToggleCourse(key) },
                        first = index == 0,
                        last = index == group.courses.lastIndex,
                    )
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    state.groups.forEach { group ->
                        ShareCareerGroupCard(
                            session = state.session,
                            group = group,
                            chosen = state.chosen,
                            onToggleGroup = { onToggleGroup(group.id) },
                            onToggleCourse = onToggleCourse,
                        )
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            Text(
                text = stringResource(R.string.calendar_share_note),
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
                .testTag(CalendarShareTestTags.NEXT),
        ) {
            Text(stringResource(R.string.calendar_share_next), fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
private fun ShareCareerGroupCard(
    session: String,
    group: ShareCareerGroup,
    chosen: Set<ShareCourseKey>,
    onToggleGroup: () -> Unit,
    onToggleCourse: (ShareCourseKey) -> Unit,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    var expanded by rememberSaveable(session, group.id) { mutableStateOf(group.kind == ShareGroupKind.CAREER && group.open) }
    val chevron by animateFloatAsState(if (expanded) 0f else -90f, label = "share_group_chevron")
    val chosenCount = group.courses.count { ShareCourseKey(group.id, it.activityCode) in chosen }
    val visibility = when {
        chosenCount == 0 -> CalendarGroupVisibility.NONE
        chosenCount == group.courses.size -> CalendarGroupVisibility.ALL
        else -> CalendarGroupVisibility.SOME
    }
    val stateLabel = when (group.kind) {
        ShareGroupKind.PROGRAMME -> stringResource(R.string.calendars_programme)
        ShareGroupKind.CAREER -> stringResource(if (group.open) R.string.career_state_active else R.string.career_state_inactive)
    }
    val summary = stringResource(R.string.calendar_share_career_summary, stateLabel, chosenCount, group.courses.size)
    val foldLabel = stringResource(
        if (expanded) R.string.calendars_group_collapse else R.string.calendars_group_expand,
        group.name,
    )
    val switchLabel = stringResource(R.string.calendar_share_group_visibility, group.name)

    Surface(
        color = scheme.surfaceContainer,
        contentColor = scheme.onSurface,
        shape = RoundedCornerShape(24.dp),
        modifier = Modifier
            .fillMaxWidth()
            .testTag(CalendarShareTestTags.group(group.id)),
    ) {
        Column {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClickLabel = foldLabel) { haptic.tap(); expanded = !expanded }
                    .padding(start = 12.dp, end = 12.dp, top = 10.dp, bottom = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    imageVector = Icons.Rounded.ExpandMore,
                    contentDescription = null,
                    tint = scheme.onSurfaceVariant,
                    modifier = Modifier
                        .size(22.dp)
                        .rotate(chevron),
                )
                Spacer(Modifier.width(8.dp))
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .alpha(if (group.open) 1f else 0.72f),
                ) {
                    Text(
                        text = group.name,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.semantics { heading() },
                    )
                    Text(
                        text = summary,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Spacer(Modifier.width(8.dp))
                Switch(
                    checked = visibility != CalendarGroupVisibility.NONE,
                    onCheckedChange = { haptic.feather(); onToggleGroup() },
                    thumbContent = if (visibility == CalendarGroupVisibility.SOME) {
                        { Icon(Icons.Rounded.Remove, contentDescription = null, modifier = Modifier.size(SwitchDefaults.IconSize)) }
                    } else {
                        null
                    },
                    modifier = Modifier
                        .semantics { contentDescription = switchLabel }
                        .testTag(CalendarShareTestTags.groupSwitch(group.id)),
                )
            }
            AnimatedVisibility(visible = expanded, enter = expandVertically(), exit = shrinkVertically()) {
                Column(modifier = Modifier.padding(bottom = 8.dp)) {
                    group.courses.forEach { course ->
                        val key = ShareCourseKey(group.id, course.activityCode)
                        GroupCourseRow(
                            course = course,
                            checked = key in chosen,
                            onToggle = { onToggleCourse(key) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun GroupCourseRow(course: ExternalCalendarCourse, checked: Boolean, onToggle: () -> Unit) {
    val haptic = rememberHapticManager()
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { haptic.tap(); onToggle() }
            .padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 4.dp)
            .testTag(CalendarShareTestTags.course(course.activityCode)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(checked = checked, onCheckedChange = { haptic.tap(); onToggle() })
        Column(modifier = Modifier.weight(1f)) {
            Text(course.name, style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            externalCalendarCourseDetail(course)?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/**
 * While the code shows, the phone also hands the link over NFC to a phone held against it, which
 * opens the calendar's preview with nothing open beforehand. Says so, or that NFC is off.
 */
@Composable
private fun NfcShareHint(link: String) {
    val activity = LocalActivity.current ?: return
    if (NfcAdapter.getDefaultAdapter(activity) == null) return
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var ready by remember { mutableStateOf(NdefShare.isReady(activity)) }
    DisposableEffect(link, lifecycle) {
        // The tag is offered only while this screen is in front: setPreferredService needs a resumed activity.
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> {
                    ready = NdefShare.isReady(activity)
                    NdefShare.start(activity, link)
                }
                Lifecycle.Event.ON_PAUSE -> NdefShare.stop(activity)
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            NdefShare.stop(activity)
        }
    }
    Row(
        modifier = Modifier.padding(top = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(Icons.Outlined.Nfc, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp))
        Text(
            text = stringResource(if (ready) R.string.calendar_share_nfc_hint else R.string.calendar_share_nfc_off),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun CodeStep(state: CalendarShareState, onCopied: () -> Unit) {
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
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp)
            .padding(bottom = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = pluralStringResource(
                if (shared.include.exams) R.plurals.calendar_share_summary_exams else R.plurals.calendar_share_summary_lessons,
                count,
                count,
            ),
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.SemiBold,
        )
        Spacer(Modifier.height(16.dp))
        QrCodeImage(
            text = link,
            description = stringResource(R.string.calendar_share_qr_description),
            modifier = Modifier
                .widthIn(max = 300.dp)
                .fillMaxWidth()
                .testTag(CalendarShareTestTags.QR),
        )
        NfcShareHint(link)
        Spacer(Modifier.height(16.dp))
        Surface(color = scheme.surfaceContainer, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
                Text(stringResource(R.string.calendar_share_link), style = MaterialTheme.typography.labelMedium, color = scheme.onSurfaceVariant)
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
                    .testTag(CalendarShareTestTags.COPY),
            ) {
                Icon(Icons.Outlined.ContentCopy, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.calendar_share_copy))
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
                    .testTag(CalendarShareTestTags.SEND),
            ) {
                Icon(Icons.Outlined.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.calendars_share))
            }
        }
        Spacer(Modifier.height(12.dp))
        Text(
            text = stringResource(R.string.calendar_share_footer),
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
        color = MaterialTheme.colorScheme.accentText(),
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
                        text = stringResource(R.string.calendar_share_always_included),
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
private fun CourseRow(course: ExternalCalendarCourse, checked: Boolean, onToggle: () -> Unit, first: Boolean, last: Boolean) {
    val haptic = rememberHapticManager()
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainer,
        shape = segmentedShape(first, last),
        modifier = Modifier
            .fillMaxWidth()
            .testTag(CalendarShareTestTags.course(course.activityCode)),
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
                externalCalendarCourseDetail(course)?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

/** What else an external calendar's course says: its year, the stream and groups chosen. */
@Composable
fun externalCalendarCourseDetail(course: ExternalCalendarCourse): String? {
    val parts = listOfNotNull(
        course.courseYear.takeIf { it > 0 }?.let { stringResource(R.string.calendar_course_year, it) },
        course.stream,
        course.exerciseGroup?.let { stringResource(R.string.calendar_course_exercise_group, it) },
        course.labGroup?.let { stringResource(R.string.calendar_course_lab_group, it) },
    )
    return parts.joinToString(" · ").ifEmpty { null }
}
