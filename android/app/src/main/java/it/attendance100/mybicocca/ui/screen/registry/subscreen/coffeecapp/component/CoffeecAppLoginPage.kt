package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Coffee
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.OpenInNew
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppLoginError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState

/**
 * Coffee cApp sign-in. MyBicocca deliberately cannot create accounts or top up: the notice sends
 * the user to the official app for anything but signing in to an account they already have.
 */
@Composable
internal fun CoffeecAppLoginPage(
    state: CoffeecAppUiState,
    onPhoneChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onLogin: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val context = LocalContext.current
    val submitting = state.loginSubmitting
    val canSubmit = !submitting && state.phone.isNotBlank() && state.password.isNotBlank()

    fun openOfficialApp() {
        val launch = context.packageManager.getLaunchIntentForPackage(OFFICIAL_PACKAGE)
        if (launch != null) {
            context.startActivity(launch)
        } else {
            runCatching {
                context.startActivity(
                    Intent(
                        Intent.ACTION_VIEW,
                        "market://details?id=$OFFICIAL_PACKAGE".toUri(),
                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
            }.onFailure {
                runCatching {
                    context.startActivity(
                        Intent(
                            Intent.ACTION_VIEW,
                            "https://play.google.com/store/apps/details?id=$OFFICIAL_PACKAGE".toUri(),
                        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    )
                }
            }
        }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .imePadding()
            .padding(start = 24.dp, end = 24.dp, bottom = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(
            modifier = Modifier
                .padding(top = 8.dp)
                .size(96.dp),
            contentAlignment = Alignment.Center,
        ) {
            Surface(
                shape = CircleShape,
                color = scheme.primaryContainer,
                contentColor = scheme.onPrimaryContainer,
                modifier = Modifier.size(96.dp),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.Outlined.Coffee,
                        contentDescription = null,
                        modifier = Modifier.size(48.dp),
                    )
                }
            }
        }

        OutlinedTextField(
            value = state.phone,
            onValueChange = onPhoneChange,
            enabled = !submitting,
            singleLine = true,
            label = { Text(stringResource(R.string.coffeecapp_login_phone)) },
            placeholder = { Text(stringResource(R.string.coffeecapp_login_phone_hint)) },
            leadingIcon = { Icon(Icons.Outlined.Phone, contentDescription = null) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Next),
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier
                .fillMaxWidth()
                .semantics { contentType = ContentType.Username + ContentType.PhoneNumber }
                .testTag(CoffeecAppTestTags.LOGIN_PHONE),
        )

        PasswordTextField(
            value = state.password,
            onValueChange = onPasswordChange,
            enabled = !submitting,
            labelRes = R.string.coffeecapp_login_password,
            leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
            imeAction = ImeAction.Done,
            onImeAction = { if (canSubmit) { haptic.tap(); onLogin() } },
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier
                .fillMaxWidth()
                .semantics { contentType = ContentType.Password }
                .testTag(CoffeecAppTestTags.LOGIN_PASSWORD),
        )

        state.loginError?.let { error ->
            Text(
                text = stringResource(
                    when (error) {
                        CoffeecAppLoginError.InvalidCredentials -> R.string.coffeecapp_login_invalid
                        CoffeecAppLoginError.InvalidPhone -> R.string.coffeecapp_phone_invalid
                        CoffeecAppLoginError.Generic -> R.string.coffeecapp_login_failed
                    },
                ),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.error,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        Button(
            onClick = {
                haptic.tap()
                onLogin()
            },
            enabled = canSubmit,
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = ButtonDefaults.MediumContainerHeight)
                .testTag(CoffeecAppTestTags.LOGIN_ACTION),
            contentPadding = ButtonDefaults.MediumContentPadding,
        ) {
            Text(
                text = stringResource(R.string.coffeecapp_login_action),
                style = MaterialTheme.typography.titleMediumEmphasized,
            )
        }

        Surface(
            shape = RoundedCornerShape(20.dp),
            color = scheme.surfaceContainerHigh,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Icon(
                    Icons.Outlined.Info,
                    contentDescription = null,
                    tint = scheme.primary,
                    modifier = Modifier.size(22.dp),
                )
                Text(
                    text = stringResource(R.string.coffeecapp_login_notice),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            }
        }

        TextButton(onClick = { haptic.tap(); openOfficialApp() }) {
            Icon(Icons.Outlined.OpenInNew, contentDescription = null, modifier = Modifier.size(18.dp))
            Text(
                text = stringResource(R.string.coffeecapp_open_official),
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(start = 8.dp),
            )
        }
        Box(Modifier.height(4.dp))
    }
}

private const val OFFICIAL_PACKAGE = "com.yourvoice.ccApp"

@Preview(name = "Coffee cApp sign-in", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppLoginPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppLoginPage(
            state = CoffeecAppUiState(phone = "333 123 4567"),
            onPhoneChange = {},
            onPasswordChange = {},
            onLogin = {},
        )
    }
}

@Preview(name = "Coffee cApp sign-in, dark", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppLoginDarkPreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppLoginPage(
            state = CoffeecAppUiState(loginError = CoffeecAppLoginError.InvalidCredentials),
            onPhoneChange = {},
            onPasswordChange = {},
            onLogin = {},
        )
    }
}
