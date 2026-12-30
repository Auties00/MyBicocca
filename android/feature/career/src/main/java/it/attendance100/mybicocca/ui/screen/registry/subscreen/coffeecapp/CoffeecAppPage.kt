package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp

import android.widget.Toast
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransactionStatus
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.SheetConfirmPage
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.navigation.DisposableEffectOnPop
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppAccountAction
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppAccountPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppAdbSetupSheet
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppChangePasswordPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppDispenserPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppEditProfilePage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppEmulationOverlay
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppForgotPasswordHeaderAction
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppForgotPasswordPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppHomePage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppLinkTagPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppPaymentMethodsPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppRecaptchaDialog
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppSharedScopes
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppSignUpPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppTagPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppTopUpPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.LocalCoffeecAppSharedScopes
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.coffeecAppPrice
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.openCoffeecAppCustomTab

/**
 * The CoffeecApp sheet: sign-in, account creation, password recovery, profile & security management,
 * payment methods, wallet top-up, linked NFC tag, tag emulation and vending machines, all inside a
 * single morphing [SheetPager].
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun CoffeecAppPage(
    viewModel: CoffeecAppViewModel,
    modifier: Modifier = Modifier,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val badge by viewModel.badge.collectAsStateWithLifecycle()
    val page = state.page
    val context = LocalContext.current
    val customTabToolbarColor = MaterialTheme.colorScheme.surface.toArgb()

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
    var showDeleteConfirm by remember { mutableStateOf(false) }
    var showAdbSetup by remember { mutableStateOf(false) }
    LaunchedEffect(viewModel) {
        viewModel.events.collect { event ->
            when (event) {
                CoffeecAppEvent.OpenAdbSetup -> showAdbSetup = true
                CoffeecAppEvent.EmulationUnsupported ->
                    Toast.makeText(context, R.string.coffeecapp_emulate_unsupported_toast, Toast.LENGTH_SHORT).show()
                is CoffeecAppEvent.OpenCustomTab ->
                    openCoffeecAppCustomTab(context, event.url, customTabToolbarColor)
            }
        }
    }

    val busy = state.loginSubmitting ||
        state.signUpSubmitting ||
        state.forgotSubmitting ||
        state.accountActionBusy ||
        state.paymentBusy ||
        state.tagLinking ||
        state.emulation.active ||
        state.emulation.starting ||
        state.dispenser is CoffeecAppDispenserState.Opening ||
        state.dispenser is CoffeecAppDispenserState.Online ||
        state.dispenser is CoffeecAppDispenserState.Offline
    val dismissControl = LocalSheetDismissControl.current
    SideEffect {
        // Tapping the phone on a dispenser or submitting a payment must not accidentally drag the sheet away.
        dismissControl?.gesturesEnabled = !busy
    }

    // Sign-out and deletion confirm on a page of the sheet, as the canteen and the library do.
    val display = when {
        showLogoutConfirm -> CoffeecAppDisplay.ConfirmLogout
        showDeleteConfirm -> CoffeecAppDisplay.ConfirmDelete
        else -> CoffeecAppDisplay.Page(page)
    }

    // One step up the stack, so a back gesture scrubs toward the page it returns to.
    val pageBackTo = if (page == CoffeecAppPage.Home || (page == CoffeecAppPage.Login && state.pages.size == 1)) {
        null
    } else {
        state.pages.getOrNull(state.pages.lastIndex - 1)
            ?: if (state.session != null) CoffeecAppPage.Home else CoffeecAppPage.Login
    }
    val backTo = if (display is CoffeecAppDisplay.Page) pageBackTo?.let(CoffeecAppDisplay::Page) else CoffeecAppDisplay.Page(page)

    SharedTransitionLayout(modifier = modifier.testTag(CoffeecAppTestTags.ROOT)) {
        val sharedScope = this
        SheetPager(
            page = display,
            depth = { shown ->
                when (shown) {
                    CoffeecAppDisplay.ConfirmLogout, CoffeecAppDisplay.ConfirmDelete -> 100
                    is CoffeecAppDisplay.Page -> when (shown.page) {
                    CoffeecAppPage.Login, CoffeecAppPage.Home -> 0
                    CoffeecAppPage.SignUp,
                    CoffeecAppPage.ForgotPassword,
                    CoffeecAppPage.Account,
                    CoffeecAppPage.Dispenser,
                    -> 1
                    CoffeecAppPage.TopUp,
                    CoffeecAppPage.EditProfile,
                    CoffeecAppPage.ChangePassword,
                    CoffeecAppPage.Tag,
                    -> 2
                    CoffeecAppPage.PaymentMethods,
                    CoffeecAppPage.LinkTag,
                    -> 3
                    }
                }
            },
            backTo = backTo,
            onBack = {
                when (display) {
                    CoffeecAppDisplay.ConfirmLogout -> showLogoutConfirm = false
                    CoffeecAppDisplay.ConfirmDelete -> showDeleteConfirm = false
                    is CoffeecAppDisplay.Page -> viewModel.back()
                }
            },
            header = { shown ->
                when (shown) {
                    CoffeecAppDisplay.ConfirmLogout -> SheetHeaderSpec(
                        title = stringResource(R.string.coffeecapp_logout_title),
                        subtitle = null,
                    )
                    CoffeecAppDisplay.ConfirmDelete -> SheetHeaderSpec(
                        title = stringResource(R.string.coffeecapp_delete_account_title),
                        subtitle = null,
                    )
                    is CoffeecAppDisplay.Page -> when (val current = shown.page) {
                    CoffeecAppPage.Login -> SheetHeaderSpec(
                        title = stringResource(R.string.coffeecapp_title),
                        subtitle = stringResource(R.string.coffeecapp_login_subtitle),
                        trailing = {
                            CoffeecAppForgotPasswordHeaderAction(
                                enabled = !state.loginSubmitting,
                                onClick = { viewModel.navigate(CoffeecAppPage.ForgotPassword) },
                            )
                        },
                    )

                    CoffeecAppPage.SignUp -> SheetHeaderSpec(
                        title = stringResource(R.string.coffeecapp_signup_title),
                        subtitle = stringResource(R.string.coffeecapp_signup_subtitle),
                    )

                    CoffeecAppPage.ForgotPassword -> SheetHeaderSpec(
                        title = stringResource(R.string.coffeecapp_forgot_title),
                        subtitle = stringResource(R.string.coffeecapp_forgot_subtitle),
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
                        subtitle = null,
                    )

                    CoffeecAppPage.EditProfile -> SheetHeaderSpec(
                        title = stringResource(R.string.coffeecapp_edit_profile_title),
                        subtitle = null,
                    )

                    CoffeecAppPage.ChangePassword -> SheetHeaderSpec(
                        title = stringResource(R.string.coffeecapp_change_password_title),
                        subtitle = stringResource(R.string.coffeecapp_change_password_subtitle),
                    )

                    CoffeecAppPage.PaymentMethods -> SheetHeaderSpec(
                        title = stringResource(R.string.coffeecapp_payments_title),
                        subtitle = null,
                    )

                    CoffeecAppPage.TopUp -> SheetHeaderSpec(
                        title = stringResource(R.string.coffeecapp_topup_title),
                        subtitle = null,
                    )

                    CoffeecAppPage.Tag -> SheetHeaderSpec(
                        title = stringResource(R.string.coffeecapp_tag_page_title),
                        subtitle = null,
                    )

                    CoffeecAppPage.LinkTag -> SheetHeaderSpec(
                        title = stringResource(R.string.coffeecapp_tag_link_title),
                        subtitle = if (state.tagScanning) stringResource(R.string.coffeecapp_link_scanning_subtitle) else null,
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
                }
            },
        ) { shown ->
            val pageScope = this
            val scopes = remember(sharedScope, pageScope) { CoffeecAppSharedScopes(sharedScope, pageScope) }
            CompositionLocalProvider(LocalCoffeecAppSharedScopes provides scopes) {
                when (shown) {
                    CoffeecAppDisplay.ConfirmLogout -> SheetConfirmPage(
                        body = stringResource(R.string.coffeecapp_logout_body),
                        confirmLabel = stringResource(R.string.coffeecapp_logout),
                        onConfirm = {
                            showLogoutConfirm = false
                            viewModel.logout()
                        },
                        onKeep = { showLogoutConfirm = false },
                        confirmIsPrimary = true,
                    )
                    CoffeecAppDisplay.ConfirmDelete -> SheetConfirmPage(
                        body = stringResource(R.string.coffeecapp_delete_account_body),
                        confirmLabel = stringResource(R.string.coffeecapp_delete_account_confirm),
                        onConfirm = {
                            showDeleteConfirm = false
                            viewModel.deleteAccount()
                        },
                        onKeep = { showDeleteConfirm = false },
                    )
                    is CoffeecAppDisplay.Page -> when (val current = shown.page) {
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
                        onCreateAccount = { viewModel.navigate(CoffeecAppPage.SignUp) },
                    )

                    CoffeecAppPage.SignUp -> CoffeecAppSignUpPage(
                        phone = state.signUpPhone,
                        region = state.signUpRegion,
                        email = state.signUpEmail,
                        password = state.signUpPassword,
                        confirmPassword = state.signUpConfirmPassword,
                        acceptTerms = state.signUpAcceptTerms,
                        acceptPrivacy = state.signUpAcceptPrivacy,
                        confirmAge16 = state.signUpConfirmAge16,
                        submitting = state.signUpSubmitting,
                        errorMessage = state.signUpError,
                        onPhoneChange = viewModel::setSignUpPhone,
                        onRegionChange = viewModel::setSignUpRegion,
                        onEmailChange = viewModel::setSignUpEmail,
                        onPasswordChange = viewModel::setSignUpPassword,
                        onConfirmPasswordChange = viewModel::setSignUpConfirmPassword,
                        onAcceptTermsChange = viewModel::setSignUpAcceptTerms,
                        onAcceptPrivacyChange = viewModel::setSignUpAcceptPrivacy,
                        onConfirmAge16Change = viewModel::setSignUpConfirmAge16,
                        onSubmit = viewModel::submitSignUp,
                    )

                    CoffeecAppPage.ForgotPassword -> CoffeecAppForgotPasswordPage(
                        phone = state.forgotPhone,
                        region = state.forgotRegion,
                        channel = state.forgotChannel,
                        submitting = state.forgotSubmitting,
                        sent = state.forgotSent,
                        errorMessage = state.forgotError,
                        onPhoneChange = viewModel::setForgotPhone,
                        onRegionChange = viewModel::setForgotRegion,
                        onChannelChange = viewModel::setForgotChannel,
                        onSubmit = viewModel::submitForgotPassword,
                        onBackToLogin = viewModel::back,
                    )

                    CoffeecAppPage.Home -> CoffeecAppHomePage(
                        state = state,
                        onLinkAgain = viewModel::navigateToLogin,
                        onLinkTag = { viewModel.navigate(CoffeecAppPage.LinkTag) },
                        onEmulate = viewModel::openEmulator,
                        onDispenser = viewModel::openDispenserScanner,
                        onTopUp = { viewModel.navigate(CoffeecAppPage.TopUp) },
                        onDismissMessage = viewModel::dismissHomeMessage,
                    )

                    CoffeecAppPage.Account -> CoffeecAppAccountPage(
                        state = state,
                        onEditProfile = { viewModel.navigate(CoffeecAppPage.EditProfile) },
                        onManagePayments = { viewModel.navigate(CoffeecAppPage.PaymentMethods) },
                        onManageTag = { viewModel.navigate(CoffeecAppPage.Tag) },
                        onChangePassword = { viewModel.navigate(CoffeecAppPage.ChangePassword) },
                        onDeleteAccount = { showDeleteConfirm = true },
                        onDismissMessage = viewModel::dismissHomeMessage,
                        onLogout = { showLogoutConfirm = true },
                    )

                    CoffeecAppPage.EditProfile -> CoffeecAppEditProfilePage(
                        state = state,
                        onSaveProfile = viewModel::saveProfile,
                        onChangeEmail = viewModel::requestChangeEmail,
                        onResendEmailVerification = viewModel::resendEmailVerification,
                        onChangePhone = viewModel::requestChangePhone,
                        onResendPhoneVerification = viewModel::resendPhoneVerification,
                        onVerifyPhoneCode = viewModel::verifyPhoneCode,
                        onDismissMessage = viewModel::dismissHomeMessage,
                    )

                    CoffeecAppPage.ChangePassword -> CoffeecAppChangePasswordPage(
                        state = state,
                        onSubmit = viewModel::changePassword,
                    )

                    CoffeecAppPage.PaymentMethods -> CoffeecAppPaymentMethodsPage(
                        state = state,
                        onAddCard = viewModel::startAddCard,
                        onRemoveCard = viewModel::removeCard,
                        onDismissMessage = viewModel::dismissHomeMessage,
                    )

                    CoffeecAppPage.TopUp -> CoffeecAppTopUpPage(
                        state = state,
                        onLoadPaymentSystems = viewModel::loadPaymentSystems,
                        onAddCard = viewModel::startAddCard,
                        onManageCards = { viewModel.navigate(CoffeecAppPage.PaymentMethods) },
                        onRechargeWithCard = viewModel::rechargeWithCard,
                        onOpenPaymentSystem = viewModel::openPaymentSystem,
                        onDismissMessage = viewModel::dismissHomeMessage,
                    )

                    CoffeecAppPage.Tag -> CoffeecAppTagPage(
                        state = state,
                        onLink = { viewModel.navigate(CoffeecAppPage.LinkTag) },
                        onRemove = viewModel::removeTag,
                        onDismissMessage = viewModel::dismissHomeMessage,
                    )

                    CoffeecAppPage.LinkTag -> CoffeecAppLinkTagPage(
                        state = state,
                        onTagInput = viewModel::setTagInput,
                        onTagScanned = viewModel::onTagScanned,
                        onLink = viewModel::linkTag,
                        onScanningChange = viewModel::setTagScanning,
                    )

                    CoffeecAppPage.Dispenser -> CoffeecAppDispenserPage(
                        state = state,
                        scanOnOpen = state.scanOnOpen,
                        onScanOpened = viewModel::consumeScanOnOpen,
                        onLeave = viewModel::back,
                        onCheckBalance = viewModel::checkBalance,
                        onCode = viewModel::openDispenserCode,
                        onClose = viewModel::closeDispenser,
                        onRetry = viewModel::retryDispenser,
                        requiredBluetoothPermissions = viewModel::requiredBluetoothPermissions,
                        hasBluetoothPermissions = viewModel::hasBluetoothPermissions,
                        isBluetoothEnabled = viewModel::isBluetoothEnabled,
                        onBluetoothPermissionMissing = viewModel::reportBluetoothPermissionNeeded,
                        onBluetoothDisabled = viewModel::reportBluetoothDisabled,
                        onTopUp = { viewModel.navigate(CoffeecAppPage.TopUp) },
                    )
                    }
                }
            }
        }
    }

    if (state.pendingRecaptcha != null) {
        CoffeecAppRecaptchaDialog(
            onToken = viewModel::onRecaptchaToken,
            onDismiss = viewModel::dismissRecaptcha,
        )
    }

    if (state.emulatorOpen) {
        CoffeecAppEmulationOverlay(
            emulation = state.emulation,
            badge = badge,
            onStop = viewModel::stopEmulation,
            onClosed = viewModel::closeEmulator,
            onRetry = viewModel::startEmulation,
        )
    }

    if (showAdbSetup) {
        CoffeecAppAdbSetupSheet(onDismiss = { showAdbSetup = false })
    }


}

/** What the sheet shows: one of its pages, or a confirmation laid over the current one. */
private sealed interface CoffeecAppDisplay {
    data class Page(val page: CoffeecAppPage) : CoffeecAppDisplay
    data object ConfirmLogout : CoffeecAppDisplay
    data object ConfirmDelete : CoffeecAppDisplay
}
