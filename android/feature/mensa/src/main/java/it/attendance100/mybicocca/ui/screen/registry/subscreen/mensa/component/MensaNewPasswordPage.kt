package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.tooling.preview.PreviewParameter
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/**
 * Asks for a new password right after signing in with the temporary one a reset e-mailed, which is
 * meant to be replaced; "Not now" keeps it. Used in the Mensa sheet and the onboarding sheet.
 *
 * @param showTitle false where a sheet header already names the page.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun MensaNewPasswordPage(
    changing: Boolean,
    failed: Boolean,
    onChange: (String) -> Unit,
    onKeep: () -> Unit,
    modifier: Modifier = Modifier,
    showTitle: Boolean = true,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    val brandContainer = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    var newPassword by rememberSaveable { mutableStateOf("") }
    var repeatPassword by rememberSaveable { mutableStateOf("") }
    val mismatch = repeatPassword.isNotEmpty() && newPassword != repeatPassword
    val canChange = !changing && newPassword.isNotBlank() && newPassword == repeatPassword

    Column(
        modifier = modifier
            .fillSheetPage()
            .padding(start = 24.dp, end = 24.dp, top = 4.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (showTitle) {
                Text(
                    text = stringResource(R.string.mensa_temporary_password_title),
                    style = MaterialTheme.typography.titleLargeEmphasized,
                    fontWeight = FontWeight.Bold,
                    color = scheme.onSurface,
                )
            }
            Text(
                text = stringResource(R.string.mensa_temporary_password_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
            )
            PasswordTextField(
                value = newPassword,
                onValueChange = { newPassword = it },
                enabled = !changing,
                labelRes = R.string.mensa_account_new_password,
                leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
                imeAction = ImeAction.Next,
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics { contentType = ContentType.NewPassword },
            )
            PasswordTextField(
                value = repeatPassword,
                onValueChange = { repeatPassword = it },
                enabled = !changing,
                labelRes = R.string.mensa_account_repeat_password,
                leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
                isError = mismatch || failed,
                errorText = when {
                    mismatch -> stringResource(R.string.mensa_account_password_mismatch)
                    failed -> stringResource(R.string.mensa_temporary_password_failed)
                    else -> null
                },
                imeAction = ImeAction.Done,
                onImeAction = { if (canChange) onChange(newPassword) },
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics { contentType = ContentType.NewPassword },
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilledTonalButton(
                onClick = { haptic.tap(); onKeep() },
                enabled = !changing,
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier.heightIn(min = ButtonDefaults.MediumContainerHeight),
            ) {
                Text(stringResource(R.string.mensa_temporary_password_keep), fontWeight = FontWeight.SemiBold)
            }
            Button(
                onClick = { haptic.tap(); onChange(newPassword) },
                enabled = canChange,
                shapes = ButtonDefaults.shapes(),
                colors = ButtonDefaults.buttonColors(
                    containerColor = brandContainer,
                    contentColor = brandContent,
                    disabledContainerColor = if (changing) brandContainer else scheme.onSurface.copy(alpha = 0.12f),
                    disabledContentColor = if (changing) brandContent else scheme.onSurface.copy(alpha = 0.38f),
                ),
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = ButtonDefaults.MediumContainerHeight),
            ) {
                if (changing) {
                    LoadingIndicator(modifier = Modifier.size(28.dp), color = brandContent)
                } else {
                    Text(stringResource(R.string.mensa_temporary_password_change), fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

@Preview(name = "New password", widthDp = MENSA_PREVIEW_WIDTH, heightDp = 420)
@Composable
private fun MensaNewPasswordPagePreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        MensaNewPasswordPage(changing = false, failed = false, onChange = {}, onKeep = {})
    }
}

@Preview(name = "New password, changing", widthDp = MENSA_PREVIEW_WIDTH, heightDp = 420)
@Composable
private fun MensaNewPasswordPageChangingPreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        MensaNewPasswordPage(changing = true, failed = false, onChange = {}, onKeep = {}, showTitle = false)
    }
}
