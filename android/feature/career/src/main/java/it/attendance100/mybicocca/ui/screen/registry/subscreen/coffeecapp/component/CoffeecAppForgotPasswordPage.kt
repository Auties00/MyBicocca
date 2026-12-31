package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPairDefaults
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppResetPasswordChannel
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppPhone
import it.attendance100.mybicocca.domain.model.phone.DialRegions
import it.attendance100.mybicocca.ui.component.input.DialRegionButton
import it.attendance100.mybicocca.ui.component.input.DialRegionPickerSheet
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.input.rememberDeviceDialRegion
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags

/** Native CoffeecApp password reset form (phone + Email/SMS channel + reCAPTCHA). */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun CoffeecAppForgotPasswordPage(
    phone: String,
    region: String?,
    channel: CoffeecAppResetPasswordChannel,
    submitting: Boolean,
    sent: Boolean,
    errorMessage: String?,
    onPhoneChange: (String) -> Unit,
    onRegionChange: (String) -> Unit,
    onChannelChange: (CoffeecAppResetPasswordChannel) -> Unit,
    onSubmit: () -> Unit,
    onBackToLogin: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val deviceRegion = rememberDeviceDialRegion()
    val dialRegion = DialRegions.byIso(region) ?: deviceRegion
    var pickingRegion by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(dialRegion) { if (region == null) onRegionChange(dialRegion.iso) }

    val phoneValid = normalizeCoffeecAppPhone(phone, dialRegion.dialCode) != null

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .imePadding()
            .padding(start = 24.dp, end = 24.dp, bottom = 24.dp)
            .testTag(CoffeecAppTestTags.FORGOT_PAGE),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        if (sent) {
            Surface(
                shape = RoundedCornerShape(24.dp),
                color = scheme.secondaryContainer,
                contentColor = scheme.onSecondaryContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(
                        Icons.Outlined.CheckCircle,
                        contentDescription = null,
                        modifier = Modifier.size(36.dp),
                    )
                    Text(
                        text = stringResource(R.string.coffeecapp_forgot_sent_title),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = stringResource(R.string.coffeecapp_forgot_sent_body),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }
            Button(
                colors = ConnectedButtonPairDefaults.primaryColors(),
                onClick = { haptic.tap(); onBackToLogin() },
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight),
                contentPadding = ButtonDefaults.MediumContentPadding,
            ) {
                Text(
                    text = stringResource(R.string.coffeecapp_forgot_back_to_login),
                    style = MaterialTheme.typography.titleMediumEmphasized,
                )
            }
            return
        }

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
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done),
            shape = RoundedCornerShape(20.dp),
            modifier = Modifier
                .fillMaxWidth()
                .testTag(CoffeecAppTestTags.FORGOT_PHONE),
            colors = accentFieldColors(),
        )

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = stringResource(R.string.coffeecapp_forgot_channel),
                style = MaterialTheme.typography.labelLarge,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 4.dp),
            )
            SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                val channels = CoffeecAppResetPasswordChannel.entries
                channels.forEachIndexed { index, option ->
                    SegmentedButton(
                        selected = channel == option,
                        onClick = { haptic.tap(); onChannelChange(option) },
                        enabled = !submitting,
                        shape = SegmentedButtonDefaults.itemShape(index = index, count = channels.size),
                        icon = {
                            Icon(
                                imageVector = when (option) {
                                    CoffeecAppResetPasswordChannel.Email -> Icons.Outlined.Email
                                    CoffeecAppResetPasswordChannel.Sms -> Icons.Outlined.Phone
                                },
                                contentDescription = null,
                                modifier = Modifier.size(18.dp),
                            )
                        },
                    ) {
                        Text(
                            text = stringResource(
                                when (option) {
                                    CoffeecAppResetPasswordChannel.Email -> R.string.coffeecapp_forgot_channel_email
                                    CoffeecAppResetPasswordChannel.Sms -> R.string.coffeecapp_forgot_channel_sms
                                },
                            ),
                        )
                    }
                }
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
            enabled = !submitting && phoneValid,
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = ButtonDefaults.MediumContainerHeight)
                .testTag(CoffeecAppTestTags.FORGOT_SUBMIT),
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
                text = stringResource(R.string.coffeecapp_forgot_submit),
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
