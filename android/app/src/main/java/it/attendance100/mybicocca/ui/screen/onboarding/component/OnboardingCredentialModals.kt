package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.MarkEmailRead
import androidx.compose.material.icons.outlined.MarkEmailUnread
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingUiState
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState

private val ModalFieldShape = RoundedCornerShape(16.dp)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun Esse3LoginModalSheet(
    emailInput: String,
    emailError: Boolean,
    password: String,
    connectionState: ServiceConnectionState,
    controller: ModalSheetController,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onConnect: () -> Unit,
    onDismiss: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val keyboard = LocalSoftwareKeyboardController.current
    val loading = connectionState == ServiceConnectionState.Loading
    val showDefaultSuffix = '@' !in emailInput

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !loading,
        confirmDismiss = { !loading },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .padding(start = 24.dp, end = 24.dp, top = 4.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            CredentialModalHeader(
                icon = Icons.Outlined.School,
                iconShape = MaterialShapes.Cookie9Sided.toShape(),
                title = stringResource(R.string.onboarding_esse3_modal_title),
                subtitle = stringResource(R.string.onboarding_esse3_modal_subtitle),
            )

            OutlinedTextField(
                value = emailInput,
                onValueChange = onEmailChange,
                enabled = !loading,
                singleLine = true,
                isError = emailError,
                shape = ModalFieldShape,
                label = { Text(stringResource(R.string.onboarding_esse3_email_label)) },
                placeholder = { Text(stringResource(R.string.onboarding_esse3_email_placeholder)) },
                leadingIcon = { Icon(Icons.Outlined.AlternateEmail, contentDescription = null) },
                suffix = if (showDefaultSuffix) {
                    {
                        Text(
                            text = "@${OnboardingUiState.CAMPUS_DOMAIN}",
                            color = scheme.onSurfaceVariant,
                        )
                    }
                } else {
                    null
                },
                supportingText = if (emailError) {
                    { Text(stringResource(R.string.onboarding_esse3_email_error)) }
                } else {
                    null
                },
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Email,
                    imeAction = ImeAction.Next,
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag(OnboardingTestTags.ESSE3_EMAIL)
                    .semantics { contentType = ContentType.EmailAddress },
            )

            PasswordTextField(
                value = password,
                onValueChange = onPasswordChange,
                enabled = !loading,
                shape = ModalFieldShape,
                labelRes = R.string.onboarding_esse3_password_label,
                leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
                imeAction = ImeAction.Done,
                onImeAction = {
                    if (emailInput.isNotBlank() && password.isNotBlank()) {
                        keyboard?.hide()
                        onConnect()
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag(OnboardingTestTags.ESSE3_PASSWORD),
            )

            Spacer(Modifier.height(4.dp))

            OnboardingPrimaryButton(
                text = stringResource(R.string.onboarding_esse3_cta),
                enabled = emailInput.isNotBlank() && password.isNotBlank(),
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

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun AffluencesLoginModalSheet(
    email: String,
    connectionState: ServiceConnectionState,
    controller: ModalSheetController,
    onEmailChange: (String) -> Unit,
    onSendVerification: () -> Unit,
    onVerifyLink: () -> Unit,
    onDismiss: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val keyboard = LocalSoftwareKeyboardController.current
    val loading = connectionState == ServiceConnectionState.Loading
    val awaiting = connectionState == ServiceConnectionState.AwaitingAction
    val showDefaultSuffix = '@' !in email

    val infinite = rememberInfiniteTransition(label = "affluences_modal_pulse")
    val iconPulse by infinite.animateFloat(
        initialValue = 1f,
        targetValue = 1.09f,
        animationSpec = infiniteRepeatable(tween(900, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "affluences_modal_scale",
    )

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !loading,
        confirmDismiss = { !loading },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .padding(start = 24.dp, end = 24.dp, top = 4.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            CredentialModalHeader(
                icon = Icons.Outlined.LocalLibrary,
                iconShape = MaterialShapes.SoftBurst.toShape(),
                title = stringResource(R.string.onboarding_affluences_modal_title),
                subtitle = stringResource(R.string.onboarding_affluences_modal_subtitle),
            )

            AnimatedContent(
                targetState = awaiting,
                transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(160)) },
                label = "affluences_modal_body",
                modifier = Modifier.fillMaxWidth(),
            ) { isAwaiting ->
                if (isAwaiting) {
                    Surface(
                        shape = RoundedCornerShape(22.dp),
                        color = scheme.primaryContainer.copy(alpha = 0.55f),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(18.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .scale(iconPulse)
                                    .size(46.dp)
                                    .clip(MaterialShapes.Cookie9Sided.toShape())
                                    .background(scheme.primary),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.Outlined.MarkEmailUnread,
                                    contentDescription = null,
                                    tint = scheme.onPrimary,
                                    modifier = Modifier.size(22.dp),
                                )
                            }
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Text(
                                    text = stringResource(R.string.onboarding_affluences_modal_sent_title),
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = scheme.onSurface,
                                )
                                Text(
                                    text = stringResource(
                                        R.string.onboarding_affluences_card_sent_body,
                                        OnboardingUiState.normalizeEmail(email),
                                    ),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = scheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                } else {
                    OutlinedTextField(
                        value = email,
                        onValueChange = onEmailChange,
                        enabled = !loading,
                        singleLine = true,
                        shape = ModalFieldShape,
                        label = { Text(stringResource(R.string.onboarding_esse3_email_label)) },
                        placeholder = { Text(stringResource(R.string.onboarding_esse3_email_placeholder)) },
                        leadingIcon = { Icon(Icons.Outlined.AlternateEmail, contentDescription = null) },
                        suffix = if (showDefaultSuffix) {
                            {
                                Text(
                                    text = "@${OnboardingUiState.CAMPUS_DOMAIN}",
                                    color = scheme.onSurfaceVariant,
                                )
                            }
                        } else {
                            null
                        },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Done,
                        ),
                        keyboardActions = KeyboardActions(
                            onDone = {
                                if (email.isNotBlank()) {
                                    keyboard?.hide()
                                    onSendVerification()
                                }
                            },
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                OnboardingPrimaryButton(
                    text = if (awaiting) {
                        stringResource(R.string.onboarding_affluences_verify_cta)
                    } else {
                        stringResource(R.string.onboarding_affluences_send_cta)
                    },
                    leadingIcon = if (awaiting) Icons.Outlined.TaskAlt else Icons.Outlined.MarkEmailRead,
                    enabled = awaiting || email.isNotBlank(),
                    loading = loading,
                    onClick = {
                        keyboard?.hide()
                        if (awaiting) onVerifyLink() else onSendVerification()
                    },
                    modifier = Modifier.testTag(OnboardingTestTags.AFFLUENCES_SEND),
                )

                if (awaiting) {
                    TextButton(
                        onClick = {
                            haptic.tap()
                            onSendVerification()
                        },
                        enabled = !loading,
                        modifier = Modifier.heightIn(min = 42.dp),
                    ) {
                        Text(
                            text = stringResource(R.string.onboarding_affluences_resend),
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
internal fun MensaLoginModalSheet(
    email: String,
    password: String,
    connectionState: ServiceConnectionState,
    controller: ModalSheetController,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onConnect: () -> Unit,
    onDismiss: () -> Unit,
) {
    val keyboard = LocalSoftwareKeyboardController.current
    val loading = connectionState == ServiceConnectionState.Loading

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !loading,
        confirmDismiss = { !loading },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .padding(start = 24.dp, end = 24.dp, top = 4.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            CredentialModalHeader(
                icon = Icons.Outlined.Restaurant,
                iconShape = MaterialShapes.Sunny.toShape(),
                title = stringResource(R.string.onboarding_mensa_modal_title),
                subtitle = stringResource(R.string.onboarding_mensa_modal_subtitle),
            )

            OutlinedTextField(
                value = email,
                onValueChange = onEmailChange,
                enabled = !loading,
                singleLine = true,
                shape = ModalFieldShape,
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
                shape = ModalFieldShape,
                labelRes = R.string.onboarding_mensa_password_label,
                leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
                imeAction = ImeAction.Done,
                onImeAction = {
                    if (email.isNotBlank() && password.isNotBlank()) {
                        keyboard?.hide()
                        onConnect()
                    }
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
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CredentialModalHeader(
    icon: ImageVector,
    iconShape: Shape,
    title: String,
    subtitle: String,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(
            modifier = Modifier
                .size(48.dp)
                .clip(iconShape)
                .background(scheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = scheme.onPrimaryContainer,
                modifier = Modifier.size(24.dp),
            )
        }
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleLargeEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
            )
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
            )
        }
    }
}
