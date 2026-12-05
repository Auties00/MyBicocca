package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransactionStatus
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.navigation.DisposableEffectOnPop
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppAdbSetupSheet
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppDispenserPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppEmulatorPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppHomePage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppLinkTagPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppForgotPasswordHeaderAction
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppAccountAction
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppAccountPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.coffeecAppPrice

/**
 * The CoffeecApp sheet: account, linked NFC tag, tag emulation and vending machines, as a single
 * morphing [SheetPager]. The sheet owns the emulation lifetime: leaving it stops the emulated tag.
 */
@Composable
fun CoffeecAppPage(
    viewModel: CoffeecAppViewModel,
    modifier: Modifier = Modifier,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val page = state.page

    LaunchedEffect(viewModel) { viewModel.onSheetOpened() }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) viewModel.onResumed()
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    DisposableEffectOnPop {
        viewModel.resetNavigation()
        viewModel.onSheetClosed()
    }

    var showLogoutConfirm by remember { mutableStateOf(false) }
    var showAdbSetup by remember { mutableStateOf(false) }

    val busy = state.loginSubmitting ||
        state.tagLinking ||
        state.emulation.active ||
        state.emulation.starting ||
        state.dispenser is CoffeecAppDispenserState.Opening ||
        state.dispenser is CoffeecAppDispenserState.Online ||
        state.dispenser is CoffeecAppDispenserState.Offline
    val dismissControl = LocalSheetDismissControl.current
    SideEffect {
        // Tapping the phone on a dispenser must not accidentally drag the sheet away.
        dismissControl?.gesturesEnabled = !busy
    }

    val backTo = if (page == CoffeecAppPage.Login || page == CoffeecAppPage.Home) null else CoffeecAppPage.Home

    SheetPager(
        page = page,
        depth = { if (it == CoffeecAppPage.Login || it == CoffeecAppPage.Home) 0 else 1 },
        backTo = backTo,
        onBack = viewModel::back,
        modifier = modifier.testTag(CoffeecAppTestTags.ROOT),
        header = { current ->
            when (current) {
                CoffeecAppPage.Login -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_title),
                    subtitle = stringResource(R.string.coffeecapp_login_subtitle),
                    trailing = { CoffeecAppForgotPasswordHeaderAction(enabled = !state.loginSubmitting) },
                )

                // The balance is what people check most, so it sits under the title.
                CoffeecAppPage.Home -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_title),
                    subtitle = state.session?.wallet?.let {
                        stringResource(R.string.coffeecapp_home_balance, coffeecAppPrice(it.totalBalanceMilliEuros))
                    } ?: stringResource(R.string.coffeecapp_home_subtitle),
                    trailing = {
                        CoffeecAppAccountAction(
                            session = state.session,
                            onOpenAccount = { viewModel.navigate(CoffeecAppPage.Account) },
                        )
                    },
                )

                CoffeecAppPage.Account -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_account_title),
                    subtitle = state.session?.phone?.takeIf { it.isNotBlank() },
                    trailing = {
                        IconButton(
                            enabled = !state.refreshing,
                            onClick = viewModel::refresh,
                        ) {
                            Icon(Icons.Outlined.Refresh, contentDescription = stringResource(R.string.coffeecapp_refresh))
                        }
                    },
                )

                CoffeecAppPage.LinkTag -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_tag_link_title),
                    subtitle = state.session?.tag?.displayUid ?: stringResource(R.string.coffeecapp_tag_none),
                )

                CoffeecAppPage.Emulator -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_emulate_title),
                    subtitle = if (state.emulation.active) {
                        stringResource(R.string.coffeecapp_emulate_active)
                    } else {
                        stringResource(R.string.coffeecapp_emulate_inactive)
                    },
                )

                CoffeecAppPage.Dispenser -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_dispenser_title),
                    subtitle = when (val dispenser = state.dispenser) {
                        CoffeecAppDispenserState.Idle -> stringResource(R.string.coffeecapp_dispenser_body)
                        CoffeecAppDispenserState.Opening -> stringResource(R.string.coffeecapp_dispenser_initializing)
                        is CoffeecAppDispenserState.Online -> when (dispenser.status) {
                            CoffeecAppTransactionStatus.OPEN -> stringResource(R.string.coffeecapp_dispenser_connected)
                            else -> stringResource(R.string.coffeecapp_dispenser_status_closed)
                        }
                        is CoffeecAppDispenserState.Offline -> stringResource(R.string.coffeecapp_dispenser_offline)
                        is CoffeecAppDispenserState.Error -> stringResource(R.string.coffeecapp_dispenser_body)
                    },
                )
            }
        },
    ) { current ->
        when (current) {
            CoffeecAppPage.Login -> CoffeecAppLoginPage(
                phone = state.phone,
                region = state.phoneRegion,
                password = state.password,
                submitting = state.loginSubmitting,
                error = state.loginError,
                onPhoneChange = viewModel::setPhone,
                onRegionChange = viewModel::setPhoneRegion,
                onPasswordChange = viewModel::setPassword,
                onLogin = viewModel::login,
            )

            CoffeecAppPage.Home -> CoffeecAppHomePage(
                state = state,
                onLinkTag = { viewModel.navigate(CoffeecAppPage.LinkTag) },
                onEmulate = { viewModel.navigate(CoffeecAppPage.Emulator) },
                onDispenser = { viewModel.navigate(CoffeecAppPage.Dispenser) },
                onStopEmulation = viewModel::stopEmulation,
                onDismissMessage = viewModel::dismissHomeMessage,
            )

            CoffeecAppPage.Account -> CoffeecAppAccountPage(
                state = state,
                onLinkTag = { viewModel.navigate(CoffeecAppPage.LinkTag) },
                onRemoveTag = viewModel::removeTag,
                onDismissMessage = viewModel::dismissHomeMessage,
                onLogout = { showLogoutConfirm = true },
            )

            CoffeecAppPage.LinkTag -> CoffeecAppLinkTagPage(
                state = state,
                onTagInput = viewModel::setTagInput,
                onLink = viewModel::linkTag,
            )

            CoffeecAppPage.Emulator -> CoffeecAppEmulatorPage(
                state = state,
                onStart = viewModel::startEmulation,
                onStop = viewModel::stopEmulation,
                onSetup = { showAdbSetup = true },
                onLinkTag = { viewModel.navigate(CoffeecAppPage.LinkTag) },
            )

            CoffeecAppPage.Dispenser -> CoffeecAppDispenserPage(
                state = state,
                onCode = viewModel::openDispenserCode,
                onClose = viewModel::closeDispenser,
                onRetry = viewModel::retryDispenser,
                requiredBluetoothPermissions = viewModel::requiredBluetoothPermissions,
                hasBluetoothPermissions = viewModel::hasBluetoothPermissions,
                isBluetoothEnabled = viewModel::isBluetoothEnabled,
                onBluetoothPermissionMissing = viewModel::reportBluetoothPermissionNeeded,
                onBluetoothDisabled = viewModel::reportBluetoothDisabled,
            )
        }
    }

    if (showAdbSetup) {
        CoffeecAppAdbSetupSheet(onDismiss = { showAdbSetup = false })
    }

    if (showLogoutConfirm) {
        AlertDialog(
            onDismissRequest = { showLogoutConfirm = false },
            title = { Text(stringResource(R.string.coffeecapp_logout_title)) },
            text = { Text(stringResource(R.string.coffeecapp_logout_body)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        showLogoutConfirm = false
                        viewModel.logout()
                    },
                ) { Text(stringResource(R.string.coffeecapp_logout)) }
            },
            dismissButton = {
                TextButton(onClick = { showLogoutConfirm = false }) {
                    Text(stringResource(R.string.common_cancel))
                }
            },
        )
    }
}
