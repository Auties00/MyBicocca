package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.navigation.DisposableEffectOnPop
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppAdbSetupSheet
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppDispenserPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppEmulatorPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppHomePage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppLinkTagPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppLoginPage

/**
 * The Coffee cApp sheet: account, linked NFC tag, tag emulation and vending machines, as a single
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
    DisposableEffectOnPop {
        viewModel.resetNavigation()
        viewModel.onSheetClosed()
    }

    var showLogoutConfirm by remember { mutableStateOf(false) }
    var showAdbSetup by remember { mutableStateOf(false) }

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
                )

                CoffeecAppPage.Home -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_title),
                    subtitle = state.session?.phone?.takeIf { it.isNotBlank() }
                        ?: stringResource(R.string.coffeecapp_home_subtitle),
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
                    subtitle = stringResource(R.string.coffeecapp_dispenser_body),
                )
            }
        },
    ) { current ->
        when (current) {
            CoffeecAppPage.Login -> CoffeecAppLoginPage(
                state = state,
                onPhoneChange = viewModel::setPhone,
                onPasswordChange = viewModel::setPassword,
                onLogin = viewModel::login,
            )

            CoffeecAppPage.Home -> CoffeecAppHomePage(
                state = state,
                onLinkTag = { viewModel.navigate(CoffeecAppPage.LinkTag) },
                onEmulate = { viewModel.navigate(CoffeecAppPage.Emulator) },
                onDispenser = { viewModel.navigate(CoffeecAppPage.Dispenser) },
                onStopEmulation = viewModel::stopEmulation,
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
