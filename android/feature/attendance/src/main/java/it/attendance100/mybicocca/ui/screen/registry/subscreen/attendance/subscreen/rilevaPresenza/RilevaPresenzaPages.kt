package it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.subscreen.rilevaPresenza

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Dialpad
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.button.PrimaryActionButton
import it.attendance100.mybicocca.ui.theme.LocalIsOnline

/**
 * Entry page of the "rileva presenza" flow, hosted by the Presenze sheet's pager: a chooser
 * split by provider, rendered as two tonal option cards — "Lezione" (EasyStaff, typed code)
 * and "Altre attività" (e-learning, QR scan with an in-scanner manual fallback). Progress and
 * outcome render via the shared PresenceMarkingProgress / PresenceResultContent pages.
 */
@Composable
fun RilevaChooserPage(
    onLessonCode: () -> Unit,
    onScanActivities: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillSheetPage()
            .verticalScroll(rememberScrollState())
            .padding(start = 24.dp, end = 24.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        ChooserOption(
            icon = Icons.Outlined.Dialpad,
            title = stringResource(R.string.attendance_lesson),
            subtitle = stringResource(R.string.attendance_classroom_presence),
            container = MaterialTheme.colorScheme.primaryContainer,
            onContainer = MaterialTheme.colorScheme.onPrimaryContainer,
            onClick = onLessonCode,
        )
        ChooserOption(
            icon = Icons.Outlined.QrCodeScanner,
            title = stringResource(R.string.attendance_other_activities),
            subtitle = stringResource(R.string.attendance_elearning_presence),
            container = MaterialTheme.colorScheme.secondaryContainer,
            onContainer = MaterialTheme.colorScheme.onSecondaryContainer,
            onClick = onScanActivities,
        )
    }
}

@Composable
private fun ChooserOption(
    icon: ImageVector,
    title: String,
    subtitle: String,
    container: Color,
    onContainer: Color,
    onClick: () -> Unit,
) {
    val haptic = rememberHapticManager()
    Surface(
        onClick = { haptic.tap(); onClick() },
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        color = container,
        contentColor = onContainer,
    ) {
        Row(
            modifier = Modifier.padding(18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(48.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(onContainer.copy(alpha = 0.16f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, modifier = Modifier.size(26.dp))
            }
            Spacer(Modifier.size(16.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(
                    subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Icon(
                Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                contentDescription = null,
                modifier = Modifier.size(24.dp),
            )
        }
    }
}

/**
 * Lesson-code entry page of the rileva flow: an auto-focused single-line field over a
 * full-width "Registra presenza" action; submission needs a non-blank code and connectivity,
 * and the IME's done action submits too.
 */
@Composable
fun RilevaCodePage(onSubmit: (String) -> Unit) {
    var code by remember { mutableStateOf("") }
    val focusRequester = remember { FocusRequester() }
    val haptic = rememberHapticManager()
    LaunchedEffect(Unit) { focusRequester.requestFocus() }
    Column(
        modifier = Modifier
            .fillSheetPage()
            .padding(start = 24.dp, end = 24.dp, bottom = 28.dp),
    ) {
        Column(
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
        ) {
            OutlinedTextField(
                value = code,
                onValueChange = { code = it },
                modifier = Modifier
                    .fillMaxWidth()
                    .focusRequester(focusRequester),
                label = { Text(stringResource(R.string.attendance_lesson_code)) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { if (code.isNotBlank()) onSubmit(code.trim()) }),
                colors = accentFieldColors(),
            )
        }
        Spacer(Modifier.height(16.dp))
        PrimaryActionButton(
            text = stringResource(R.string.attendance_mark_presence),
            onClick = { haptic.tap(); onSubmit(code.trim()) },
            enabled = code.isNotBlank() && LocalIsOnline.current,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
