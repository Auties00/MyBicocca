package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.PersonAddAlt
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.tooling.preview.PreviewParameter
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaTestTags
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.accentText
import kotlinx.coroutines.delay
import it.attendance100.mybicocca.ui.component.credentials.FilledCredentials
import it.attendance100.mybicocca.domain.model.mensa.asMensaLoginEmail

/**
 * Sign in to the canteen account, or create one. The sheet's header says what this is, so the page
 * is only the plates, the two fields and the two ways forward. A bare university username is
 * accepted too: the view model adds the campus domain.
 *
 * @param initialEmail the email of an account just created, filled in for the user.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun MensaLoginPage(
    submitting: Boolean,
    onLogin: (email: String, password: String, alreadySaved: Boolean) -> Unit,
    onCreateAccount: () -> Unit,
    modifier: Modifier = Modifier,
    initialEmail: String? = null,
    onEmailChange: (String) -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    val brandContainer = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    var email by rememberSaveable { mutableStateOf(initialEmail.orEmpty()) }
    var password by rememberSaveable { mutableStateOf("") }
    // Tells a sign-in with exactly what the password manager filled from typed credentials.
    val filled = remember { FilledCredentials { it.asMensaLoginEmail() } }
    LaunchedEffect(initialEmail) {
        if (!initialEmail.isNullOrBlank()) {
            email = initialEmail
            onEmailChange(initialEmail)
        }
    }
    val canSubmit = !submitting && email.isNotBlank() && password.isNotBlank()
    val submit = {
        if (canSubmit) {
            haptic.tap()
            onLogin(email, password, filled.matches(email, password))
        }
    }

    Column(
        modifier = modifier
            .fillSheetPage()
            .verticalScroll(rememberScrollState())
            .padding(start = 24.dp, end = 24.dp, bottom = 24.dp)
            .testTag(MensaTestTags.LOGIN_PAGE),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        LoginPlates()
        Spacer(Modifier.height(4.dp))
        OutlinedTextField(
            shape = MensaFieldShape,
            value = email,
            onValueChange = {
                filled.onEmailChange(email, it)
                email = it
                onEmailChange(it)
            },
            enabled = !submitting,
            singleLine = true,
            label = { Text(stringResource(R.string.mensa_login_email)) },
            leadingIcon = { Icon(Icons.Outlined.AlternateEmail, contentDescription = null) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
            modifier = Modifier
                .fillMaxWidth()
                .semantics { contentType = ContentType.Username + ContentType.EmailAddress },
            colors = accentFieldColors(),
        )
        PasswordTextField(
            shape = MensaFieldShape,
            value = password,
            onValueChange = {
                filled.onPasswordChange(password, it, email)
                password = it
            },
            enabled = !submitting,
            labelRes = R.string.mensa_login_password,
            leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
            imeAction = ImeAction.Done,
            onImeAction = submit,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(4.dp))
        Button(
            onClick = submit,
            enabled = canSubmit,
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = ButtonDefaults.MediumContainerHeight),
            contentPadding = ButtonDefaults.MediumContentPadding,
            colors = ButtonDefaults.buttonColors(containerColor = brandContainer, contentColor = brandContent),
        ) {
            if (submitting) {
                LoadingIndicator(modifier = Modifier.size(32.dp), color = brandContent)
            } else {
                Text(
                    text = stringResource(R.string.mensa_login_submit),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            HorizontalDivider(modifier = Modifier.weight(1f))
            Text(
                text = stringResource(R.string.mensa_login_or),
                style = MaterialTheme.typography.labelMedium,
                color = scheme.onSurfaceVariant,
            )
            HorizontalDivider(modifier = Modifier.weight(1f))
        }
        OutlinedButton(
            onClick = { haptic.tap(); onCreateAccount() },
            enabled = !submitting,
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = ButtonDefaults.MediumContainerHeight),
            contentPadding = ButtonDefaults.MediumContentPadding,
        ) {
            Icon(Icons.Outlined.PersonAddAlt, contentDescription = null, modifier = Modifier.size(20.dp))
            Text(
                text = stringResource(R.string.mensa_login_new_account),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(start = 8.dp),
            )
        }
    }
}

/**
 * Plain header text action for password recovery. Briefly tints to primary and pulses scale when
 * [emphasizeKey] increments (e.g. after returning from sign-up for an existing account).
 */
@Composable
fun MensaForgotPasswordHeaderAction(
    enabled: Boolean,
    emphasizeKey: Int,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    var emphasized by remember { mutableStateOf(emphasizeKey > 0) }
    val scale = remember { Animatable(1f) }
    LaunchedEffect(emphasizeKey) {
        if (emphasizeKey > 0) {
            emphasized = true
            scale.animateTo(1.08f, animationSpec = tween(durationMillis = 200))
            scale.animateTo(1f, animationSpec = tween(durationMillis = 260))
            delay(1_800L)
            emphasized = false
        }
    }
    val contentColor by animateColorAsState(
        targetValue = if (emphasized) scheme.accentText() else scheme.onSurfaceVariant,
        animationSpec = tween(durationMillis = 320),
        label = "mensa_forgot_header_color",
    )
    TextButton(
        onClick = {
            haptic.tap()
            onClick()
        },
        enabled = enabled,
        colors = ButtonDefaults.textButtonColors(
            containerColor = Color.Transparent,
            contentColor = contentColor,
        ),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
        modifier = modifier
            .graphicsLayer {
                scaleX = scale.value
                scaleY = scale.value
            }
            .testTag(MensaTestTags.LOGIN_FORGOT_PASSWORD),
    ) {
        Text(
            text = stringResource(R.string.mensa_login_forgot_password),
            style = MaterialTheme.typography.labelLarge,
            fontWeight = if (emphasized) FontWeight.SemiBold else FontWeight.Medium,
            maxLines = 1,
        )
    }
}

/** Three plates spread above the form, the same art as the hub's menu card. */
@Composable
private fun LoginPlates() {
    Box(modifier = Modifier.fillMaxWidth().height(112.dp), contentAlignment = Alignment.Center) {
        MensaPlateTrio(middleSize = 100.dp)
    }
}

@Preview(name = "Sign in", widthDp = MENSA_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun LoginPreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        MensaLoginPage(
            submitting = false,
            onLogin = { _, _, _ -> },
            onCreateAccount = {},
        )
    }
}

@Preview(name = "Sign in, after sign-up", widthDp = MENSA_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun LoginPrefilledPreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        MensaLoginPage(
            submitting = false,
            onLogin = { _, _, _ -> },
            onCreateAccount = {},
            initialEmail = "nome.cognome@campus.unimib.it",
        )
    }
}

@Preview(name = "Header action, resting & emphasized", widthDp = MENSA_PREVIEW_WIDTH, heightDp = 120)
@Composable
private fun ForgotPasswordHeaderActionPreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            MensaForgotPasswordHeaderAction(enabled = true, emphasizeKey = 0, onClick = {})
            MensaForgotPasswordHeaderAction(enabled = true, emphasizeKey = 1, onClick = {})
        }
    }
}
