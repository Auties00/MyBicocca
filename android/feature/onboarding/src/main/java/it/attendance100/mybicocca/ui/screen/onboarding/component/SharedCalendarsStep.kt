package it.attendance100.mybicocca.ui.screen.onboarding.component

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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.ContentPaste
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarLinkCodec
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportState
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.calendarImportHeader
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.StagedSharedCalendar
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.subscreen.rilevaPresenza.component.QrScannerScreen
import kotlinx.coroutines.launch

/** What the SharedCalendars step asks of the view model. */
internal class SharedCalendarsStepActions(
    val onOpenLink: (String) -> Unit = {},
    val onPreviewNameChange: (String) -> Unit = {},
    val onAddPreview: () -> Unit = {},
    val onDismissPreview: () -> Unit = {},
    val onRemove: (Int) -> Unit = {},
    val onContinue: () -> Unit = {},
)

/**
 * The optional step that adds calendars friends shared: a QR code scanned with the scanner the
 * attendance check-in uses, or a link pasted. Each opens the same preview as a link opened from
 * the calendar; the calendars kept are added with the account. Nothing has to be added to go on.
 */
@Composable
internal fun SharedCalendarsStepPage(
    calendars: List<StagedSharedCalendar>,
    preview: CalendarImportState?,
    applySystemBarPadding: Boolean,
    actions: SharedCalendarsStepActions,
    modifier: Modifier = Modifier,
) {
    var scanning by rememberSaveable { mutableStateOf(false) }
    var link by rememberSaveable { mutableStateOf("") }
    var invalidQr by rememberSaveable { mutableStateOf(false) }
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    val scheme = MaterialTheme.colorScheme

    fun open(raw: String) {
        if (raw.isBlank()) return
        actions.onOpenLink(raw.trim())
        link = ""
    }

    OnboardingListStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        title = stringResource(R.string.onboarding_shared_calendars_title),
        body = stringResource(R.string.onboarding_shared_calendars_body),
        modifier = modifier,
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(if (calendars.isEmpty()) R.string.onboarding_courses_skip else R.string.onboarding_continue),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                primaryTestTag = OnboardingTestTags.SHARED_CALENDARS_CONTINUE,
                onPrimaryClick = actions.onContinue,
            )
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            FilledTonalButton(
                onClick = { invalidQr = false; scanning = true },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp)
                    .testTag(OnboardingTestTags.SHARED_CALENDARS_SCAN),
            ) {
                Icon(Icons.Outlined.QrCodeScanner, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.size(8.dp))
                Text(stringResource(R.string.onboarding_shared_calendars_scan))
            }
            OutlinedTextField(
                value = link,
                onValueChange = { link = it; invalidQr = false },
                label = { Text(stringResource(R.string.onboarding_shared_calendars_link)) },
                placeholder = { Text(ExternalCalendarLinkCodec.BASE, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                singleLine = true,
                isError = invalidQr,
                supportingText = if (invalidQr) {
                    { Text(stringResource(R.string.onboarding_shared_calendars_invalid_qr)) }
                } else {
                    null
                },
                trailingIcon = {
                    if (link.isBlank()) {
                        IconButton(
                            onClick = {
                                scope.launch {
                                    clipboard.getClipEntry()?.clipData?.takeIf { it.itemCount > 0 }
                                        ?.getItemAt(0)?.text?.toString()?.let(::open)
                                }
                            },
                        ) {
                            Icon(
                                Icons.Outlined.ContentPaste,
                                contentDescription = stringResource(R.string.onboarding_shared_calendars_paste),
                            )
                        }
                    } else {
                        TextButton(
                            onClick = { open(link) },
                            modifier = Modifier.testTag(OnboardingTestTags.SHARED_CALENDARS_OPEN),
                        ) { Text(stringResource(R.string.onboarding_shared_calendars_open)) }
                    }
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { open(link) }),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag(OnboardingTestTags.SHARED_CALENDARS_LINK),
            )
            if (calendars.isNotEmpty()) {
                Text(
                    text = stringResource(R.string.onboarding_shared_calendars_added),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.primary,
                    modifier = Modifier
                        .padding(start = 4.dp, top = 4.dp)
                        .semantics { heading() },
                )
                calendars.forEachIndexed { index, calendar ->
                    StagedSharedCalendarRow(
                        calendar = calendar,
                        onRemove = { actions.onRemove(index) },
                        modifier = Modifier.testTag(OnboardingTestTags.sharedCalendar(index)),
                    )
                }
            }
        }
    }

    if (scanning) {
        QrScannerScreen(
            onResult = { raw ->
                scanning = false
                if (ExternalCalendarLinkCodec.isCalendarLink(raw)) open(raw) else invalidQr = true
            },
            onClose = { scanning = false },
        )
    }

    if (preview != null) {
        PredictiveModalBottomSheet(onDismiss = actions.onDismissPreview, heightFraction = null) {
            SheetPage(header = calendarImportHeader(preview).copy(showBack = false)) {
                CalendarImportPage(
                    state = preview,
                    onNameChange = actions.onPreviewNameChange,
                    onAdd = actions.onAddPreview,
                    onCancel = actions.onDismissPreview,
                )
            }
        }
    }
}

/** A shared calendar kept to be added: its name, its programme and how many courses it has. */
@Composable
private fun StagedSharedCalendarRow(calendar: StagedSharedCalendar, onRemove: () -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    val definition = calendar.definition
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = scheme.surfaceContainerHigh,
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(start = 16.dp, end = 4.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(Icons.Outlined.CalendarMonth, contentDescription = null, tint = scheme.primary)
            Column(Modifier.weight(1f)) {
                Text(
                    text = definition.name,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = pluralStringResource(
                        R.plurals.onboarding_shared_calendars_courses,
                        definition.courses.size,
                        calendar.programme?.name ?: definition.programmeCode,
                        definition.courses.size,
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            IconButton(onClick = onRemove) {
                Icon(
                    Icons.Rounded.Close,
                    contentDescription = stringResource(R.string.onboarding_shared_calendars_remove, definition.name),
                )
            }
        }
    }
}
