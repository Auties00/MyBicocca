package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Calculate
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Lock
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalAutofillManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.ui.component.credentials.offerToSavePassword
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingError
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingUiState
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState
import it.attendance100.mybicocca.ui.screen.profile.component.GradeTrendChart
import it.attendance100.mybicocca.ui.screen.profile.component.ProgressStatCard
import it.attendance100.mybicocca.ui.screen.profile.component.StatCard
import it.attendance100.mybicocca.ui.screen.profile.component.StudentCard
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import kotlinx.coroutines.delay

/**
 * Connects the student's Esse3 account; the sign-in itself happens in [Esse3LoginModalSheet]. The first launch shows the tour mockup; adding an account shows just the service icon.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun Esse3StepPage(
    applySystemBarPadding: Boolean,
    showTourMedia: Boolean,
    onSignIn: () -> Unit,
    modifier: Modifier = Modifier,
) {
    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        modifier = modifier,
        hero = {
            if (showTourMedia) {
                Esse3PreviewScene(deviceType = LocalDeviceType.current)
            } else {
                ServiceIconHero(icon = Icons.Outlined.School, shape = MaterialShapes.Cookie9Sided.toShape())
            }
        },
        copy = { Esse3StepCopy() },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_esse3_open_cta),
                primaryLeadingIcon = Icons.Outlined.School,
                primaryTestTag = OnboardingTestTags.ESSE3_OPEN_MODAL,
                onPrimaryClick = onSignIn,
            )
        },
    )
}

@Composable
internal fun Esse3StepCopy(
    modifier: Modifier = Modifier,
) {
    CenteredServiceStepCopy(
        title = stringResource(R.string.onboarding_esse3_title),
        body = stringResource(R.string.onboarding_esse3_body),
        modifier = modifier,
    )
}

@Composable
internal fun Esse3PreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scheme = MaterialTheme.colorScheme
    val wide = deviceType != DeviceType.Phone
    val scrollState = rememberScrollState()

    LaunchedEffect(wide) {
        if (wide) return@LaunchedEffect
        while (true) {
            delay(1600L)
            if (scrollState.maxValue > 0) {
                scrollState.animateScrollTo(
                    value = scrollState.maxValue,
                    animationSpec = tween(durationMillis = 1500, easing = FastOutSlowInEasing),
                )
            }
            delay(1800L)
            scrollState.animateScrollTo(
                value = 0,
                animationSpec = tween(durationMillis = 1400, easing = FastOutSlowInEasing),
            )
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewSubPageShell(title = stringResource(R.string.screen_title_profile)) {
                if (wide) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 24.dp, vertical = 18.dp),
                        verticalArrangement = Arrangement.spacedBy(18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        StudentCard(
                            account = OnboardingDemoFixtures.demoAccount,
                            career = OnboardingDemoFixtures.demoCareer,
                            photoFile = null,
                            enabled = false,
                            theme = BadgeCardTheme.Default,
                            modifier = Modifier.fillMaxWidth(0.68f),
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f),
                            horizontalArrangement = Arrangement.spacedBy(20.dp),
                        ) {
                            Box(modifier = Modifier.weight(1f)) {
                                RealProfileStatsSection()
                            }
                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight(),
                                verticalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                Text(
                                    text = stringResource(R.string.profile_trend),
                                    color = scheme.onSurface,
                                    fontSize = 22.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                                GradeTrendChart(rows = OnboardingDemoFixtures.transcriptRows)
                            }
                        }
                    }
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .verticalScroll(scrollState)
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(18.dp),
                    ) {
                        StudentCard(
                            account = OnboardingDemoFixtures.demoAccount,
                            career = OnboardingDemoFixtures.demoCareer,
                            photoFile = null,
                            enabled = false,
                            theme = BadgeCardTheme.Default,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        RealProfileStatsSection()
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(
                                text = stringResource(R.string.profile_trend),
                                color = scheme.onSurface,
                                fontSize = 22.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            GradeTrendChart(rows = OnboardingDemoFixtures.transcriptRows)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RealProfileStatsSection() {
    val scheme = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            text = stringResource(R.string.profile_statistics),
            color = scheme.onSurface,
            fontSize = 22.sp,
            fontWeight = FontWeight.Bold,
        )
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.height(110.dp),
        ) {
            StatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
                title = stringResource(R.string.profile_arithmetic_average),
                value = "27,13",
                textColor = scheme.onSurface,
                icon = { m ->
                    Icon(
                        imageVector = Icons.Filled.Calculate,
                        contentDescription = null,
                        tint = scheme.primary,
                        modifier = m,
                    )
                },
            )
            StatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
                title = stringResource(R.string.profile_weighted_average),
                value = "27,13",
                textColor = scheme.onSurface,
                icon = { m ->
                    Icon(
                        imageVector = Icons.Filled.Calculate,
                        contentDescription = null,
                        tint = scheme.primary,
                        modifier = m,
                    )
                },
            )
        }
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.height(110.dp),
        ) {
            ProgressStatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
                title = stringResource(R.string.profile_exams_taken),
                current = 9,
                total = 21,
                textColor = scheme.onSurface,
                progressbar = true,
            )
            ProgressStatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
                title = stringResource(R.string.profile_credits_earned),
                current = 67,
                total = 180,
                textColor = scheme.onSurface,
                progressbar = true,
            )
        }
    }
}

private val ModalFieldShape = RoundedCornerShape(16.dp)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun Esse3LoginModalSheet(
    emailInput: String,
    emailError: Boolean,
    esse3Error: SignInFailure?,
    credentialsRejected: Boolean,
    password: String,
    connectionState: ServiceConnectionState,
    awaitingSave: Boolean,
    error: OnboardingError?,
    controller: ModalSheetController,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onConnect: () -> Unit,
    onSaveHandled: () -> Unit,
    onDismissError: () -> Unit,
    onRetry: () -> Unit,
    onDismiss: () -> Unit,
) {
    val loading = connectionState == ServiceConnectionState.Loading || awaitingSave

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !loading,
        confirmDismiss = { !loading },
    ) {
        SavePasswordPromptEffect(
            awaitingSave = awaitingSave,
            id = OnboardingUiState.normalizeEmail(emailInput),
            password = password,
            onHandled = onSaveHandled,
        )

        FormOrError(
            error = error,
            onDismissError = onDismissError,
            onRetry = onRetry,
        ) {
            Esse3LoginForm(
                emailInput = emailInput,
                emailError = emailError,
                esse3Error = esse3Error,
                credentialsRejected = credentialsRejected,
                password = password,
                loading = loading,
                onEmailChange = onEmailChange,
                onPasswordChange = onPasswordChange,
                onConnect = onConnect,
            )
        }
    }
}

/** The Esse3 sheet's form: header, email and password fields, inline credential error, connect. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun Esse3LoginForm(
    emailInput: String,
    emailError: Boolean,
    esse3Error: SignInFailure?,
    credentialsRejected: Boolean,
    password: String,
    loading: Boolean,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onConnect: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val keyboard = LocalSoftwareKeyboardController.current
    val isOnline = LocalIsOnline.current
    val showDefaultSuffix = '@' !in emailInput
    val canSubmit = isOnline && emailInput.isNotBlank() && password.isNotBlank()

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
            isError = emailError || credentialsRejected,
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
                .semantics { contentType = ContentType.Username + ContentType.EmailAddress },
        )

        PasswordTextField(
            value = password,
            onValueChange = onPasswordChange,
            enabled = !loading,
            isError = credentialsRejected,
            shape = ModalFieldShape,
            labelRes = R.string.onboarding_esse3_password_label,
            leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
            imeAction = ImeAction.Done,
            onImeAction = {
                if (canSubmit) {
                    keyboard?.hide()
                    onConnect()
                }
            },
            modifier = Modifier
                .fillMaxWidth()
                .testTag(OnboardingTestTags.ESSE3_PASSWORD),
        )

        AnimatedVisibility(
            visible = esse3Error != null,
            enter = expandVertically() + fadeIn(),
            exit = shrinkVertically() + fadeOut(),
        ) {
            val messageRes = esse3Error?.toEsse3StringRes() ?: R.string.auth_error_unknown
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = scheme.errorContainer,
                contentColor = scheme.onErrorContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Icon(
                        imageVector = Icons.Outlined.ErrorOutline,
                        contentDescription = null,
                        tint = scheme.error,
                        modifier = Modifier.size(20.dp),
                    )
                    Text(
                        text = stringResource(messageRes),
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.Medium,
                        color = scheme.onErrorContainer,
                    )
                }
            }
        }

        Spacer(Modifier.height(4.dp))

        OnboardingPrimaryButton(
            text = stringResource(R.string.onboarding_esse3_cta),
            enabled = canSubmit,
            loading = loading,
            onClick = {
                keyboard?.hide()
                onConnect()
            },
            modifier = Modifier.testTag(OnboardingTestTags.ESSE3_CONNECT),
        )
    }
}

/**
 * Offers to save the verified credentials and holds the sheet until the password manager's
 * prompt closes. Saving goes through Credential Manager because Google's autofill service doesn't
 * recognise the sheet as a login form, so committing the autofill session never offered a save;
 * that session is cancelled instead, so no second prompt can follow.
 */
@Composable
private fun SavePasswordPromptEffect(
    awaitingSave: Boolean,
    id: String,
    password: String,
    onHandled: () -> Unit,
) {
    val context = LocalContext.current
    val autofillManager = LocalAutofillManager.current
    val latestOnHandled by rememberUpdatedState(onHandled)
    LaunchedEffect(awaitingSave) {
        if (!awaitingSave) return@LaunchedEffect
        autofillManager?.cancel()
        offerToSavePassword(context, id = id, password = password)
        latestOnHandled()
    }
}

internal fun SignInFailure.toEsse3StringRes(): Int = when (this) {
    SignInFailure.BadCredentials -> R.string.auth_error_bad_credentials
    SignInFailure.NoConnection -> R.string.auth_error_no_connection
    SignInFailure.AlreadySignedIn -> R.string.auth_error_already_signed_in
    SignInFailure.Unknown -> R.string.auth_error_unknown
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

// The sheets' contents on the sheet surface; the bottom-sheet window itself doesn't render in previews.

@OnboardingPartPreviews
@Composable
private fun Esse3FormEmptyPreview() = OnboardingSheetPreview {
    Esse3LoginForm(
        emailInput = "",
        emailError = false,
        esse3Error = null,
        credentialsRejected = false,
        password = "",
        loading = false,
        onEmailChange = {},
        onPasswordChange = {},
        onConnect = {},
    )
}

@OnboardingPartPreviews
@Composable
private fun Esse3FormFilledPreview() = OnboardingSheetPreview {
    Esse3LoginForm(
        emailInput = "m.rossi",
        emailError = false,
        esse3Error = null,
        credentialsRejected = false,
        password = "password",
        loading = false,
        onEmailChange = {},
        onPasswordChange = {},
        onConnect = {},
    )
}

@OnboardingPartPreviews
@Composable
private fun Esse3FormRejectedPreview() = OnboardingSheetPreview {
    Esse3LoginForm(
        emailInput = "m.rossi",
        emailError = false,
        esse3Error = SignInFailure.BadCredentials,
        credentialsRejected = true,
        password = "wrong",
        loading = false,
        onEmailChange = {},
        onPasswordChange = {},
        onConnect = {},
    )
}

@OnboardingPartPreviews
@Composable
private fun Esse3FormLoadingPreview() = OnboardingSheetPreview {
    Esse3LoginForm(
        emailInput = "m.rossi",
        emailError = false,
        esse3Error = null,
        credentialsRejected = false,
        password = "password",
        loading = true,
        onEmailChange = {},
        onPasswordChange = {},
        onConnect = {},
    )
}

@OnboardingScreenPreviews
@Composable
private fun Esse3StepPagePreview() {
    OnboardingPreviewTheme {
        Esse3StepPage(applySystemBarPadding = false, showTourMedia = true, onSignIn = {})
    }
}

/** The add-account flow shows the service icon instead of the tour mockup. */
@OnboardingScreenPreviews
@Composable
private fun Esse3StepPageAddAccountPreview() {
    OnboardingPreviewTheme {
        Esse3StepPage(applySystemBarPadding = false, showTourMedia = false, onSignIn = {})
    }
}
