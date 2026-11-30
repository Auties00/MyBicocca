package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.Fingerprint
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.MarkEmailRead
import androidx.compose.material.icons.outlined.PlayCircle
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material3.AssistChip
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.brand.MyBicoccaWordmark
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.screen.lock.BiometricCapability
import it.attendance100.mybicocca.ui.screen.lock.rememberBiometricCapability
import it.attendance100.mybicocca.ui.screen.onboarding.AccountProtectionDraft
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingMode
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingUiState
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState

private val FieldShape = RoundedCornerShape(16.dp)
private val ProtectionTimeoutOptions = listOf(0, 1, 5, 15)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun WelcomeStepForm(
    morphWordmark: Boolean,
    onStart: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        MyBicoccaWordmark(
            fontSize = 36.sp,
            fontWeight = FontWeight.Bold,
            sharedElement = morphWordmark,
        )
        Text(
            text = stringResource(R.string.onboarding_welcome_headline),
            style = MaterialTheme.typography.headlineMediumEmphasized,
            fontWeight = FontWeight.Bold,
            color = scheme.onSurface,
        )
        Text(
            text = stringResource(R.string.onboarding_welcome_body),
            style = MaterialTheme.typography.bodyLarge,
            color = scheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(8.dp))
        OnboardingPrimaryButton(
            text = stringResource(R.string.onboarding_welcome_cta),
            leadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
            onClick = onStart,
            modifier = Modifier.testTag(OnboardingTestTags.WELCOME_START),
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalLayoutApi::class)
@Composable
internal fun AccountSetupStepForm(
    state: OnboardingUiState,
    onEmailChange: (String) -> Unit,
    onAppendCampusDomain: () -> Unit,
    onProtectionEnabledChange: (Boolean) -> Unit,
    onProtectionTimeoutChange: (Int) -> Unit,
    onSecureScreenChange: (Boolean) -> Unit,
    onContinue: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val keyboard = LocalSoftwareKeyboardController.current
    val biometricCapability = rememberBiometricCapability()
    val showDomainChip = state.emailInput.isNotBlank() && '@' !in state.emailInput

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                text = if (state.mode == OnboardingMode.AddAccount) {
                    stringResource(R.string.onboarding_account_title_add)
                } else {
                    stringResource(R.string.onboarding_account_title)
                },
                style = MaterialTheme.typography.headlineSmallEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
            )
            Text(
                text = stringResource(R.string.onboarding_account_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
            )
        }

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = state.emailInput,
                onValueChange = onEmailChange,
                shape = FieldShape,
                singleLine = true,
                isError = state.emailError,
                label = { Text(stringResource(R.string.onboarding_account_email_label)) },
                placeholder = { Text(stringResource(R.string.onboarding_account_email_placeholder)) },
                leadingIcon = { Icon(Icons.Outlined.AlternateEmail, contentDescription = null) },
                supportingText = {
                    Text(
                        text = if (state.emailError) {
                            stringResource(R.string.onboarding_account_email_error)
                        } else {
                            stringResource(R.string.onboarding_account_email_hint)
                        },
                    )
                },
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Email,
                    imeAction = ImeAction.Done,
                ),
                keyboardActions = KeyboardActions(
                    onDone = {
                        keyboard?.hide()
                        onContinue()
                    },
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag(OnboardingTestTags.ACCOUNT_EMAIL)
                    .semantics { contentType = ContentType.EmailAddress },
            )

            AnimatedVisibility(visible = showDomainChip) {
                AssistChip(
                    onClick = {
                        haptic.tap()
                        onAppendCampusDomain()
                    },
                    label = { Text(stringResource(R.string.onboarding_account_domain_chip)) },
                )
            }
        }

        AccountProtectionCard(
            draft = state.protection,
            biometricCapability = biometricCapability,
            onLockEnabledChange = onProtectionEnabledChange,
            onTimeoutChange = onProtectionTimeoutChange,
            onSecureScreenChange = onSecureScreenChange,
        )

        Spacer(Modifier.height(4.dp))
        OnboardingPrimaryButton(
            text = stringResource(R.string.onboarding_account_cta),
            enabled = state.emailInput.isNotBlank(),
            onClick = {
                keyboard?.hide()
                onContinue()
            },
            modifier = Modifier.testTag(OnboardingTestTags.ACCOUNT_CONTINUE),
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AccountProtectionCard(
    draft: AccountProtectionDraft,
    biometricCapability: BiometricCapability,
    onLockEnabledChange: (Boolean) -> Unit,
    onTimeoutChange: (Int) -> Unit,
    onSecureScreenChange: (Boolean) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val haptic = rememberHapticManager()

    Surface(
        shape = RoundedCornerShape(24.dp),
        color = scheme.surfaceContainerLow,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .background(
                            if (draft.lockEnabled) scheme.tertiaryContainer else scheme.surfaceContainerHigh,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = if (draft.lockEnabled) Icons.Outlined.Fingerprint else Icons.Outlined.Shield,
                        contentDescription = null,
                        tint = if (draft.lockEnabled) scheme.onTertiaryContainer else scheme.onSurfaceVariant,
                        modifier = Modifier.size(22.dp),
                    )
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = stringResource(R.string.onboarding_account_protection_title),
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = scheme.onSurface,
                    )
                    Text(
                        text = stringResource(R.string.onboarding_account_protection_subtitle),
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                    )
                }
                Switch(
                    checked = draft.lockEnabled,
                    onCheckedChange = { enabled ->
                        haptic.tap()
                        onLockEnabledChange(enabled)
                    },
                    modifier = Modifier.testTag(OnboardingTestTags.ACCOUNT_PROTECTION_TOGGLE),
                )
            }

            AnimatedVisibility(
                visible = draft.lockEnabled,
                enter = expandVertically(motion.defaultSpatialSpec()) + fadeIn(motion.defaultEffectsSpec()),
                exit = shrinkVertically(motion.defaultSpatialSpec()) + fadeOut(motion.defaultEffectsSpec()),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    HorizontalDivider(color = scheme.outlineVariant.copy(alpha = 0.5f))

                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = stringResource(R.string.onboarding_account_protection_timeout),
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.Medium,
                            color = scheme.onSurface,
                        )
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            ProtectionTimeoutOptions.forEach { minutes ->
                                FilterChip(
                                    selected = draft.timeoutMinutes == minutes,
                                    onClick = {
                                        haptic.feather()
                                        onTimeoutChange(minutes)
                                    },
                                    label = { Text(timeoutOptionLabel(minutes)) },
                                )
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.onboarding_account_protection_private_title),
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.Medium,
                                color = scheme.onSurface,
                            )
                            Text(
                                text = stringResource(R.string.onboarding_account_protection_private_subtitle),
                                style = MaterialTheme.typography.bodySmall,
                                color = scheme.onSurfaceVariant,
                            )
                        }
                        Switch(
                            checked = draft.secureScreen,
                            onCheckedChange = { enabled ->
                                haptic.tap()
                                onSecureScreenChange(enabled)
                            },
                        )
                    }

                    if (biometricCapability != BiometricCapability.Available) {
                        Text(
                            text = stringResource(R.string.onboarding_account_protection_bio_unavailable),
                            style = MaterialTheme.typography.bodySmall,
                            color = scheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun timeoutOptionLabel(minutes: Int): String = when (minutes) {
    0 -> stringResource(R.string.onboarding_account_protection_timeout_now)
    1 -> stringResource(R.string.onboarding_account_protection_timeout_1m)
    5 -> stringResource(R.string.onboarding_account_protection_timeout_5m)
    else -> stringResource(R.string.onboarding_account_protection_timeout_15m)
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun Esse3StepForm(
    email: String,
    password: String,
    connectionState: ServiceConnectionState,
    onPasswordChange: (String) -> Unit,
    onConnect: () -> Unit,
    onContinue: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val keyboard = LocalSoftwareKeyboardController.current
    val connected = connectionState == ServiceConnectionState.Connected
    val loading = connectionState == ServiceConnectionState.Loading

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        ServiceStepHeader(
            eyebrow = stringResource(R.string.onboarding_esse3_eyebrow),
            title = stringResource(R.string.onboarding_esse3_title),
            body = stringResource(R.string.onboarding_esse3_body),
            required = true,
            connected = connected,
        )

        AnimatedContent(
            targetState = connected,
            transitionSpec = { fadeIn() togetherWith fadeOut() },
            label = "esse3_state",
        ) { isConnected ->
            if (isConnected) {
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    ConnectedServiceBanner(
                        title = stringResource(R.string.onboarding_esse3_connected_title),
                        body = stringResource(R.string.onboarding_esse3_connected_body),
                    )
                    OnboardingPrimaryButton(
                        text = stringResource(R.string.onboarding_continue),
                        leadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                        onClick = onContinue,
                        modifier = Modifier.testTag(OnboardingTestTags.ESSE3_CONTINUE),
                    )
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    ReadOnlyEmailPill(
                        label = stringResource(R.string.onboarding_esse3_username_label),
                        email = email,
                    )
                    PasswordTextField(
                        value = password,
                        onValueChange = onPasswordChange,
                        enabled = !loading,
                        shape = FieldShape,
                        labelRes = R.string.onboarding_esse3_password_label,
                        leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
                        imeAction = ImeAction.Done,
                        onImeAction = {
                            keyboard?.hide()
                            onConnect()
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag(OnboardingTestTags.ESSE3_PASSWORD),
                    )
                    Spacer(Modifier.height(4.dp))
                    OnboardingPrimaryButton(
                        text = stringResource(R.string.onboarding_esse3_cta),
                        enabled = password.isNotBlank(),
                        loading = loading,
                        onClick = {
                            keyboard?.hide()
                            onConnect()
                        },
                        modifier = Modifier.testTag(OnboardingTestTags.ESSE3_CONNECT),
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun ElearningStepForm(
    connectionState: ServiceConnectionState,
    onLaunchBrowserLogin: () -> Unit,
    onContinue: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val connected = connectionState == ServiceConnectionState.Connected
    val awaiting = connectionState == ServiceConnectionState.AwaitingAction

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        ServiceStepHeader(
            eyebrow = stringResource(R.string.onboarding_elearning_eyebrow),
            title = stringResource(R.string.onboarding_elearning_title),
            body = stringResource(R.string.onboarding_elearning_body),
            required = true,
            connected = connected,
        )

        AnimatedContent(
            targetState = connected,
            transitionSpec = { fadeIn() togetherWith fadeOut() },
            label = "elearning_state",
        ) { isConnected ->
            if (isConnected) {
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    ConnectedServiceBanner(
                        title = stringResource(R.string.onboarding_elearning_connected_title),
                        body = stringResource(R.string.onboarding_elearning_connected_body),
                    )
                    OnboardingPrimaryButton(
                        text = stringResource(R.string.onboarding_continue),
                        leadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                        onClick = onContinue,
                        modifier = Modifier.testTag(OnboardingTestTags.ELEARNING_CONTINUE),
                    )
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Surface(
                        shape = RoundedCornerShape(20.dp),
                        color = scheme.surfaceContainerLow,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            if (awaiting) {
                                LoadingIndicator(
                                    modifier = Modifier.size(28.dp),
                                    color = scheme.primary,
                                )
                            } else {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Rounded.OpenInNew,
                                    contentDescription = null,
                                    tint = scheme.primary,
                                    modifier = Modifier.size(22.dp),
                                )
                            }
                            Text(
                                text = if (awaiting) {
                                    stringResource(R.string.onboarding_elearning_waiting)
                                } else {
                                    stringResource(R.string.onboarding_elearning_browser_note)
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = scheme.onSurfaceVariant,
                            )
                        }
                    }

                    OnboardingPrimaryButton(
                        text = if (awaiting) {
                            stringResource(R.string.onboarding_elearning_reopen)
                        } else {
                            stringResource(R.string.onboarding_elearning_cta)
                        },
                        leadingIcon = Icons.AutoMirrored.Rounded.OpenInNew,
                        onClick = onLaunchBrowserLogin,
                        modifier = Modifier.testTag(OnboardingTestTags.ELEARNING_LOGIN),
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun AffluencesStepForm(
    email: String,
    connectionState: ServiceConnectionState,
    onSendVerification: () -> Unit,
    onVerifyLink: () -> Unit,
    onSkip: () -> Unit,
    onContinue: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val connected = connectionState == ServiceConnectionState.Connected
    val awaiting = connectionState == ServiceConnectionState.AwaitingAction
    val loading = connectionState == ServiceConnectionState.Loading

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        ServiceStepHeader(
            eyebrow = stringResource(R.string.onboarding_affluences_eyebrow),
            title = stringResource(R.string.onboarding_affluences_title),
            body = stringResource(R.string.onboarding_affluences_body),
            required = false,
            connected = connected,
        )

        AnimatedContent(
            targetState = connected,
            transitionSpec = { fadeIn() togetherWith fadeOut() },
            label = "affluences_state",
        ) { isConnected ->
            if (isConnected) {
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    ConnectedServiceBanner(
                        title = stringResource(R.string.onboarding_affluences_connected_title),
                        body = stringResource(R.string.onboarding_affluences_connected_body),
                    )
                    OnboardingPrimaryButton(
                        text = stringResource(R.string.onboarding_continue),
                        leadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                        onClick = onContinue,
                    )
                }
            } else {
                Column(
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    ReadOnlyEmailPill(
                        label = stringResource(R.string.onboarding_affluences_email_note),
                        email = email,
                    )
                    Spacer(Modifier.height(2.dp))
                    OnboardingPrimaryButton(
                        text = if (awaiting) {
                            stringResource(R.string.onboarding_affluences_verify_cta)
                        } else {
                            stringResource(R.string.onboarding_affluences_send_cta)
                        },
                        leadingIcon = if (awaiting) Icons.Outlined.TaskAlt else Icons.Outlined.MarkEmailRead,
                        loading = loading,
                        onClick = if (awaiting) onVerifyLink else onSendVerification,
                        modifier = Modifier.testTag(OnboardingTestTags.AFFLUENCES_SEND),
                    )
                    if (awaiting) {
                        TextButton(
                            onClick = {
                                haptic.tap()
                                onSendVerification()
                            },
                            enabled = !loading,
                        ) {
                            Text(stringResource(R.string.onboarding_affluences_resend))
                        }
                    }
                    OutlinedButton(
                        onClick = {
                            haptic.tap()
                            onSkip()
                        },
                        enabled = !loading,
                        shapes = ButtonDefaults.shapes(),
                        contentPadding = ButtonDefaults.MediumContentPadding,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = ButtonDefaults.MediumContainerHeight)
                            .testTag(OnboardingTestTags.AFFLUENCES_SKIP),
                    ) {
                        Text(
                            text = stringResource(R.string.onboarding_skip_for_now),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun MensaStepForm(
    email: String,
    password: String,
    connectionState: ServiceConnectionState,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onConnect: () -> Unit,
    onSkip: () -> Unit,
    onContinue: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val keyboard = LocalSoftwareKeyboardController.current
    val connected = connectionState == ServiceConnectionState.Connected
    val loading = connectionState == ServiceConnectionState.Loading

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        ServiceStepHeader(
            eyebrow = stringResource(R.string.onboarding_mensa_eyebrow),
            title = stringResource(R.string.onboarding_mensa_title),
            body = stringResource(R.string.onboarding_mensa_body),
            required = false,
            connected = connected,
        )

        AnimatedContent(
            targetState = connected,
            transitionSpec = { fadeIn() togetherWith fadeOut() },
            label = "mensa_state",
        ) { isConnected ->
            if (isConnected) {
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    ConnectedServiceBanner(
                        title = stringResource(R.string.onboarding_mensa_connected_title),
                        body = stringResource(R.string.onboarding_mensa_connected_body),
                    )
                    OnboardingPrimaryButton(
                        text = stringResource(R.string.onboarding_continue),
                        leadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                        onClick = onContinue,
                    )
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedTextField(
                        value = email,
                        onValueChange = onEmailChange,
                        enabled = !loading,
                        singleLine = true,
                        shape = FieldShape,
                        label = { Text(stringResource(R.string.onboarding_mensa_email_label)) },
                        leadingIcon = { Icon(Icons.Outlined.AlternateEmail, contentDescription = null) },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Next,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    PasswordTextField(
                        value = password,
                        onValueChange = onPasswordChange,
                        enabled = !loading,
                        shape = FieldShape,
                        labelRes = R.string.onboarding_mensa_password_label,
                        leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
                        imeAction = ImeAction.Done,
                        onImeAction = {
                            keyboard?.hide()
                            onConnect()
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag(OnboardingTestTags.MENSA_PASSWORD),
                    )
                    Spacer(Modifier.height(4.dp))
                    OnboardingPrimaryButton(
                        text = stringResource(R.string.onboarding_mensa_cta),
                        enabled = email.isNotBlank() && password.isNotBlank(),
                        loading = loading,
                        onClick = {
                            keyboard?.hide()
                            onConnect()
                        },
                        modifier = Modifier.testTag(OnboardingTestTags.MENSA_CONNECT),
                    )
                    OutlinedButton(
                        onClick = {
                            haptic.tap()
                            onSkip()
                        },
                        enabled = !loading,
                        shapes = ButtonDefaults.shapes(),
                        contentPadding = ButtonDefaults.MediumContentPadding,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = ButtonDefaults.MediumContainerHeight)
                            .testTag(OnboardingTestTags.MENSA_SKIP),
                    ) {
                        Text(
                            text = stringResource(R.string.onboarding_skip_for_now),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun OptionalServicesStepForm(
    state: OnboardingUiState,
    onSendAffluences: () -> Unit,
    onVerifyAffluences: () -> Unit,
    onMensaEmailChange: (String) -> Unit,
    onMensaPasswordChange: (String) -> Unit,
    onConnectMensa: () -> Unit,
    onFinish: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    var expandAffluences by rememberSaveable { mutableStateOf(false) }
    var expandMensa by rememberSaveable { mutableStateOf(false) }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            RequirementPill(required = false, connected = false)
            Spacer(Modifier.height(2.dp))
            Text(
                text = stringResource(R.string.onboarding_optional_title),
                style = MaterialTheme.typography.headlineSmallEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
            )
            Text(
                text = stringResource(R.string.onboarding_optional_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
            )
        }

        ExpandableOptionalServiceCard(
            icon = Icons.Outlined.LocalLibrary,
            title = stringResource(R.string.onboarding_service_affluences),
            subtitle = stringResource(R.string.onboarding_affluences_eyebrow),
            status = state.affluencesState,
            expanded = expandAffluences,
            onToggleExpand = { expandAffluences = !expandAffluences },
        ) {
            val awaiting = state.affluencesState == ServiceConnectionState.AwaitingAction
            val loading = state.affluencesState == ServiceConnectionState.Loading
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = state.normalizedEmail,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    color = scheme.onSurface,
                )
                OnboardingPrimaryButton(
                    text = if (awaiting) {
                        stringResource(R.string.onboarding_affluences_verify_cta)
                    } else {
                        stringResource(R.string.onboarding_affluences_send_cta)
                    },
                    loading = loading,
                    onClick = if (awaiting) onVerifyAffluences else onSendAffluences,
                )
            }
        }

        ExpandableOptionalServiceCard(
            icon = Icons.Outlined.Restaurant,
            title = stringResource(R.string.onboarding_service_mensa),
            subtitle = stringResource(R.string.onboarding_mensa_eyebrow),
            status = state.mensaState,
            expanded = expandMensa,
            onToggleExpand = { expandMensa = !expandMensa },
        ) {
            val loading = state.mensaState == ServiceConnectionState.Loading
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = state.effectiveMensaEmail,
                    onValueChange = onMensaEmailChange,
                    enabled = !loading,
                    singleLine = true,
                    shape = FieldShape,
                    label = { Text(stringResource(R.string.onboarding_mensa_email_label)) },
                    modifier = Modifier.fillMaxWidth(),
                )
                PasswordTextField(
                    value = state.mensaPassword,
                    onValueChange = onMensaPasswordChange,
                    enabled = !loading,
                    shape = FieldShape,
                    labelRes = R.string.onboarding_mensa_password_label,
                    imeAction = ImeAction.Done,
                    onImeAction = onConnectMensa,
                    modifier = Modifier.fillMaxWidth(),
                )
                OnboardingPrimaryButton(
                    text = stringResource(R.string.onboarding_mensa_cta),
                    enabled = state.effectiveMensaEmail.isNotBlank() && state.mensaPassword.isNotBlank(),
                    loading = loading,
                    onClick = onConnectMensa,
                )
            }
        }

        Spacer(Modifier.height(4.dp))
        OnboardingPrimaryButton(
            text = stringResource(R.string.onboarding_optional_finish_cta),
            leadingIcon = Icons.Rounded.Check,
            onClick = onFinish,
            modifier = Modifier.testTag(OnboardingTestTags.OPTIONAL_FINISH),
        )
    }
}

@Composable
private fun ExpandableOptionalServiceCard(
    icon: ImageVector,
    title: String,
    subtitle: String,
    status: ServiceConnectionState,
    expanded: Boolean,
    onToggleExpand: () -> Unit,
    content: @Composable () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val haptic = rememberHapticManager()
    val connected = status == ServiceConnectionState.Connected

    Surface(
        onClick = {
            if (!connected) {
                haptic.tap()
                onToggleExpand()
            }
        },
        shape = RoundedCornerShape(22.dp),
        color = scheme.surfaceContainerLow,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .background(if (connected) scheme.tertiaryContainer else scheme.surfaceContainerHigh),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = if (connected) Icons.Rounded.Check else icon,
                        contentDescription = null,
                        tint = if (connected) scheme.onTertiaryContainer else scheme.onSurface,
                        modifier = Modifier.size(20.dp),
                    )
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = scheme.onSurface,
                    )
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                    )
                }
                if (connected) {
                    RequirementPill(required = false, connected = true)
                } else {
                    Icon(
                        imageVector = if (expanded) Icons.Rounded.KeyboardArrowUp else Icons.Rounded.KeyboardArrowDown,
                        contentDescription = null,
                        tint = scheme.onSurfaceVariant,
                    )
                }
            }

            AnimatedVisibility(
                visible = expanded && !connected,
                enter = expandVertically(motion.defaultSpatialSpec()) + fadeIn(motion.defaultEffectsSpec()),
                exit = shrinkVertically(motion.defaultSpatialSpec()) + fadeOut(motion.defaultEffectsSpec()),
            ) {
                content()
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CompleteStepForm(
    state: OnboardingUiState,
    onFinish: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                text = stringResource(R.string.onboarding_complete_title),
                style = MaterialTheme.typography.headlineMediumEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
            )
            Text(
                text = stringResource(R.string.onboarding_complete_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
            )
        }

        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.surfaceContainerLow,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(42.dp)
                            .clip(MaterialShapes.Cookie9Sided.toShape())
                            .background(scheme.primaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = state.normalizedEmail.firstOrNull { it.isLetter() }
                                ?.uppercaseChar()?.toString() ?: "M",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = scheme.onPrimaryContainer,
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = state.normalizedEmail,
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (state.protection.lockEnabled) {
                            Text(
                                text = stringResource(R.string.onboarding_complete_protected),
                                style = MaterialTheme.typography.bodySmall,
                                color = scheme.tertiary,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }
                }

                HorizontalDivider(color = scheme.outlineVariant.copy(alpha = 0.5f))

                SummaryServiceRow(
                    icon = Icons.Outlined.School,
                    name = stringResource(R.string.onboarding_service_esse3),
                    connected = state.esse3State == ServiceConnectionState.Connected,
                )
                SummaryServiceRow(
                    icon = Icons.Outlined.PlayCircle,
                    name = stringResource(R.string.onboarding_service_elearning),
                    connected = state.elearningState == ServiceConnectionState.Connected,
                )
                SummaryServiceRow(
                    icon = Icons.Outlined.LocalLibrary,
                    name = stringResource(R.string.onboarding_service_affluences),
                    connected = state.affluencesState == ServiceConnectionState.Connected,
                )
                SummaryServiceRow(
                    icon = Icons.Outlined.Restaurant,
                    name = stringResource(R.string.onboarding_service_mensa),
                    connected = state.mensaState == ServiceConnectionState.Connected,
                )
            }
        }

        Spacer(Modifier.height(4.dp))
        OnboardingPrimaryButton(
            text = stringResource(R.string.onboarding_complete_cta),
            leadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
            onClick = onFinish,
            modifier = Modifier.testTag(OnboardingTestTags.COMPLETE_ENTER),
        )
    }
}

@Composable
private fun SummaryServiceRow(
    icon: ImageVector,
    name: String,
    connected: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = if (connected) scheme.primary else scheme.onSurfaceVariant,
            modifier = Modifier.size(20.dp),
        )
        Text(
            text = name,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Medium,
            color = scheme.onSurface,
            modifier = Modifier.weight(1f),
        )
        Surface(
            shape = CircleShape,
            color = if (connected) scheme.tertiaryContainer else scheme.surfaceContainerHigh,
        ) {
            Text(
                text = if (connected) {
                    stringResource(R.string.onboarding_badge_connected)
                } else {
                    stringResource(R.string.onboarding_badge_skipped)
                },
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.SemiBold,
                color = if (connected) scheme.onTertiaryContainer else scheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ServiceStepHeader(
    eyebrow: String,
    title: String,
    body: String,
    required: Boolean,
    connected: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            RequirementPill(required = required, connected = connected)
            Text(
                text = eyebrow,
                style = MaterialTheme.typography.labelMedium,
                color = scheme.onSurfaceVariant,
                fontWeight = FontWeight.Medium,
            )
        }
        Text(
            text = title,
            style = MaterialTheme.typography.headlineSmallEmphasized,
            fontWeight = FontWeight.Bold,
            color = scheme.onSurface,
        )
        Text(
            text = body,
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ReadOnlyEmailPill(
    label: String,
    email: String,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = scheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(
                imageVector = Icons.Outlined.AlternateEmail,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
                modifier = Modifier.size(20.dp),
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = label,
                    style = MaterialTheme.typography.labelSmall,
                    color = scheme.onSurfaceVariant,
                )
                Text(
                    text = email.ifBlank { "—" },
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
