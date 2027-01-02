package it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.security.UnlockResult
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.code.ReadOnlyCodeBoxes
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.search.LocalSearchSquiggleState
import it.attendance100.mybicocca.ui.component.search.SearchScrollFocusBox
import it.attendance100.mybicocca.ui.component.setting.SettingSwitchTile
import it.attendance100.mybicocca.ui.component.search.drawTitleSearchSquiggle
import it.attendance100.mybicocca.ui.navigation.LocalSearchFocusCoordinator
import it.attendance100.mybicocca.ui.navigation.SearchDelayedAction
import it.attendance100.mybicocca.ui.navigation.SearchFocusTargets
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.screen.lock.BiometricCapability
import it.attendance100.mybicocca.ui.screen.lock.errorMessageRes
import it.attendance100.mybicocca.ui.screen.lock.findFragmentActivity
import it.attendance100.mybicocca.ui.screen.lock.promptBiometric
import it.attendance100.mybicocca.ui.screen.lock.rememberBiometricCapability
import it.attendance100.mybicocca.ui.screen.settings.SettingsTestTags
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.component.UnlockPreview
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

private val TIMEOUT_STEPS = listOf(0, 1, 5, 10, 15, 30, 60, 240)

/**
 * The "Sicurezza" settings page ([SheetRoute.SettingsSecurity]). The app-lock master toggle is a
 * pair of side-by-side radio cells, each playing a looping [UnlockPreview] of what that state
 * looks like (a mock phone launching the app into the lock gate vs straight into the calendar).
 * Flipping the toggle requires proving identity first: a biometric prompt where available, with
 * a password [AlertDialog] as fallback (and as the prompt's "Usa password" escape); only a
 * successful authorization commits the change. While the lock is on, an inactivity-timeout
 * slider and the "Schermo privato" switch (hide previews / block screenshots) reveal themselves
 * beneath the cells. The privacy block sits below regardless of the lock state: the
 * crash-reporting toggle (Crashlytics opt-out), the usage-data toggle (opt-out of the journeys and
 * events sent to MyBicocca's relay) and the support code, which the user can copy into a bug report. A caption explains
 * when biometrics are unenrolled or unavailable and the password will be used.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun SettingsSecurityPage(
    viewModel: SettingsSecurityViewModel = hiltViewModel(),
) {
    val context = LocalContext.current
    val activity = remember(context) { context.findFragmentActivity() }
    val capability = rememberBiometricCapability()

    val enabledState by viewModel.enabledState.collectAsStateWithLifecycle()
    val enabled = enabledState == true
    val enabledKnown = enabledState != null
    val timeoutMinutes by viewModel.timeoutMinutes.collectAsStateWithLifecycle()
    val secureScreen by viewModel.secureScreen.collectAsStateWithLifecycle()
    val crashReporting by viewModel.crashReporting.collectAsStateWithLifecycle()
    val usageData by viewModel.usageData.collectAsStateWithLifecycle()
    val supportCode by viewModel.supportCode.collectAsStateWithLifecycle()

    var showPasswordDialog by remember { mutableStateOf(false) }
    var pendingTarget by remember { mutableStateOf(false) }
    var password by remember { mutableStateOf("") }
    var passwordError by remember { mutableStateOf<String?>(null) }
    var authorizing by remember { mutableStateOf(false) }

    val confirmIdentityStr = stringResource(R.string.settings_security_confirm_identity)
    val enableLockStr = stringResource(R.string.settings_security_enable_lock)
    val disableLockStr = stringResource(R.string.settings_security_disable_lock)
    val usePasswordStr = stringResource(R.string.settings_security_use_password)
    val enableLockForTimeoutStr = stringResource(R.string.settings_security_enable_lock_for_timeout)

    val scrollState = rememberScrollState()
    val snackbar = LocalAppSnackbarController.current
    val scope = rememberCoroutineScope()
    val coordinator = LocalSearchFocusCoordinator.current
    val focusRequest = coordinator?.current?.collectAsStateWithLifecycle()?.value
    var supportCodeCopyTrigger by remember { mutableIntStateOf(0) }

    val startToggle: () -> Unit = {
        val target = !enabled
        if (capability == BiometricCapability.Available && activity != null) {
            promptBiometric(
                activity = activity,
                title = confirmIdentityStr,
                subtitle = if (target) enableLockStr else disableLockStr,
                negativeButton = usePasswordStr,
                onSuccess = { viewModel.setEnabled(target) },
                onError = { _, _ ->
                    pendingTarget = target
                    password = ""
                    passwordError = null
                    showPasswordDialog = true
                },
            )
        } else {
            pendingTarget = target
            password = ""
            passwordError = null
            showPasswordDialog = true
        }
    }

    LaunchedEffect(focusRequest?.id, focusRequest?.targetKey, enabled, enabledKnown) {
        val active = focusRequest ?: return@LaunchedEffect
        // The lock state loads asynchronously; redirecting before it is known would send every
        // timeout or private-screen hit to the lock picker.
        if (!enabledKnown) return@LaunchedEffect
        if (!enabled && (
                active.targetKey == SearchFocusTargets.SECURITY_TIMEOUT ||
                    active.targetKey == SearchFocusTargets.SECURITY_PRIVATE_SCREEN
                )
        ) {
            coordinator.consume(active.id)
            coordinator.requestFocus(SearchFocusTargets.SECURITY_APP_LOCK, underline = false)
            scope.launch { snackbar.showInfo(enableLockForTimeoutStr) }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(scrollState)
            .padding(bottom = 24.dp),
    ) {
        SearchScrollFocusBox(
            targetKey = SearchFocusTargets.SECURITY_APP_LOCK,
            scrollState = scrollState,
            modifier = Modifier.padding(horizontal = 16.dp),
            onDelayedAction = {
                if (it == SearchDelayedAction.PromptAppLockToggle) startToggle()
            },
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                val device = LocalDeviceType.current

                FingerprintModeCell(
                    targetEnabled = false,
                    selected = !enabled,
                    deviceType = device,
                    onClick = { if (enabled) startToggle() },
                    modifier = Modifier.weight(1f),
                )
                FingerprintModeCell(
                    targetEnabled = true,
                    selected = enabled,
                    deviceType = device,
                    onClick = { if (!enabled) startToggle() },
                    modifier = Modifier.weight(1f),
                )
            }
        }

        AnimatedVisibility(visible = enabled) {
            Column {
                Spacer(Modifier.height(20.dp))
                SearchScrollFocusBox(
                    targetKey = SearchFocusTargets.SECURITY_TIMEOUT,
                    scrollState = scrollState,
                    shape = RectangleShape,
                ) {
                    Box(Modifier.padding(horizontal = 20.dp, vertical = 4.dp)) {
                        TimeoutSlider(
                            timeoutMinutes = timeoutMinutes,
                            onTimeoutChange = { viewModel.setTimeout(it) },
                        )
                    }
                }
                Spacer(Modifier.height(8.dp))
                SearchScrollFocusBox(
                    targetKey = SearchFocusTargets.SECURITY_PRIVATE_SCREEN,
                    scrollState = scrollState,
                    shape = RectangleShape,
                ) {
                    SettingSwitchTile(
                        title = stringResource(R.string.settings_security_private_screen_title),
                        subtitle = stringResource(R.string.settings_security_private_screen_subtitle),
                        checked = secureScreen,
                        onCheckedChange = { viewModel.setSecureScreen(it) },
                    )
                }
                Spacer(Modifier.height(8.dp))
                HorizontalDivider(Modifier.padding(horizontal = 20.dp))
            }
        }

        Column {
            Spacer(Modifier.height(8.dp))
            SearchScrollFocusBox(
                targetKey = SearchFocusTargets.SECURITY_CRASH_REPORTING,
                scrollState = scrollState,
                shape = RectangleShape,
            ) {
                SettingSwitchTile(
                    title = stringResource(R.string.settings_security_crash_reporting_title),
                    subtitle = stringResource(R.string.settings_security_crash_reporting_subtitle),
                    checked = crashReporting,
                    onCheckedChange = { viewModel.setCrashReporting(it) },
                )
            }
            SearchScrollFocusBox(
                targetKey = SearchFocusTargets.SECURITY_USAGE_DATA,
                scrollState = scrollState,
                shape = RectangleShape,
            ) {
                SettingSwitchTile(
                    title = stringResource(R.string.settings_security_usage_data_title),
                    subtitle = stringResource(R.string.settings_security_usage_data_subtitle),
                    checked = usageData,
                    onCheckedChange = { viewModel.setUsageData(it) },
                    modifier = Modifier.testTag(SettingsTestTags.SECURITY_USAGE_DATA),
                )
            }
            supportCode?.let { code ->
                Spacer(Modifier.height(12.dp))
                SearchScrollFocusBox(
                    targetKey = SearchFocusTargets.SECURITY_SUPPORT_CODE,
                    scrollState = scrollState,
                    modifier = Modifier.padding(horizontal = 20.dp),
                    shape = RoundedCornerShape(24.dp),
                    onDelayedAction = {
                        if (it == SearchDelayedAction.CopySupportCode) supportCodeCopyTrigger++
                    },
                ) {
                    SupportCodeRow(
                        code = code,
                        supportCodeCopyTrigger = supportCodeCopyTrigger,
                        modifier = Modifier.testTag(SettingsTestTags.SECURITY_SUPPORT_CODE),
                    )
                }
            }
            Spacer(Modifier.height(4.dp))
        }

        if (capability == BiometricCapability.NoneEnrolled) {
            Text(
                text = stringResource(R.string.settings_security_biometric_unavailable),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
            )
        } else if (capability == BiometricCapability.Unavailable) {
            Text(
                text = stringResource(R.string.settings_security_biometric_not_available),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
            )
        }
    }

    if (showPasswordDialog) {
        val authorize: () -> Unit = {
            if (!authorizing && password.isNotEmpty()) {
                authorizing = true
                passwordError = null
                viewModel.verifyPassword(password) { result ->
                    authorizing = false
                    if (result == UnlockResult.Success) {
                        viewModel.setEnabled(pendingTarget)
                        showPasswordDialog = false
                        password = ""
                    } else {
                        passwordError = result.errorMessageRes()?.let(context::getString)
                    }
                }
            }
        }
        AlertDialog(
            onDismissRequest = { if (!authorizing) showPasswordDialog = false },
            title = {
                Text(
                    if (pendingTarget) stringResource(R.string.settings_security_enable_lock_dialog) else stringResource(
                        R.string.settings_security_disable_lock_dialog
                    )
                )
            },
            text = {
                Column {
                    Text(stringResource(R.string.settings_security_password_confirm_prompt))
                    Spacer(Modifier.height(12.dp))
                    PasswordTextField(
                        value = password,
                        onValueChange = { password = it; passwordError = null },
                        enabled = !authorizing,
                        errorText = passwordError,
                        onImeAction = authorize,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = authorize,
                    enabled = !authorizing && password.isNotEmpty(),
                ) { Text(stringResource(R.string.common_confirm)) }
            },
            dismissButton = {
                TextButton(
                    onClick = { showPasswordDialog = false },
                    enabled = !authorizing,
                ) { Text(stringResource(R.string.common_cancel)) }
            },
        )
    }
}

/**
 * The "Blocca quando inattivo" control: a discrete slider over [TIMEOUT_STEPS] with the active
 * step's label trailing the title. Haptics tick once per discrete step crossing, not on every
 * drag frame — [Slider] emits onValueChange continuously while dragging, which would be a
 * haptic storm. The persisted value commits when the drag settles.
 */
@Composable
private fun TimeoutSlider(
    timeoutMinutes: Int,
    onTimeoutChange: (Int) -> Unit,
) {
    val haptic = rememberHapticManager()

    var sliderPos by remember(timeoutMinutes) {
        mutableFloatStateOf(TIMEOUT_STEPS.indexOf(timeoutMinutes).coerceAtLeast(0).toFloat())
    }
    val index = sliderPos.roundToInt().coerceIn(0, TIMEOUT_STEPS.lastIndex)
    val colors = SliderDefaults.colors(
        activeTickColor = MaterialTheme.colorScheme.onSurface,
        inactiveTrackColor = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.6f),
        inactiveTickColor = MaterialTheme.colorScheme.onPrimaryContainer.copy(alpha = 0.4f),
    )

    val locale = currentLocale()
    val timeoutImmediately = stringResource(R.string.settings_security_timeout_immediately)
    val timeout1Hour = stringResource(R.string.settings_security_timeout_1hour)
    val timeout4Hours = stringResource(R.string.settings_security_timeout_4hours)
    val minutesFormat = stringResource(R.string.settings_security_minutes_format)
    val timeoutLabelFunc: (Int) -> String = { minutes ->
        when (minutes) {
            0 -> timeoutImmediately
            60 -> timeout1Hour
            240 -> timeout4Hours
            else -> String.format(locale, minutesFormat, minutes)
        }
    }

    Column(modifier = Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
            Text(
                text = stringResource(R.string.settings_security_lock_inactive_title),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                onTextLayout = { titleLayout = it },
                modifier = Modifier
                    .weight(1f)
                    .drawTitleSearchSquiggle(titleLayout),
            )
            Text(
                text = timeoutLabelFunc(TIMEOUT_STEPS[index]),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Slider(
            value = sliderPos,
            onValueChange = { newPos ->
                if (newPos.roundToInt()
                        .coerceIn(0, TIMEOUT_STEPS.lastIndex) != index
                ) haptic.feather()
                sliderPos = newPos
            },
            onValueChangeFinished = { onTimeoutChange(TIMEOUT_STEPS[index]) },
            valueRange = 0f..TIMEOUT_STEPS.lastIndex.toFloat(),
            steps = TIMEOUT_STEPS.size - 2,
            colors = colors,
            track = { state ->
                SliderDefaults.Track(
                    sliderState = state,
                    colors = colors,
                    drawStopIndicator = null,
                )
            }
        )
    }
}

/**
 * The support code, rendered as an expressive Material 3 card with 2×5 readonly OTP boxes that
 * copy to the clipboard on tap with domino feedback and a confirmation snackbar.
 */
@Composable
private fun SupportCodeRow(
    code: String,
    modifier: Modifier = Modifier,
    supportCodeCopyTrigger: Int = 0,
) {
    val snackbar = LocalAppSnackbarController.current
    val scope = rememberCoroutineScope()
    val title = stringResource(R.string.settings_security_support_code_title)
    val copiedMessage = stringResource(R.string.settings_security_support_code_copied)

    Surface(
        shape = RoundedCornerShape(24.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    onTextLayout = { titleLayout = it },
                    modifier = Modifier.drawTitleSearchSquiggle(titleLayout),
                )
                Text(
                    text = stringResource(R.string.settings_security_support_code_subtitle),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            ReadOnlyCodeBoxes(
                code = code,
                clipboardLabel = title,
                externalCopyTrigger = supportCodeCopyTrigger,
                onCopied = { scope.launch { snackbar.showInfo(copiedMessage) } },
            )
        }
    }
}

/**
 * One of the two lock-state picks: the looping [UnlockPreview] for [targetEnabled] above a
 * radio button and its label. Tapping the cell only acts when it is not already the active
 * state, kicking off the authorization flow.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FingerprintModeCell(
    targetEnabled: Boolean,
    selected: Boolean,
    deviceType: DeviceType,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()

    Surface(
        selected = selected,
        onClick = {
            haptic.tap()
            onClick()
        },
        modifier = modifier,
        shape = RoundedCornerShape(17.dp),
        color = Color.Transparent,
    ) {
        Column(
            modifier = Modifier.padding(vertical = 4.dp, horizontal = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            UnlockPreview(
                enabled = targetEnabled,
                deviceType = deviceType,
            )
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected = selected, onClick = null)
                Text(
                    text = if (targetEnabled) stringResource(R.string.settings_security_lock_active) else stringResource(
                        R.string.settings_security_lock_inactive
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(start = 4.dp),
                )
            }
        }
    }
}
