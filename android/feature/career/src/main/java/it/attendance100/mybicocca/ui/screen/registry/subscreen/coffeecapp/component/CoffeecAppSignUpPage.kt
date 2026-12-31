package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPairDefaults
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppPasswordCheck
import it.attendance100.mybicocca.domain.model.coffeecapp.checkCoffeecAppPassword
import it.attendance100.mybicocca.domain.model.coffeecapp.coffeecAppPrivacyUrl
import it.attendance100.mybicocca.domain.model.coffeecapp.coffeecAppTermsUrl
import it.attendance100.mybicocca.domain.model.coffeecapp.isValidCoffeecAppEmail
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppPhone
import it.attendance100.mybicocca.domain.model.phone.DialRegions
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.input.DialRegionButton
import it.attendance100.mybicocca.ui.component.input.DialRegionPickerSheet
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.input.rememberDeviceDialRegion
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import java.util.Locale

/**
 * Native CoffeecApp account registration form, shared by the registry sheet and onboarding.
 * Validates phone, email, password policy (12–16 chars + upper/lower/digit/symbol), and legal
 * consents before requesting a human reCAPTCHA verification (when required).
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun CoffeecAppSignUpPage(
    phone: String,
    region: String?,
    email: String,
    password: String,
    confirmPassword: String,
    acceptTerms: Boolean,
    acceptPrivacy: Boolean,
    confirmAge16: Boolean,
    submitting: Boolean,
    errorMessage: String?,
    onPhoneChange: (String) -> Unit,
    onRegionChange: (String) -> Unit,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onConfirmPasswordChange: (String) -> Unit,
    onAcceptTermsChange: (Boolean) -> Unit,
    onAcceptPrivacyChange: (Boolean) -> Unit,
    onConfirmAge16Change: (Boolean) -> Unit,
    onSubmit: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val context = LocalContext.current
    val deviceRegion = rememberDeviceDialRegion()
    val dialRegion = DialRegions.byIso(region) ?: deviceRegion
    var pickingRegion by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(dialRegion) { if (region == null) onRegionChange(dialRegion.iso) }

    val passwordCheck = checkCoffeecAppPassword(password)
    val passwordsMatch = confirmPassword.isEmpty() || password == confirmPassword
    val phoneValid = normalizeCoffeecAppPhone(phone, dialRegion.dialCode) != null
    val emailValid = isValidCoffeecAppEmail(email)
    val canSubmit = !submitting &&
        phoneValid &&
        emailValid &&
        passwordCheck.isValid &&
        password == confirmPassword &&
        acceptTerms &&
        acceptPrivacy &&
        confirmAge16

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .imePadding()
            .padding(start = 24.dp, end = 24.dp, bottom = 24.dp)
            .testTag(CoffeecAppTestTags.SIGNUP_PAGE),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        OutlinedTextField(
            value = phone,
            onValueChange = onPhoneChange,
            enabled = !submitting,
            singleLine = true,
            label = { Text(stringResource(R.string.coffeecapp_login_phone)) },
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
                .testTag(CoffeecAppTestTags.SIGNUP_PHONE),
            colors = accentFieldColors(),
        )

        OutlinedTextField(
            value = email,
            onValueChange = onEmailChange,
            enabled = !submitting,
            singleLine = true,
            isError = email.isNotBlank() && !emailValid,
            label = { Text(stringResource(R.string.coffeecapp_signup_email)) },
            leadingIcon = { Icon(Icons.Outlined.AlternateEmail, contentDescription = null) },
            supportingText = if (email.isNotBlank() && !emailValid) {
                { Text(stringResource(R.string.coffeecapp_email_invalid)) }
            } else {
                null
            },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier
                .fillMaxWidth()
                .testTag(CoffeecAppTestTags.SIGNUP_EMAIL),
            colors = accentFieldColors(),
        )

        PasswordTextField(
            value = password,
            onValueChange = onPasswordChange,
            enabled = !submitting,
            labelRes = R.string.coffeecapp_login_password,
            leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
            imeAction = ImeAction.Next,
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier
                .fillMaxWidth()
                .testTag(CoffeecAppTestTags.SIGNUP_PASSWORD),
        )

        CoffeecAppPasswordChecklist(check = passwordCheck)

        PasswordTextField(
            value = confirmPassword,
            onValueChange = onConfirmPasswordChange,
            enabled = !submitting,
            labelRes = R.string.coffeecapp_signup_confirm_password,
            leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
            isError = !passwordsMatch,
            imeAction = ImeAction.Done,
            onImeAction = { if (canSubmit) { haptic.tap(); onSubmit() } },
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier
                .fillMaxWidth()
                .testTag(CoffeecAppTestTags.SIGNUP_CONFIRM_PASSWORD),
        )
        if (!passwordsMatch) {
            Text(
                text = stringResource(R.string.coffeecapp_password_mismatch),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.error,
                modifier = Modifier.padding(horizontal = 4.dp),
            )
        }

        val lang = Locale.getDefault().language
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = scheme.surfaceContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) {
                ConsentRow(
                    checked = acceptTerms,
                    enabled = !submitting,
                    text = stringResource(R.string.coffeecapp_signup_terms),
                    onCheckedChange = onAcceptTermsChange,
                    onReadClick = { openCoffeecAppCustomTab(context, coffeecAppTermsUrl(lang), scheme.surface.toArgb()) },
                    testTag = CoffeecAppTestTags.SIGNUP_TERMS,
                )
                ConsentRow(
                    checked = acceptPrivacy,
                    enabled = !submitting,
                    text = stringResource(R.string.coffeecapp_signup_privacy),
                    onCheckedChange = onAcceptPrivacyChange,
                    onReadClick = { openCoffeecAppCustomTab(context, coffeecAppPrivacyUrl(lang), scheme.surface.toArgb()) },
                    testTag = CoffeecAppTestTags.SIGNUP_PRIVACY,
                )
                ConsentRow(
                    checked = confirmAge16,
                    enabled = !submitting,
                    text = stringResource(R.string.coffeecapp_signup_age),
                    onCheckedChange = onConfirmAge16Change,
                    onReadClick = null,
                    testTag = CoffeecAppTestTags.SIGNUP_AGE,
                )
            }
        }

        if (!errorMessage.isNullOrBlank()) {
            Text(
                text = errorMessage,
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.error,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        Button(
            colors = ConnectedButtonPairDefaults.primaryColors(),
            onClick = { haptic.tap(); onSubmit() },
            enabled = canSubmit,
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 4.dp)
                .heightIn(min = ButtonDefaults.MediumContainerHeight)
                .testTag(CoffeecAppTestTags.SIGNUP_SUBMIT),
            contentPadding = ButtonDefaults.MediumContentPadding,
        ) {
            if (submitting) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp,
                    color = scheme.onPrimary,
                )
                Spacer(Modifier.width(10.dp))
            }
            Text(
                text = stringResource(R.string.coffeecapp_signup_submit),
                style = MaterialTheme.typography.titleMediumEmphasized,
            )
        }
        Spacer(Modifier.height(4.dp))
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

@Composable
internal fun CoffeecAppPasswordChecklist(
    check: CoffeecAppPasswordCheck,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = scheme.surfaceContainer,
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(
                text = stringResource(R.string.coffeecapp_password_rules_title),
                style = MaterialTheme.typography.labelMedium,
                color = scheme.onSurfaceVariant,
                fontWeight = FontWeight.SemiBold,
            )
            PasswordRuleItem(met = check.lengthOk, label = stringResource(R.string.coffeecapp_password_rule_length))
            PasswordRuleItem(met = check.hasUppercase, label = stringResource(R.string.coffeecapp_password_rule_upper))
            PasswordRuleItem(met = check.hasLowercase, label = stringResource(R.string.coffeecapp_password_rule_lower))
            PasswordRuleItem(met = check.hasDigit, label = stringResource(R.string.coffeecapp_password_rule_digit))
            PasswordRuleItem(met = check.hasSpecial, label = stringResource(R.string.coffeecapp_password_rule_special))
        }
    }
}

@Composable
private fun PasswordRuleItem(met: Boolean, label: String) {
    val scheme = MaterialTheme.colorScheme
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(
            imageVector = if (met) Icons.Outlined.CheckCircle else Icons.Outlined.RadioButtonUnchecked,
            contentDescription = null,
            tint = if (met) scheme.primary else scheme.onSurfaceVariant,
            modifier = Modifier.size(16.dp),
        )
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = if (met) scheme.onSurface else scheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ConsentRow(
    checked: Boolean,
    enabled: Boolean,
    text: String,
    onCheckedChange: (Boolean) -> Unit,
    onReadClick: (() -> Unit)?,
    testTag: String,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(enabled = enabled) { onCheckedChange(!checked) }
            .padding(vertical = 2.dp)
            .testTag(testTag),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(
            checked = checked,
            onCheckedChange = if (enabled) onCheckedChange else null,
        )
        Text(
            text = text,
            style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.weight(1f),
        )
        if (onReadClick != null) {
            TextButton(onClick = onReadClick, enabled = enabled) {
                Text(
                    text = stringResource(R.string.coffeecapp_signup_read),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}
