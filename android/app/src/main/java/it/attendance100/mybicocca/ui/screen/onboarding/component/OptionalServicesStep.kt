package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingUiState
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.toShape
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingMode

/** The add-account flow's last step: optional services in expandable cards, then Finish. */
@Composable
internal fun OptionalServicesStepPage(
    state: OnboardingUiState,
    applySystemBarPadding: Boolean,
    onPrepareAffluences: () -> Unit,
    onSendAffluences: () -> Unit,
    onVerifyAffluences: () -> Unit,
    onCheckAffluencesSilently: () -> Unit,
    onMensaEmailChange: (String) -> Unit,
    onMensaPasswordChange: (String) -> Unit,
    onConnectMensa: () -> Unit,
    onFinish: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 460.dp),
            ) {
                OptionalServicesStepBody(
                    state = state,
                    onPrepareAffluences = onPrepareAffluences,
                    onSendAffluences = onSendAffluences,
                    onVerifyAffluences = onVerifyAffluences,
                    onCheckAffluencesSilently = onCheckAffluencesSilently,
                    onMensaEmailChange = onMensaEmailChange,
                    onMensaPasswordChange = onMensaPasswordChange,
                    onConnectMensa = onConnectMensa,
                )
            }
            Spacer(Modifier.height(12.dp))
        }

        OnboardingBottomActionDock(
            applySystemBarPadding = applySystemBarPadding,
            modifier = Modifier.widthIn(max = 460.dp),
        ) {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_optional_finish_cta),
                primaryLeadingIcon = Icons.Rounded.Check,
                primaryLoading = state.committing,
                primaryTestTag = OnboardingTestTags.OPTIONAL_FINISH,
                onPrimaryClick = onFinish,
            )
        }
    }
}

private val FieldShape = RoundedCornerShape(16.dp)

@Composable
internal fun OptionalServicesStepBody(
    state: OnboardingUiState,
    onPrepareAffluences: () -> Unit,
    onSendAffluences: () -> Unit,
    onVerifyAffluences: () -> Unit,
    onCheckAffluencesSilently: () -> Unit,
    onMensaEmailChange: (String) -> Unit,
    onMensaPasswordChange: (String) -> Unit,
    onConnectMensa: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val isOnline = LocalIsOnline.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val latestSilentCheck by rememberUpdatedState(onCheckAffluencesSilently)
    var expandAffluences by rememberSaveable { mutableStateOf(false) }
    var expandMensa by rememberSaveable { mutableStateOf(false) }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) latestSilentCheck()
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    Column(
        modifier = modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        CenteredServiceStepCopy(
            title = stringResource(R.string.onboarding_optional_title),
            body = stringResource(R.string.onboarding_optional_body),
        )

        ExpandableOptionalServiceCard(
            icon = Icons.Outlined.LocalLibrary,
            title = stringResource(R.string.onboarding_service_affluences),
            subtitle = stringResource(R.string.onboarding_affluences_eyebrow),
            status = state.affluencesState,
            expanded = expandAffluences,
            onToggleExpand = {
                val next = !expandAffluences
                expandAffluences = next
                if (next) onPrepareAffluences()
            },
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
                    enabled = isOnline && state.normalizedEmail.isNotBlank(),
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
                    enabled = isOnline && state.effectiveMensaEmail.isNotBlank() && state.mensaPassword.isNotBlank(),
                    loading = loading,
                    onClick = onConnectMensa,
                )
            }
        }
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
                if (!connected) {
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

@OnboardingScreenPreviews
@Composable
private fun OptionalServicesStepPagePreview() {
    OnboardingPreviewTheme {
        OptionalServicesStepPage(
            state = OnboardingUiState(mode = OnboardingMode.AddAccount, emailInput = "m.rossi"),
            applySystemBarPadding = false,
            onPrepareAffluences = {},
            onSendAffluences = {},
            onVerifyAffluences = {},
            onCheckAffluencesSilently = {},
            onMensaEmailChange = {},
            onMensaPasswordChange = {},
            onConnectMensa = {},
            onFinish = {},
        )
    }
}
