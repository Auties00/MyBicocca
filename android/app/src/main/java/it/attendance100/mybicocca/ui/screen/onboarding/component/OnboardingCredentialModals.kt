package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.School
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState

private val ModalFieldShape = RoundedCornerShape(16.dp)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun Esse3LoginModalSheet(
    email: String,
    password: String,
    connectionState: ServiceConnectionState,
    controller: ModalSheetController,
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
                icon = Icons.Outlined.School,
                iconShape = MaterialShapes.Cookie9Sided.toShape(),
                title = stringResource(R.string.onboarding_esse3_modal_title),
                subtitle = stringResource(R.string.onboarding_esse3_modal_subtitle),
            )

            ReadOnlyEmailPill(
                label = stringResource(R.string.onboarding_esse3_username_label),
                email = email,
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
                    if (password.isNotBlank()) {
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

@Composable
internal fun ReadOnlyEmailPill(
    label: String,
    email: String,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = ModalFieldShape,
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
