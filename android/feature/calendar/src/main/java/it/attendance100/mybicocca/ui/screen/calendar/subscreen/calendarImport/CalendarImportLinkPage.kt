package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarLinkCodec
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import kotlinx.coroutines.launch

object CalendarImportLinkTestTags {
    const val PASTE = "calendar_import_link_paste"
    const val FIELD = "calendar_import_link_field"
    const val SCAN = "calendar_import_link_scan"
    const val OPEN = "calendar_import_link_open"
}

@Composable
fun calendarImportLinkHeader(): SheetHeaderSpec = SheetHeaderSpec(
    title = stringResource(R.string.calendar_import_link_title),
    subtitle = stringResource(R.string.calendar_import_link_subtitle),
)

/**
 * Adding a friend's shared calendar from its link ([SheetRoute.CalendarImportLink]): pasted from
 * the clipboard in one tap, typed or pasted into the field, or read from its QR code. A valid link
 * opens the calendar's preview, where it is added.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun CalendarImportLinkPage(onOpen: (String) -> Unit, onScan: () -> Unit) {
    val haptic = rememberHapticManager()
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    var link by rememberSaveable { mutableStateOf("") }
    val trimmed = link.trim()
    val valid = ExternalCalendarLinkCodec.isCalendarLink(trimmed)
    val invalid = trimmed.isNotEmpty() && !valid
    Column(
        modifier = Modifier
            .fillSheetPage()
            .padding(horizontal = 16.dp)
            .padding(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            FilledTonalButton(
                onClick = {
                    haptic.tap()
                    scope.launch {
                        val pasted = clipboard.getClipEntry()?.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.toString()
                        if (!pasted.isNullOrBlank()) {
                            link = pasted.trim()
                            if (ExternalCalendarLinkCodec.isCalendarLink(link)) onOpen(link)
                        }
                    }
                },
                modifier = Modifier
                    .weight(1f)
                    .height(56.dp)
                    .testTag(CalendarImportLinkTestTags.PASTE),
            ) {
                Icon(Icons.Outlined.Link, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.calendar_import_link_paste))
            }
            FilledTonalButton(
                onClick = { haptic.tap(); onScan() },
                modifier = Modifier
                    .weight(1f)
                    .height(56.dp)
                    .testTag(CalendarImportLinkTestTags.SCAN),
            ) {
                Icon(Icons.Outlined.QrCodeScanner, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.calendar_import_link_scan))
            }
        }
        OutlinedTextField(
            value = link,
            onValueChange = { link = it },
            label = { Text(stringResource(R.string.calendar_import_link_field)) },
            placeholder = { Text(ExternalCalendarLinkCodec.BASE + "#…") },
            isError = invalid,
            supportingText = if (invalid) ({ Text(stringResource(R.string.calendar_import_error_malformed)) }) else null,
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { if (valid) onOpen(trimmed) }),
            modifier = Modifier
                .fillMaxWidth()
                .testTag(CalendarImportLinkTestTags.FIELD),
        )
        Button(
            onClick = { haptic.tap(); onOpen(trimmed) },
            enabled = valid,
            shapes = ButtonDefaults.shapes(),
            colors = ButtonDefaults.buttonColors(
                containerColor = if (dark) scheme.primaryContainer else scheme.primary,
                contentColor = if (dark) scheme.onPrimaryContainer else Color.White,
            ),
            modifier = Modifier
                .fillMaxWidth()
                .height(56.dp)
                .testTag(CalendarImportLinkTestTags.OPEN),
        ) {
            Text(stringResource(R.string.calendar_import_link_open), fontWeight = FontWeight.SemiBold)
        }
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun CalendarImportLinkPagePreview() {
    BicoccaTheme(dark = false) {
        CalendarImportLinkPage(onOpen = {}, onScan = {})
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun CalendarImportLinkPageDarkPreview() {
    BicoccaTheme(dark = true) {
        CalendarImportLinkPage(onOpen = {}, onScan = {})
    }
}
