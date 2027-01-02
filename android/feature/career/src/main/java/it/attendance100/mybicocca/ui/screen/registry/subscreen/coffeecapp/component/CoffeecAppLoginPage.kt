package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.PersonAddAlt
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPairDefaults
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppLoginError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import it.attendance100.mybicocca.domain.model.phone.DialRegions
import it.attendance100.mybicocca.ui.component.input.DialRegionButton
import it.attendance100.mybicocca.ui.component.input.DialRegionPickerSheet
import it.attendance100.mybicocca.ui.component.input.rememberDeviceDialRegion
import androidx.compose.foundation.layout.PaddingValues

/**
 * CoffeecApp sign-in, used by the registry page and by onboarding. Supports creating a new account
 * and recovering a forgotten password natively without leaving MyBicocca.
 */
@Composable
fun CoffeecAppLoginPage(
    phone: String,
    region: String?,
    password: String,
    submitting: Boolean,
    error: CoffeecAppLoginError?,
    onPhoneChange: (String) -> Unit,
    onRegionChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onLogin: () -> Unit,
    onCreateAccount: () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val canSubmit = !submitting && phone.isNotBlank() && password.isNotBlank()
    val deviceRegion = rememberDeviceDialRegion()
    val dialRegion = DialRegions.byIso(region) ?: deviceRegion
    var pickingRegion by rememberSaveable { mutableStateOf(false) }
    // Until the user picks one, the phone's own country is the choice the sign-in uses.
    LaunchedEffect(dialRegion) { if (region == null) onRegionChange(dialRegion.iso) }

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
        // The dispenser between its QR sticker and the key fob, above the form like the canteen's plates.
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(148.dp),
        ) {
            CoffeecAppQrStickerArt(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .offset(x = (-96).dp, y = (-6).dp)
                    .height(80.dp),
            )
            CoffeecAppDispenserArt(modifier = Modifier.align(Alignment.Center).height(148.dp))
            CoffeecAppFobArt(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .offset(x = 96.dp, y = (-6).dp)
                    .height(80.dp),
            )
        }

        OutlinedTextField(
            value = phone,
            onValueChange = onPhoneChange,
            enabled = !submitting,
            singleLine = true,
            label = { Text(stringResource(R.string.coffeecapp_login_phone)) },
            // The example is an Italian mobile number, so it only helps with Italy chosen.
            placeholder = if (dialRegion == DialRegions.Italy) {
                { Text(stringResource(R.string.coffeecapp_login_phone_hint)) }
            } else {
                null
            },
            leadingIcon = {
                DialRegionButton(region = dialRegion, enabled = !submitting, onClick = { pickingRegion = true })
            },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Next),
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier
                .fillMaxWidth()
                .semantics { contentType = ContentType.Username + ContentType.PhoneNumber }
                .testTag(CoffeecAppTestTags.LOGIN_PHONE),
            colors = accentFieldColors(),
        )

        PasswordTextField(
            value = password,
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

        error?.let { error ->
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
            colors = ConnectedButtonPairDefaults.primaryColors(),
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

        TextButton(
            onClick = { haptic.tap(); onCreateAccount() },
            enabled = !submitting,
            modifier = Modifier.testTag(CoffeecAppTestTags.LOGIN_CREATE_ACCOUNT),
        ) {
            Icon(Icons.Outlined.PersonAddAlt, contentDescription = null, modifier = Modifier.size(18.dp))
            Text(
                text = stringResource(R.string.coffeecapp_create_account),
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(start = 8.dp),
            )
        }
        Box(Modifier.height(4.dp))
    }

    if (pickingRegion) {
        DialRegionPickerSheet(
            selected = dialRegion,
            onSelect = {
                onRegionChange(it.iso)
                pickingRegion = false
            },
            onDismiss = { pickingRegion = false },
        )
    }
}

/** "Forgot password?" in the sign-in sheet's header; opens the native password reset flow. */
@Composable
fun CoffeecAppForgotPasswordHeaderAction(
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    TextButton(
        onClick = {
            haptic.tap()
            onClick()
        },
        enabled = enabled,
        colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.onSurfaceVariant),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
        modifier = modifier.testTag(CoffeecAppTestTags.LOGIN_FORGOT_PASSWORD),
    ) {
        Text(
            text = stringResource(R.string.coffeecapp_login_forgot_password),
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
        )
    }
}

@Preview(name = "CoffeecApp sign-in", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppLoginPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppLoginPage(
            phone = "333 123 4567",
            region = "IT",
            password = "",
            submitting = false,
            error = null,
            onPhoneChange = {},
            onRegionChange = {},
            onPasswordChange = {},
            onLogin = {},
        )
    }
}

@Preview(name = "CoffeecApp sign-in, dark", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppLoginDarkPreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppLoginPage(
            phone = "",
            region = "GB",
            password = "",
            submitting = false,
            error = CoffeecAppLoginError.InvalidCredentials,
            onPhoneChange = {},
            onRegionChange = {},
            onPasswordChange = {},
            onLogin = {},
        )
    }
}
