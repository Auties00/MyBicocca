package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.Cake
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPairDefaults
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppProfileUpdate
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSex
import it.attendance100.mybicocca.domain.model.coffeecapp.checkCoffeecAppPassword
import it.attendance100.mybicocca.domain.model.coffeecapp.isValidCoffeecAppEmail
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppPhone
import it.attendance100.mybicocca.domain.model.phone.DialRegions
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.input.DialRegionButton
import it.attendance100.mybicocca.ui.component.input.DialRegionPickerSheet
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.input.accentDatePickerColors
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.input.rememberDeviceDialRegion
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppHomeMessage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/**
 * Full CoffeecApp profile & contact management:
 * - Name, birth date, gender (`PATCH /users/{uid}/extinfo`)
 * - Email status, resend verification, and change email (`PATCH /users/{uid}/email` + reCAPTCHA)
 * - Phone status, change phone (`PATCH /users/{uid}/phone` + reCAPTCHA), resend SMS & OTP verify
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class, ExperimentalLayoutApi::class)
@Composable
internal fun CoffeecAppEditProfilePage(
    state: CoffeecAppUiState,
    onSaveProfile: (CoffeecAppProfileUpdate) -> Unit,
    onChangeEmail: (String) -> Unit,
    onResendEmailVerification: () -> Unit,
    onChangePhone: (String) -> Unit,
    onResendPhoneVerification: () -> Unit,
    onVerifyPhoneCode: (String) -> Unit,
    onDismissMessage: (CoffeecAppHomeMessage) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val session = state.session

    var name by rememberSaveable(session?.uid) { mutableStateOf(session?.name.orEmpty()) }
    var birthDate by remember(session?.uid) { mutableStateOf(session?.birthDate) }
    var sex by remember(session?.uid) { mutableStateOf(session?.sex) }
    var pickingBirthDate by remember { mutableStateOf(false) }

    var showChangeEmail by remember { mutableStateOf(false) }
    var showChangePhone by remember { mutableStateOf(false) }
    var otpCode by rememberSaveable { mutableStateOf("") }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .imePadding()
            .padding(start = 20.dp, end = 20.dp, bottom = 24.dp)
            .testTag(CoffeecAppTestTags.EDIT_PROFILE_PAGE),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        state.message?.let { CoffeecAppMessageBanner(message = it, onDismiss = onDismissMessage) }
        state.accountActionError?.let { error ->
            Surface(
                shape = RoundedCornerShape(18.dp),
                color = scheme.errorContainer,
                contentColor = scheme.onErrorContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    text = error,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                )
            }
        }

        // Personal details card
        Text(
            text = stringResource(R.string.coffeecapp_profile_section),
            style = MaterialTheme.typography.labelLarge,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 8.dp),
        )
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.surfaceContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier.padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    enabled = !state.accountActionBusy,
                    singleLine = true,
                    label = { Text(stringResource(R.string.coffeecapp_profile_name)) },
                    leadingIcon = { Icon(Icons.Outlined.Person, contentDescription = null) },
                    shape = RoundedCornerShape(18.dp),
                    modifier = Modifier.fillMaxWidth().testTag(CoffeecAppTestTags.EDIT_PROFILE_NAME),
                    colors = accentFieldColors(),
                )

                // Birth date picker row
                Surface(
                    shape = RoundedCornerShape(18.dp),
                    color = scheme.surfaceContainerHigh,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(enabled = !state.accountActionBusy) {
                            haptic.tap()
                            pickingBirthDate = true
                        },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Icon(Icons.Outlined.Cake, contentDescription = null, tint = scheme.onSurfaceVariant)
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.coffeecapp_profile_birth_date),
                                style = MaterialTheme.typography.labelSmall,
                                color = scheme.onSurfaceVariant,
                            )
                            Text(
                                text = birthDate?.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG))
                                    ?: stringResource(R.string.coffeecapp_profile_birth_date_pick),
                                style = MaterialTheme.typography.bodyLarge,
                            )
                        }
                        if (birthDate != null) {
                            IconButton(
                                onClick = { haptic.tap(); birthDate = null },
                                enabled = !state.accountActionBusy,
                            ) {
                                Icon(
                                    Icons.Outlined.Close,
                                    contentDescription = stringResource(R.string.coffeecapp_profile_birth_date_clear),
                                )
                            }
                        }
                    }
                }

                // Gender chips
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = stringResource(R.string.coffeecapp_profile_sex),
                        style = MaterialTheme.typography.labelMedium,
                        color = scheme.onSurfaceVariant,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        val options: List<Pair<CoffeecAppSex?, Int>> = listOf(
                            null to R.string.coffeecapp_profile_sex_none,
                            CoffeecAppSex.Male to R.string.coffeecapp_profile_sex_male,
                            CoffeecAppSex.Female to R.string.coffeecapp_profile_sex_female,
                            CoffeecAppSex.Other to R.string.coffeecapp_profile_sex_other,
                        )
                        options.forEach { (option, labelRes) ->
                            FilterChip(
                                selected = sex == option,
                                enabled = !state.accountActionBusy,
                                onClick = { haptic.tap(); sex = option },
                                label = { Text(stringResource(labelRes)) },
                            )
                        }
                    }
                }

                Button(
                    colors = ConnectedButtonPairDefaults.primaryColors(),
                    onClick = {
                        haptic.tap()
                        onSaveProfile(CoffeecAppProfileUpdate(name = name, birthDate = birthDate, sex = sex))
                    },
                    enabled = !state.accountActionBusy,
                    shapes = ButtonDefaults.shapes(),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = ButtonDefaults.MediumContainerHeight)
                        .testTag(CoffeecAppTestTags.EDIT_PROFILE_SAVE),
                    contentPadding = ButtonDefaults.MediumContentPadding,
                ) {
                    if (state.accountActionBusy) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = scheme.onPrimary,
                        )
                        Spacer(Modifier.width(10.dp))
                    }
                    Text(
                        text = stringResource(R.string.coffeecapp_profile_save),
                        style = MaterialTheme.typography.titleMediumEmphasized,
                    )
                }
            }
        }

        // Contact & verification card (Email + Phone)
        Text(
            text = stringResource(R.string.coffeecapp_contact_section),
            style = MaterialTheme.typography.labelLarge,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 8.dp, top = 4.dp),
        )

        // Email management card
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.surfaceContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier.padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Icon(Icons.Outlined.AlternateEmail, contentDescription = null, tint = scheme.onSurfaceVariant)
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = stringResource(R.string.coffeecapp_profile_email),
                            style = MaterialTheme.typography.labelSmall,
                            color = scheme.onSurfaceVariant,
                        )
                        Text(
                            text = session?.email ?: "—",
                            style = MaterialTheme.typography.bodyLarge,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                    session?.emailVerified?.let { VerificationPill(verified = it) }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilledTonalButton(
                        onClick = { haptic.tap(); showChangeEmail = true },
                        enabled = !state.accountActionBusy,
                        shapes = ButtonDefaults.shapes(),
                    ) {
                        Text(stringResource(R.string.coffeecapp_change_email))
                    }
                    if (session?.emailVerified == false) {
                        TextButton(
                            onClick = { haptic.tap(); onResendEmailVerification() },
                            enabled = !state.accountActionBusy,
                        ) {
                            Text(stringResource(R.string.coffeecapp_resend_verification))
                        }
                    }
                }
            }
        }

        // Phone management & SMS OTP card
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.surfaceContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier.padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Icon(Icons.Outlined.Phone, contentDescription = null, tint = scheme.onSurfaceVariant)
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = stringResource(R.string.coffeecapp_profile_phone),
                            style = MaterialTheme.typography.labelSmall,
                            color = scheme.onSurfaceVariant,
                        )
                        Text(
                            text = session?.phone?.ifBlank { "—" } ?: "—",
                            style = MaterialTheme.typography.bodyLarge,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                    session?.phoneVerified?.let { VerificationPill(verified = it) }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilledTonalButton(
                        onClick = { haptic.tap(); showChangePhone = true },
                        enabled = !state.accountActionBusy,
                        shapes = ButtonDefaults.shapes(),
                    ) {
                        Text(stringResource(R.string.coffeecapp_change_phone))
                    }
                    if (session?.phoneVerified == false) {
                        TextButton(
                            onClick = { haptic.tap(); onResendPhoneVerification() },
                            enabled = !state.accountActionBusy,
                        ) {
                            Text(stringResource(R.string.coffeecapp_resend_verification))
                        }
                    }
                }
                if (session?.phoneVerified == false) {
                    OutlinedTextField(
                        value = otpCode,
                        onValueChange = { otpCode = it.filter { ch -> ch.isDigit() }.take(8) },
                        enabled = !state.accountActionBusy,
                        singleLine = true,
                        label = { Text(stringResource(R.string.coffeecapp_phone_otp_label)) },
                        leadingIcon = { Icon(Icons.Outlined.Phone, contentDescription = null) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                        shape = RoundedCornerShape(18.dp),
                        modifier = Modifier.fillMaxWidth(),
                        colors = accentFieldColors(),
                    )
                    Button(
                        colors = ConnectedButtonPairDefaults.primaryColors(),
                        onClick = {
                            haptic.tap()
                            onVerifyPhoneCode(otpCode)
                            otpCode = ""
                        },
                        enabled = !state.accountActionBusy && otpCode.length >= 4,
                        shapes = ButtonDefaults.shapes(),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(stringResource(R.string.coffeecapp_phone_otp_verify))
                    }
                }
            }
        }
        Spacer(Modifier.height(4.dp))
    }

    if (pickingBirthDate) {
        val initialMillis = birthDate?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli()
        val pickerState = rememberDatePickerState(initialSelectedDateMillis = initialMillis)
        DatePickerDialog(
            onDismissRequest = { pickingBirthDate = false },
            confirmButton = {
                TextButton(
                    onClick = {
                        pickerState.selectedDateMillis?.let { millis ->
                            birthDate = Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate()
                        }
                        pickingBirthDate = false
                    },
                ) { Text(stringResource(R.string.coffeecapp_setup_done)) }
            },
            dismissButton = {
                TextButton(onClick = { pickingBirthDate = false }) {
                    Text(stringResource(R.string.common_cancel))
                }
            },
        ) {
            DatePicker(state = pickerState, colors = accentDatePickerColors())
        }
    }

    if (showChangeEmail) {
        ChangeEmailDialog(
            initialEmail = session?.email.orEmpty(),
            onConfirm = { newEmail ->
                showChangeEmail = false
                onChangeEmail(newEmail)
            },
            onDismiss = { showChangeEmail = false },
        )
    }

    if (showChangePhone) {
        ChangePhoneDialog(
            onConfirm = { newPhone ->
                showChangePhone = false
                onChangePhone(newPhone)
            },
            onDismiss = { showChangePhone = false },
        )
    }
}

@Composable
private fun VerificationPill(verified: Boolean) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(50),
        color = if (verified) scheme.secondaryContainer else scheme.errorContainer,
        contentColor = if (verified) scheme.onSecondaryContainer else scheme.onErrorContainer,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Icon(
                imageVector = if (verified) Icons.Outlined.CheckCircle else Icons.Outlined.WarningAmber,
                contentDescription = null,
                modifier = Modifier.size(14.dp),
            )
            Text(
                text = stringResource(if (verified) R.string.coffeecapp_verified else R.string.coffeecapp_not_verified),
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

@Composable
private fun ChangeEmailDialog(
    initialEmail: String,
    onConfirm: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var email by rememberSaveable { mutableStateOf(initialEmail) }
    val valid = isValidCoffeecAppEmail(email)
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.coffeecapp_change_email)) },
        text = {
            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                singleLine = true,
                isError = email.isNotBlank() && !valid,
                label = { Text(stringResource(R.string.coffeecapp_change_email_new)) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
                colors = accentFieldColors(),
            )
        },
        confirmButton = {
            TextButton(onClick = { onConfirm(email.trim()) }, enabled = valid) {
                Text(stringResource(R.string.coffeecapp_profile_save))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.common_cancel)) }
        },
    )
}

@Composable
private fun ChangePhoneDialog(
    onConfirm: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val deviceRegion = rememberDeviceDialRegion()
    var regionIso by rememberSaveable { mutableStateOf(deviceRegion.iso) }
    var phone by rememberSaveable { mutableStateOf("") }
    var pickingRegion by rememberSaveable { mutableStateOf(false) }
    val dialRegion = DialRegions.byIso(regionIso) ?: deviceRegion
    val normalized = normalizeCoffeecAppPhone(phone, dialRegion.dialCode)

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.coffeecapp_change_phone)) },
        text = {
            OutlinedTextField(
                value = phone,
                onValueChange = { phone = it },
                singleLine = true,
                label = { Text(stringResource(R.string.coffeecapp_change_phone_new)) },
                leadingIcon = {
                    DialRegionButton(region = dialRegion, enabled = true, onClick = { pickingRegion = true })
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
                colors = accentFieldColors(),
            )
        },
        confirmButton = {
            TextButton(onClick = { if (normalized != null) onConfirm(normalized) }, enabled = normalized != null) {
                Text(stringResource(R.string.coffeecapp_profile_save))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.common_cancel)) }
        },
    )

    if (pickingRegion) {
        DialRegionPickerSheet(
            selected = dialRegion,
            onSelect = {
                regionIso = it.iso
                pickingRegion = false
            },
            onDismiss = { pickingRegion = false },
        )
    }
}

/** Change CoffeecApp password (`PATCH /users/{uid}/password`) with live policy feedback. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppChangePasswordPage(
    state: CoffeecAppUiState,
    onSubmit: (oldPassword: String, newPassword: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    var oldPassword by rememberSaveable { mutableStateOf("") }
    var newPassword by rememberSaveable { mutableStateOf("") }
    var confirmPassword by rememberSaveable { mutableStateOf("") }

    val check = checkCoffeecAppPassword(newPassword)
    val matches = confirmPassword.isEmpty() || newPassword == confirmPassword
    val canSubmit = !state.accountActionBusy &&
        oldPassword.isNotBlank() &&
        check.isValid &&
        newPassword == confirmPassword

    LaunchedEffect(Unit) {
        // Fresh screen state
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .imePadding()
            .padding(start = 24.dp, end = 24.dp, bottom = 24.dp)
            .testTag(CoffeecAppTestTags.CHANGE_PASSWORD_PAGE),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        PasswordTextField(
            value = oldPassword,
            onValueChange = { oldPassword = it },
            enabled = !state.accountActionBusy,
            labelRes = R.string.coffeecapp_current_password,
            leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
            imeAction = ImeAction.Next,
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier.fillMaxWidth(),
        )

        PasswordTextField(
            value = newPassword,
            onValueChange = { newPassword = it },
            enabled = !state.accountActionBusy,
            labelRes = R.string.coffeecapp_new_password,
            leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
            imeAction = ImeAction.Next,
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier.fillMaxWidth(),
        )

        CoffeecAppPasswordChecklist(check = check)

        PasswordTextField(
            value = confirmPassword,
            onValueChange = { confirmPassword = it },
            enabled = !state.accountActionBusy,
            labelRes = R.string.coffeecapp_signup_confirm_password,
            leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
            isError = !matches,
            imeAction = ImeAction.Done,
            onImeAction = { if (canSubmit) { haptic.tap(); onSubmit(oldPassword, newPassword) } },
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier.fillMaxWidth(),
        )
        if (!matches) {
            Text(
                text = stringResource(R.string.coffeecapp_password_mismatch),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.error,
            )
        }

        state.accountActionError?.let { error ->
            Text(
                text = error,
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.error,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        Button(
            colors = ConnectedButtonPairDefaults.primaryColors(),
            onClick = { haptic.tap(); onSubmit(oldPassword, newPassword) },
            enabled = canSubmit,
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 4.dp)
                .heightIn(min = ButtonDefaults.MediumContainerHeight)
                .testTag(CoffeecAppTestTags.CHANGE_PASSWORD_SUBMIT),
            contentPadding = ButtonDefaults.MediumContentPadding,
        ) {
            if (state.accountActionBusy) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp,
                    color = scheme.onPrimary,
                )
                Spacer(Modifier.width(10.dp))
            }
            Text(
                text = stringResource(R.string.coffeecapp_change_password_action),
                style = MaterialTheme.typography.titleMediumEmphasized,
            )
        }
        Spacer(Modifier.height(4.dp))
    }
}
