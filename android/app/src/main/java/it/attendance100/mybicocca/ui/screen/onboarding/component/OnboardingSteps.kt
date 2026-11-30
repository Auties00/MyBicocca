package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.ChairAlt
import androidx.compose.material.icons.outlined.Fingerprint
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.MarkEmailRead
import androidx.compose.material.icons.outlined.MarkEmailUnread
import androidx.compose.material.icons.outlined.NoMeals
import androidx.compose.material.icons.outlined.PeopleOutline
import androidx.compose.material.icons.outlined.PlayCircle
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.RestaurantMenu
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.TakeoutDining
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.brand.MyBicoccaWordmark
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingMode
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingStep
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingUiState
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState

private val FieldShape = RoundedCornerShape(16.dp)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun WelcomeStepCopy(
    morphWordmark: Boolean,
    centered: Boolean,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val align = if (centered) Alignment.CenterHorizontally else Alignment.Start
    val textAlign = if (centered) TextAlign.Center else TextAlign.Start

    Column(
        modifier = modifier.fillMaxWidth(),
        horizontalAlignment = align,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        MyBicoccaWordmark(
            fontSize = 32.sp,
            fontWeight = FontWeight.Bold,
            sharedElement = morphWordmark,
        )
        Text(
            text = stringResource(R.string.onboarding_welcome_headline),
            style = MaterialTheme.typography.headlineMediumEmphasized,
            fontWeight = FontWeight.Bold,
            color = scheme.onSurface,
            textAlign = textAlign,
        )
        Text(
            text = stringResource(R.string.onboarding_welcome_body),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            textAlign = textAlign,
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun AccountSetupStepBody(
    state: OnboardingUiState,
    onEmailChange: (String) -> Unit,
    onSubmit: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val keyboard = LocalSoftwareKeyboardController.current
    val showDefaultSuffix = '@' !in state.emailInput

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(24.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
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

        OutlinedTextField(
            value = state.emailInput,
            onValueChange = onEmailChange,
            shape = FieldShape,
            singleLine = true,
            isError = state.emailError,
            label = { Text(stringResource(R.string.onboarding_account_email_label)) },
            placeholder = { Text(stringResource(R.string.onboarding_account_email_placeholder)) },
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
                    onSubmit()
                },
            ),
            modifier = Modifier
                .fillMaxWidth()
                .testTag(OnboardingTestTags.ACCOUNT_EMAIL)
                .semantics { contentType = ContentType.EmailAddress },
        )
    }
}

@Composable
internal fun Esse3StepBody(
    email: String,
    password: String,
    connectionState: ServiceConnectionState,
    onPasswordChange: (String) -> Unit,
    onConnect: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val keyboard = LocalSoftwareKeyboardController.current
    val loading = connectionState == ServiceConnectionState.Loading
    val connected = connectionState == ServiceConnectionState.Connected

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        ServiceStepHeader(
            title = stringResource(R.string.onboarding_esse3_title),
            body = stringResource(R.string.onboarding_esse3_body),
            showRequiredBadge = !connected,
            showConnectedBadge = connected,
        )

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
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun ElearningStepBody(
    connectionState: ServiceConnectionState,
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
            title = stringResource(R.string.onboarding_elearning_title),
            body = stringResource(R.string.onboarding_elearning_body),
            showRequiredBadge = !connected,
            showConnectedBadge = connected,
        )

        Surface(
            shape = RoundedCornerShape(20.dp),
            color = scheme.surfaceContainerLow,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (awaiting) {
                    LoadingIndicator(
                        modifier = Modifier.size(26.dp),
                        color = scheme.primary,
                    )
                } else {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.OpenInNew,
                        contentDescription = null,
                        tint = scheme.primary,
                        modifier = Modifier.size(20.dp),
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
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun AffluencesStepBody(
    email: String,
    connectionState: ServiceConnectionState,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val awaiting = connectionState == ServiceConnectionState.AwaitingAction
    val connected = connectionState == ServiceConnectionState.Connected

    val infinite = rememberInfiniteTransition(label = "mail_pulse")
    val iconPulse by infinite.animateFloat(
        initialValue = 1f,
        targetValue = 1.09f,
        animationSpec = infiniteRepeatable(tween(900, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "mail_scale",
    )

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        ServiceStepHeader(
            title = stringResource(R.string.onboarding_affluences_title),
            body = stringResource(R.string.onboarding_affluences_body),
            showRequiredBadge = false,
            showConnectedBadge = connected,
        )

        FeatureHighlightRow(
            items = listOf(
                Icons.Outlined.PeopleOutline to stringResource(R.string.onboarding_affluences_pill_live),
                Icons.Outlined.ChairAlt to stringResource(R.string.onboarding_affluences_pill_seats),
                Icons.Outlined.LocalLibrary to stringResource(R.string.onboarding_affluences_pill_campus),
            ),
        )

        Surface(
            shape = RoundedCornerShape(24.dp),
            color = if (awaiting) scheme.primaryContainer.copy(alpha = 0.5f) else scheme.surfaceContainerLow,
            modifier = Modifier.fillMaxWidth(),
        ) {
            AnimatedContent(
                targetState = awaiting,
                transitionSpec = { fadeIn() togetherWith fadeOut() },
                label = "affluences_card",
            ) { isAwaiting ->
                Row(
                    modifier = Modifier.padding(18.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .scale(if (isAwaiting) iconPulse else 1f)
                            .size(46.dp)
                            .clip(MaterialShapes.Cookie9Sided.toShape())
                            .background(if (isAwaiting) scheme.primary else scheme.primaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = if (isAwaiting) Icons.Outlined.MarkEmailUnread else Icons.Outlined.MarkEmailRead,
                            contentDescription = null,
                            tint = if (isAwaiting) scheme.onPrimary else scheme.onPrimaryContainer,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Text(
                            text = if (isAwaiting) {
                                stringResource(R.string.onboarding_affluences_card_sent_title)
                            } else {
                                stringResource(R.string.onboarding_affluences_card_idle_title)
                            },
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onSurface,
                        )
                        Text(
                            text = if (isAwaiting) {
                                stringResource(R.string.onboarding_affluences_card_sent_body, email)
                            } else {
                                stringResource(R.string.onboarding_affluences_card_idle_body)
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = scheme.onSurfaceVariant,
                        )
                        if (!isAwaiting && email.isNotBlank()) {
                            Text(
                                text = email,
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.SemiBold,
                                color = scheme.primary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun MensaStepBody(
    email: String,
    password: String,
    connectionState: ServiceConnectionState,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onConnect: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val keyboard = LocalSoftwareKeyboardController.current
    val loading = connectionState == ServiceConnectionState.Loading
    val connected = connectionState == ServiceConnectionState.Connected

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        ServiceStepHeader(
            title = stringResource(R.string.onboarding_mensa_title),
            body = stringResource(R.string.onboarding_mensa_body),
            showRequiredBadge = false,
            showConnectedBadge = connected,
        )

        FeatureHighlightRow(
            items = listOf(
                Icons.Outlined.RestaurantMenu to stringResource(R.string.onboarding_mensa_pill_menu),
                Icons.Outlined.NoMeals to stringResource(R.string.onboarding_mensa_pill_allergens),
                Icons.Outlined.TakeoutDining to stringResource(R.string.onboarding_mensa_pill_takeaway),
            ),
        )

        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.surfaceContainerLow,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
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
            }
        }
    }
}

@Composable
internal fun OptionalServicesStepBody(
    state: OnboardingUiState,
    onSendAffluences: () -> Unit,
    onVerifyAffluences: () -> Unit,
    onMensaEmailChange: (String) -> Unit,
    onMensaPasswordChange: (String) -> Unit,
    onConnectMensa: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    var expandAffluences by rememberSaveable { mutableStateOf(false) }
    var expandMensa by rememberSaveable { mutableStateOf(false) }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        ServiceStepHeader(
            title = stringResource(R.string.onboarding_optional_title),
            body = stringResource(R.string.onboarding_optional_body),
            showRequiredBadge = false,
            showConnectedBadge = false,
        )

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
                    ConnectedPill()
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
internal fun CompleteStepBody(
    state: OnboardingUiState,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme

    Column(
        modifier = modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        CelebratoryReviewHero()

        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(
                text = stringResource(R.string.onboarding_complete_title),
                style = MaterialTheme.typography.headlineMediumEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
            )
            Text(
                text = stringResource(R.string.onboarding_complete_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
        }

        // Profile pass card
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(26.dp))
                .background(
                    Brush.linearGradient(
                        colors = listOf(
                            scheme.primaryContainer,
                            scheme.surfaceContainerHigh,
                        ),
                    ),
                )
                .padding(20.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = stringResource(R.string.onboarding_complete_profile_label),
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.sp,
                        color = scheme.onPrimaryContainer.copy(alpha = 0.75f),
                    )
                    MyBicoccaWordmark(fontSize = 15.sp, fontWeight = FontWeight.Bold)
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(MaterialShapes.Cookie9Sided.toShape())
                            .background(scheme.primary),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = state.normalizedEmail.firstOrNull { it.isLetter() }
                                ?.uppercaseChar()?.toString() ?: "M",
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = scheme.onPrimary,
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = state.normalizedEmail,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }

                if (state.protection.lockEnabled) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        ReviewPassChip(
                            icon = Icons.Outlined.Fingerprint,
                            text = stringResource(
                                R.string.onboarding_complete_protected_summary,
                                timeoutTitle(state.protection.timeoutMinutes),
                            ),
                        )
                        if (state.protection.secureScreen) {
                            ReviewPassChip(
                                icon = Icons.Outlined.VisibilityOff,
                                text = stringResource(R.string.onboarding_complete_private_tag),
                            )
                        }
                    }
                }
            }
        }

        // 2x2 service bento grid
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                text = stringResource(R.string.onboarding_complete_services_label),
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.SemiBold,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 4.dp),
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                ReviewServiceTile(
                    icon = Icons.Outlined.School,
                    name = stringResource(R.string.onboarding_service_esse3),
                    connected = state.esse3State == ServiceConnectionState.Connected,
                    iconShape = MaterialShapes.Cookie9Sided.toShape(),
                    accentContainer = scheme.primaryContainer,
                    accentContent = scheme.onPrimaryContainer,
                    modifier = Modifier.weight(1f),
                )
                ReviewServiceTile(
                    icon = Icons.Outlined.PlayCircle,
                    name = stringResource(R.string.onboarding_service_elearning),
                    connected = state.elearningState == ServiceConnectionState.Connected,
                    iconShape = MaterialShapes.Clover4Leaf.toShape(),
                    accentContainer = scheme.secondaryContainer,
                    accentContent = scheme.onSecondaryContainer,
                    modifier = Modifier.weight(1f),
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                ReviewServiceTile(
                    icon = Icons.Outlined.LocalLibrary,
                    name = stringResource(R.string.onboarding_service_affluences),
                    connected = state.affluencesState == ServiceConnectionState.Connected,
                    iconShape = MaterialShapes.SoftBurst.toShape(),
                    accentContainer = scheme.tertiaryContainer,
                    accentContent = scheme.onTertiaryContainer,
                    modifier = Modifier.weight(1f),
                )
                ReviewServiceTile(
                    icon = Icons.Outlined.Restaurant,
                    name = stringResource(R.string.onboarding_service_mensa),
                    connected = state.mensaState == ServiceConnectionState.Connected,
                    iconShape = MaterialShapes.Sunny.toShape(),
                    accentContainer = scheme.primaryContainer,
                    accentContent = scheme.onPrimaryContainer,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@Composable
private fun ReviewPassChip(
    icon: ImageVector,
    text: String,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = CircleShape,
        color = scheme.surface.copy(alpha = 0.85f),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = scheme.primary,
                modifier = Modifier.size(14.dp),
            )
            Text(
                text = text,
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.SemiBold,
                color = scheme.onSurface,
            )
        }
    }
}

@Composable
private fun ReviewServiceTile(
    icon: ImageVector,
    name: String,
    connected: Boolean,
    iconShape: Shape,
    accentContainer: Color,
    accentContent: Color,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(22.dp),
        color = if (connected) scheme.surfaceContainerLow else scheme.surfaceContainerLowest,
        tonalElevation = if (connected) 1.dp else 0.dp,
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(iconShape)
                        .background(if (connected) accentContainer else scheme.surfaceContainerHigh),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = icon,
                        contentDescription = null,
                        tint = if (connected) accentContent else scheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp),
                    )
                }
                if (connected) {
                    Box(
                        modifier = Modifier
                            .size(22.dp)
                            .clip(CircleShape)
                            .background(scheme.primary),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Check,
                            contentDescription = null,
                            tint = scheme.onPrimary,
                            modifier = Modifier.size(14.dp),
                        )
                    }
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = name,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = if (connected) scheme.onSurface else scheme.onSurfaceVariant,
                )
                Text(
                    text = if (connected) {
                        stringResource(R.string.onboarding_badge_connected)
                    } else {
                        stringResource(R.string.onboarding_badge_later)
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = if (connected) scheme.primary else scheme.onSurfaceVariant.copy(alpha = 0.75f),
                )
            }
        }
    }
}

@Composable
internal fun StepBottomActions(
    step: OnboardingStep,
    state: OnboardingUiState,
    onStart: () -> Unit,
    onNext: () -> Unit,
    onConnectEsse3: () -> Unit,
    onLaunchElearning: () -> Unit,
    onSendAffluences: () -> Unit,
    onVerifyAffluences: () -> Unit,
    onSkipAffluences: () -> Unit,
    onConnectMensa: () -> Unit,
    onSkipMensa: () -> Unit,
    onFinish: () -> Unit,
) {
    val keyboard = LocalSoftwareKeyboardController.current
    val haptic = rememberHapticManager()

    when (step) {
        OnboardingStep.Welcome -> {
            OnboardingPrimaryButton(
                text = stringResource(R.string.onboarding_welcome_cta),
                leadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                onClick = onStart,
                modifier = Modifier.testTag(OnboardingTestTags.WELCOME_START),
            )
        }

        OnboardingStep.AccountSetup -> {
            OnboardingPrimaryButton(
                text = stringResource(R.string.onboarding_account_cta),
                enabled = state.emailInput.isNotBlank(),
                onClick = {
                    keyboard?.hide()
                    onNext()
                },
                modifier = Modifier.testTag(OnboardingTestTags.ACCOUNT_CONTINUE),
            )
        }

        OnboardingStep.AccountProtection -> Unit

        OnboardingStep.Esse3 -> {
            OnboardingPrimaryButton(
                text = stringResource(R.string.onboarding_esse3_cta),
                enabled = state.esse3Password.isNotBlank(),
                loading = state.esse3State == ServiceConnectionState.Loading,
                onClick = {
                    keyboard?.hide()
                    onConnectEsse3()
                },
                modifier = Modifier.testTag(OnboardingTestTags.ESSE3_CONNECT),
            )
        }

        OnboardingStep.Elearning -> {
            val awaiting = state.elearningState == ServiceConnectionState.AwaitingAction
            OnboardingPrimaryButton(
                text = if (awaiting) {
                    stringResource(R.string.onboarding_elearning_reopen)
                } else {
                    stringResource(R.string.onboarding_elearning_cta)
                },
                leadingIcon = Icons.AutoMirrored.Rounded.OpenInNew,
                onClick = onLaunchElearning,
                modifier = Modifier.testTag(OnboardingTestTags.ELEARNING_LOGIN),
            )
        }

        OnboardingStep.Affluences -> {
            val awaiting = state.affluencesState == ServiceConnectionState.AwaitingAction
            val loading = state.affluencesState == ServiceConnectionState.Loading

            OnboardingPrimaryButton(
                text = if (awaiting) {
                    stringResource(R.string.onboarding_affluences_verify_cta)
                } else {
                    stringResource(R.string.onboarding_affluences_send_cta)
                },
                leadingIcon = if (awaiting) Icons.Outlined.TaskAlt else Icons.Outlined.MarkEmailRead,
                loading = loading,
                onClick = if (awaiting) onVerifyAffluences else onSendAffluences,
                modifier = Modifier.testTag(OnboardingTestTags.AFFLUENCES_SEND),
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.Center,
            ) {
                if (awaiting) {
                    TextButton(
                        onClick = {
                            haptic.tap()
                            onSendAffluences()
                        },
                        enabled = !loading,
                        modifier = Modifier.heightIn(min = 44.dp),
                    ) {
                        Text(stringResource(R.string.onboarding_affluences_resend))
                    }
                }
                TextButton(
                    onClick = {
                        haptic.tap()
                        onSkipAffluences()
                    },
                    enabled = !loading,
                    modifier = Modifier
                        .heightIn(min = 44.dp)
                        .testTag(OnboardingTestTags.AFFLUENCES_SKIP),
                ) {
                    Text(
                        text = stringResource(R.string.onboarding_skip_for_now),
                        fontWeight = FontWeight.Medium,
                    )
                }
            }
        }

        OnboardingStep.Mensa -> {
            val loading = state.mensaState == ServiceConnectionState.Loading

            OnboardingPrimaryButton(
                text = stringResource(R.string.onboarding_mensa_cta),
                enabled = state.effectiveMensaEmail.isNotBlank() && state.mensaPassword.isNotBlank(),
                loading = loading,
                onClick = {
                    keyboard?.hide()
                    onConnectMensa()
                },
                modifier = Modifier.testTag(OnboardingTestTags.MENSA_CONNECT),
            )
            TextButton(
                onClick = {
                    haptic.tap()
                    onSkipMensa()
                },
                enabled = !loading,
                modifier = Modifier
                    .heightIn(min = 44.dp)
                    .testTag(OnboardingTestTags.MENSA_SKIP),
            ) {
                Text(
                    text = stringResource(R.string.onboarding_skip_for_now),
                    fontWeight = FontWeight.Medium,
                )
            }
        }

        OnboardingStep.OptionalServices -> {
            OnboardingPrimaryButton(
                text = stringResource(R.string.onboarding_optional_finish_cta),
                leadingIcon = Icons.Rounded.Check,
                onClick = onFinish,
                modifier = Modifier.testTag(OnboardingTestTags.OPTIONAL_FINISH),
            )
        }

        OnboardingStep.Complete -> {
            OnboardingPrimaryButton(
                text = stringResource(R.string.onboarding_complete_cta),
                leadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                onClick = onFinish,
                modifier = Modifier.testTag(OnboardingTestTags.COMPLETE_ENTER),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ServiceStepHeader(
    title: String,
    body: String,
    showRequiredBadge: Boolean,
    showConnectedBadge: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.headlineSmallEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
                modifier = Modifier.weight(1f),
            )
            if (showConnectedBadge) {
                ConnectedPill()
            } else if (showRequiredBadge) {
                RequiredBadge()
            }
        }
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
        shape = RoundedCornerShape(16.dp),
        color = scheme.surfaceContainerLow,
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
