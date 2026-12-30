package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.nfc.NfcAdapter
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.core.nfc.EmulatedNfcTag
import it.attendance100.mybicocca.core.nfc.NfcTagEmulator
import it.attendance100.mybicocca.core.nfc.canEverEmulate
import it.attendance100.mybicocca.data.coffeecapp.CoffeecAppBleDispenser
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppCard
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppPaymentSystem
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppProfileUpdate
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppRechargeResult
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppResetPasswordChannel
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSignUpRequest
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTag
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransactionStatus
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppUnclear
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispensePhase
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenserQr
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppPhone
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppTagUid
import it.attendance100.mybicocca.domain.repository.CoffeecAppAccountException
import it.attendance100.mybicocca.domain.repository.CoffeecAppBluetoothUnavailableException
import it.attendance100.mybicocca.domain.repository.CoffeecAppDispenserException
import it.attendance100.mybicocca.domain.repository.CoffeecAppInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.CoffeecAppPaymentException
import it.attendance100.mybicocca.domain.repository.CoffeecAppPaymentUnclearException
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import it.attendance100.mybicocca.domain.repository.CoffeecAppTagException
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.isSatispayInstalled
import java.util.Locale
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.LinkTrouble
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.settings.ObserveBadgeCardThemeUseCase
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import javax.inject.Inject
import it.attendance100.mybicocca.domain.model.phone.DialRegions
import it.attendance100.mybicocca.domain.model.career.newestOpenOrFirst

sealed interface CoffeecAppPage {
    data object Login : CoffeecAppPage
    data object SignUp : CoffeecAppPage
    data object ForgotPassword : CoffeecAppPage
    data object Home : CoffeecAppPage
    data object Account : CoffeecAppPage
    data object EditProfile : CoffeecAppPage
    data object ChangePassword : CoffeecAppPage
    data object PaymentMethods : CoffeecAppPage
    data object TopUp : CoffeecAppPage
    /** The linked key fob: its code, and changing or removing it. */
    data object Tag : CoffeecAppPage
    data object LinkTag : CoffeecAppPage
    data object Dispenser : CoffeecAppPage
}

enum class CoffeecAppLoginError { InvalidCredentials, InvalidPhone, Generic }

/** How a failed sign-in reads to the user, the same here and in onboarding. */
fun coffeecAppLoginErrorFor(error: Throwable): CoffeecAppLoginError =
    if (error is CoffeecAppInvalidCredentialsException) CoffeecAppLoginError.InvalidCredentials
    else CoffeecAppLoginError.Generic

enum class CoffeecAppTagError { Invalid, InUse, Failed }

enum class CoffeecAppHomeMessage {
    TagLinked,
    TagRemoved,
    TagRemoveFailed,
    ProfileSaved,
    EmailUpdated,
    EmailVerificationSent,
    PhoneUpdated,
    PhoneVerificationSent,
    PhoneVerified,
    PasswordChanged,
    CardAdded,
    CardRemoved,
    TopUpCompleted,
    TopUpUnclear,
    PaymentUnclear,
    DeleteAccountFailed,
}

sealed interface CoffeecAppRecaptchaAction {
    data object SignUp : CoffeecAppRecaptchaAction
    data object ResetPassword : CoffeecAppRecaptchaAction
    data class ChangeEmail(val email: String) : CoffeecAppRecaptchaAction
    data class ChangePhone(val phone: String) : CoffeecAppRecaptchaAction
}

private sealed interface PendingBrowserFlow {
    data class AddCard(val previousCardIds: Set<String>) : PendingBrowserFlow
    data class VerifyCardRecharge(val transactionId: String) : PendingBrowserFlow
    data object ExternalPaymentSystem : PendingBrowserFlow
}

enum class CoffeecAppEmulationError { NoTag, PermissionMissing, NfcOff, Unsupported, Failed, TimedOut }

data class CoffeecAppEmulationState(
    val active: Boolean = false,
    val starting: Boolean = false,
    val error: CoffeecAppEmulationError? = null,
)

/** What the emulation overlay shows of the student: the badge as the profile draws it. */
data class CoffeecAppBadge(
    val account: Account? = null,
    val career: Career? = null,
    val theme: BadgeCardTheme = BadgeCardTheme.Default,
)

/** One-off requests the sheet acts on outside its pages. */
sealed interface CoffeecAppEvent {
    data object OpenAdbSetup : CoffeecAppEvent
    data object EmulationUnsupported : CoffeecAppEvent
    data class OpenCustomTab(val url: String) : CoffeecAppEvent
}

enum class CoffeecAppDispenserError {
    InvalidQr,
    BillQr,
    LowBalance,
    MachineRejected,
    OfflineFailed,

    /** The payment went out, but whether it was recorded is unknown, also from the balance. */
    PaymentUnclear,
    BluetoothPermission,
    BluetoothOff,
    Generic,
}

sealed interface CoffeecAppDispenserState {
    data object Idle : CoffeecAppDispenserState
    data object Opening : CoffeecAppDispenserState
    data class Online(
        val transactionId: String,
        val status: CoffeecAppTransactionStatus,
    ) : CoffeecAppDispenserState

    data class Offline(
        val qr: OfflineDispenserQr,
        val phase: OfflineDispensePhase,
        val done: Boolean = false,
    ) : CoffeecAppDispenserState

    data class Error(
        val kind: CoffeecAppDispenserError,
        val detail: String? = null,
    ) : CoffeecAppDispenserState
}

data class CoffeecAppUiState(
    val pages: List<CoffeecAppPage> = listOf(CoffeecAppPage.Login),
    val session: CoffeecAppSession? = null,
    val sessionLoading: Boolean = true,
    val refreshing: Boolean = false,
    val phone: String = "",
    /** The country whose code a national number gets; null until the form picks the device's. */
    val phoneRegion: String? = null,
    val password: String = "",
    val loginSubmitting: Boolean = false,
    val loginError: CoffeecAppLoginError? = null,
    // Sign-up state
    val signUpPhone: String = "",
    val signUpRegion: String? = null,
    val signUpEmail: String = "",
    val signUpPassword: String = "",
    val signUpConfirmPassword: String = "",
    val signUpAcceptTerms: Boolean = false,
    val signUpAcceptPrivacy: Boolean = false,
    val signUpConfirmAge16: Boolean = false,
    val signUpSubmitting: Boolean = false,
    val signUpError: String? = null,
    // Forgot password state
    val forgotPhone: String = "",
    val forgotRegion: String? = null,
    val forgotChannel: CoffeecAppResetPasswordChannel = CoffeecAppResetPasswordChannel.Email,
    val forgotSubmitting: Boolean = false,
    val forgotSent: Boolean = false,
    val forgotError: String? = null,
    // Account & payment mutations
    val accountActionBusy: Boolean = false,
    val accountActionError: String? = null,
    val paymentBusy: Boolean = false,
    val paymentError: String? = null,
    val paymentSystems: List<CoffeecAppPaymentSystem> = emptyList(),
    val paymentSystemsLoading: Boolean = false,
    val pendingRecaptcha: CoffeecAppRecaptchaAction? = null,
    val tagInput: String = "",
    /**
     * The fob last read over NFC and its anti-collision answers; kept so [tagInput] staying equal
     * to [scannedUid] lets the link carry the fob's real ATQA/SAK. Editing the field away from it
     * clears these, so a typed UID never emulates a different fob's answers.
     */
    val scannedUid: String? = null,
    val scannedAtqaHex: String? = null,
    val scannedSakHex: String? = null,
    val tagLinking: Boolean = false,
    val tagError: CoffeecAppTagError? = null,
    /** The link page is listening for the fob over NFC. */
    val tagScanning: Boolean = false,
    val emulation: CoffeecAppEmulationState = CoffeecAppEmulationState(),
    /** The emulation overlay is up: the tag is emulated exactly while it is. */
    val emulatorOpen: Boolean = false,
    /** This phone lacks the OEM extension, as last probed on this OS build. */
    val emulationUnsupported: Boolean = false,
    val dispenser: CoffeecAppDispenserState = CoffeecAppDispenserState.Idle,
    val homeMessage: CoffeecAppHomeMessage? = null,
    /**
     * Top-ups and payments that turned out unclear, of every CoffeecApp user, also from before the
     * app was closed. Each stays until the student dismisses it: it is what keeps them from paying twice.
     */
    val unclear: List<CoffeecAppUnclear> = emptyList(),
    /** Set by the home's QR card: the dispenser page opens straight on the camera, once. */
    val scanOnOpen: Boolean = false,
) {
    val page: CoffeecAppPage get() = pages.last()

    /** Signed in, and CoffeecApp hasn't ended the link. */
    val linked: Boolean
        get() = session != null && session.linkTrouble != LinkTrouble.ENDED

    /** The newest one the account shown doesn't know about yet. */
    val untold: CoffeecAppUnclear? get() = unclear.lastOrNull { it.uid == session?.uid }

    /** Until the student has seen that one [kind] may have gone through, no other one goes out. */
    fun isUntold(kind: CoffeecAppUnclear.Kind): Boolean = unclear.any { it.uid == session?.uid && it.kind == kind }

    /** What may have gone through goes before every other message. */
    val message: CoffeecAppHomeMessage? get() = untold?.message ?: homeMessage

    /** The machine's page: an unclear payment covers a finished scan and its errors until it is seen. */
    val dispenserShown: CoffeecAppDispenserState
        get() = if (
            isUntold(CoffeecAppUnclear.Kind.MachinePayment) &&
            (dispenser == CoffeecAppDispenserState.Idle || dispenser is CoffeecAppDispenserState.Error)
        ) {
            CoffeecAppDispenserState.Error(CoffeecAppDispenserError.PaymentUnclear)
        } else {
            dispenser
        }

    val lowBalance: Boolean
        get() = session?.wallet?.isBelowDispenserMinimum == true
}

internal val CoffeecAppUnclear.message: CoffeecAppHomeMessage
    get() = when (kind) {
        CoffeecAppUnclear.Kind.TopUp -> CoffeecAppHomeMessage.TopUpUnclear
        CoffeecAppUnclear.Kind.MachinePayment -> CoffeecAppHomeMessage.PaymentUnclear
    }

@HiltViewModel
class CoffeecAppViewModel @Inject constructor(
    private val repository: CoffeecAppRepository,
    private val ble: CoffeecAppBleDispenser,
    @ApplicationContext private val context: Context,
    @ApplicationScope private val appScope: CoroutineScope,
    private val emulator: NfcTagEmulator,
    observeActiveAccount: ObserveActiveAccountUseCase,
    observeBadgeCardTheme: ObserveBadgeCardThemeUseCase,
) : ViewModel() {

    private val prefs = context.getSharedPreferences(EMULATION_PREFS, Context.MODE_PRIVATE)
    private val _state = MutableStateFlow(
        CoffeecAppUiState(emulationUnsupported = prefs.getString(UNSUPPORTED_BUILD, null) == Build.FINGERPRINT),
    )
    val state: StateFlow<CoffeecAppUiState> = _state.asStateFlow()

    private val eventChannel = Channel<CoffeecAppEvent>(Channel.BUFFERED)
    val events: Flow<CoffeecAppEvent> = eventChannel.receiveAsFlow()

    val badge: StateFlow<CoffeecAppBadge> = combine(observeActiveAccount(), observeBadgeCardTheme()) { account, theme ->
        CoffeecAppBadge(
            account = account,
            career = account?.academic?.careers?.newestOpenOrFirst(),
            theme = theme,
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, CoffeecAppBadge())

    private var nfcStateReceiver: BroadcastReceiver? = null

    private var pollJob: Job? = null
    private var emulationTimeoutJob: Job? = null
    private var openJob: Job? = null
    private var dispatchJob: Job? = null

    /**
     * A payment to a machine is on its way. It can't be called back any more, so leaving the page
     * doesn't end it, and no other one starts meanwhile.
     */
    @Volatile
    private var paying = false
    private val scanLock = Any()
    private var pendingBrowserFlow: PendingBrowserFlow? = null

    init {
        viewModelScope.launch {
            repository.observeSession().collect { session ->
                val previous = _state.value
                if (previous.emulation.active && previous.session?.tag?.uidHex != session?.tag?.uidHex) {
                    stopEmulation()
                }
                if (session == null) {
                    stopEmulation()
                    closeDispenser()
                }
                _state.update { current ->
                    val onAuthPage = current.page == CoffeecAppPage.Login ||
                        current.page == CoffeecAppPage.SignUp ||
                        current.page == CoffeecAppPage.ForgotPassword
                    val pages = when {
                        session == null && !onAuthPage -> listOf(CoffeecAppPage.Login)
                        session != null && session.linkTrouble != LinkTrouble.ENDED && onAuthPage && !current.loginSubmitting && !current.signUpSubmitting ->
                            listOf(CoffeecAppPage.Home)
                        else -> current.pages
                    }
                    current.copy(
                        session = session,
                        sessionLoading = false,
                        // Opened with an ended link: what was saved of it, not an empty sign-in.
                        pages = if (current.sessionLoading && session != null && pages == listOf(CoffeecAppPage.Login)) {
                            listOf(CoffeecAppPage.Home)
                        } else {
                            pages
                        },
                    )
                }
            }
        }
        viewModelScope.launch {
            repository.observeUnclear().collect { unclear -> _state.update { it.copy(unclear = unclear) } }
        }
        viewModelScope.launch { runCatching { repository.refresh() } }
    }

    fun onSheetOpened() {
        AdbGrantState.refreshPermission(context)
        if (_state.value.session != null) refresh()
        recordSupport()
    }

    fun onResumed() {
        // Returning from Settings or a Chrome Custom Tab (card registration, 3DS, external top-up)
        // can change the grant, saved cards, or wallet balance.
        val pending = pendingBrowserFlow
        if (pending != null) {
            pendingBrowserFlow = null
            completeBrowserFlow(pending)
        } else if (_state.value.session != null) {
            refresh()
        }
        AdbGrantState.refreshPermission(context)
        // The NFC panel may have turned NFC on without the broadcast reaching us.
        val current = _state.value
        if (current.emulatorOpen && current.emulation.error == CoffeecAppEmulationError.NfcOff && emulator.isNfcEnabled()) {
            startEmulation()
        }
    }

    fun onSheetClosed() {
        closeEmulator()
        closeDispenser()
        pollJob?.cancel()
        pollJob = null
        AdbGrantState.refreshPermission(context)
    }

    fun resetNavigation() {
        closeEmulator()
        closeDispenser()
        _state.update {
            it.copy(
                pages = listOf(if (it.session != null) CoffeecAppPage.Home else CoffeecAppPage.Login),
                phone = "",
                password = "",
                loginError = null,
                signUpPassword = "",
                signUpConfirmPassword = "",
                signUpError = null,
                forgotSent = false,
                forgotError = null,
                accountActionError = null,
                paymentError = null,
                pendingRecaptcha = null,
                tagInput = "",
                scannedUid = null,
                scannedAtqaHex = null,
                scannedSakHex = null,
                tagError = null,
                tagScanning = false,
                dispenser = if (paying) it.dispenser else CoffeecAppDispenserState.Idle,
                homeMessage = null,
                emulation = it.emulation.copy(error = null),
            )
        }
    }

    /** The home's QR card: the dispenser page, with the camera already open. */
    fun openDispenserScanner() {
        if (!_state.value.linked) {
            navigateToLogin()
            return
        }
        navigate(CoffeecAppPage.Dispenser)
        _state.update { it.copy(scanOnOpen = true) }
    }

    fun consumeScanOnOpen() {
        _state.update { it.copy(scanOnOpen = false) }
    }

    /**
     * The home's NFC card. What is missing decides where it leads: linking a tag, the one-time
     * setup, a notice when the phone cannot emulate, or the overlay, which starts emulating at once.
     * With NFC off the overlay still opens, to show the error and offer to turn it on.
     */
    fun openEmulator() {
        val current = _state.value
        when {
            current.session == null -> navigateToLogin()
            current.session.tag == null -> navigate(CoffeecAppPage.LinkTag)
            current.emulationUnsupported || !recordSupport() -> eventChannel.trySend(CoffeecAppEvent.EmulationUnsupported)
            !emulator.hasPermission() -> eventChannel.trySend(CoffeecAppEvent.OpenAdbSetup)
            else -> {
                _state.update { it.copy(emulatorOpen = true, emulation = CoffeecAppEmulationState()) }
                watchNfcState()
                startEmulation()
            }
        }
    }

    /** Deep-link from global search to wallet top-up, or login if not signed in. */
    fun openTopUpFromSearch() {
        navigateFromSearch(CoffeecAppPage.TopUp)
    }

    /** Deep-link from global search to NFC tag management/linking, or login if not signed in. */
    fun openTagFromSearch() {
        val session = _state.value.session
        if (session == null) {
            navigateToLogin()
        } else {
            navigateFromSearch(if (session.tag != null) CoffeecAppPage.Tag else CoffeecAppPage.LinkTag)
        }
    }

    /** Deep-link from global search to payment methods, or login if not signed in. */
    fun openPaymentMethodsFromSearch() {
        navigateFromSearch(CoffeecAppPage.PaymentMethods)
    }

    /** From an ended link the sign-in starts from its phone number, and goes back to what was saved. */
    fun navigateToLogin() {
        _state.update {
            it.copy(
                pages = listOfNotNull(CoffeecAppPage.Home.takeIf { _ -> it.session != null }, CoffeecAppPage.Login),
                phone = it.session?.phone ?: it.phone,
                scanOnOpen = false,
                homeMessage = null,
                accountActionError = null,
                paymentError = null,
                signUpError = null,
                forgotError = null,
            )
        }
    }

    private fun navigateFromSearch(page: CoffeecAppPage) {
        if (!_state.value.linked && page !in SAVED_PAGES) {
            navigateToLogin()
            return
        }
        _state.update {
            it.copy(
                pages = listOf(CoffeecAppPage.Home, page),
                homeMessage = null,
                accountActionError = null,
                paymentError = null,
                signUpError = null,
                forgotError = null,
            )
        }
    }

    /** Leaving the overlay, by any route, ends the emulation. */
    fun closeEmulator() {
        unwatchNfcState()
        stopEmulation()
        _state.update { it.copy(emulatorOpen = false, emulation = it.emulation.copy(error = null)) }
    }

    /**
     * Probes the OEM extension and remembers a phone without it, per OS build. Only a missing
     * extension counts: a start that fails is an error, not proof the phone cannot emulate.
     */
    private fun recordSupport(): Boolean {
        if (emulator.canEverEmulate()) {
            if (_state.value.emulationUnsupported) {
                prefs.edit { remove(UNSUPPORTED_BUILD) }
                _state.update { it.copy(emulationUnsupported = false) }
            }
            return true
        }
        prefs.edit { putString(UNSUPPORTED_BUILD, Build.FINGERPRINT) }
        _state.update { it.copy(emulationUnsupported = true) }
        return false
    }

    /** NFC switched off mid-emulation is the one failure the phone reports while emulating. */
    private fun watchNfcState() {
        if (nfcStateReceiver != null) return
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                when (intent.getIntExtra(NfcAdapter.EXTRA_ADAPTER_STATE, NfcAdapter.STATE_OFF)) {
                    NfcAdapter.STATE_TURNING_OFF, NfcAdapter.STATE_OFF -> onNfcTurnedOff()
                    NfcAdapter.STATE_ON -> if (_state.value.emulation.error == CoffeecAppEmulationError.NfcOff) startEmulation()
                }
            }
        }
        ContextCompat.registerReceiver(
            context,
            receiver,
            IntentFilter(NfcAdapter.ACTION_ADAPTER_STATE_CHANGED),
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
        nfcStateReceiver = receiver
    }

    private fun unwatchNfcState() {
        nfcStateReceiver?.let { runCatching { context.unregisterReceiver(it) } }
        nfcStateReceiver = null
    }

    private fun onNfcTurnedOff() {
        if (!_state.value.emulatorOpen || _state.value.emulation.error == CoffeecAppEmulationError.NfcOff) return
        emulationTimeoutJob?.cancel()
        viewModelScope.launch {
            runCatching { emulator.stop() }
            _state.update { it.copy(emulation = CoffeecAppEmulationState(error = CoffeecAppEmulationError.NfcOff)) }
        }
    }

    fun navigate(page: CoffeecAppPage) {
        val current = _state.value
        if (current.session != null && !current.linked && page !in SAVED_PAGES) return navigateToLogin()
        _state.update {
            if (it.page == page) {
                it
            } else {
                it.copy(
                    pages = it.pages + page,
                    homeMessage = null,
                    accountActionError = null,
                    paymentError = null,
                    signUpError = null,
                    forgotError = null,
                    forgotSent = if (page == CoffeecAppPage.ForgotPassword) false else it.forgotSent,
                )
            }
        }
    }

    fun back() {
        val current = _state.value.page
        if (current == CoffeecAppPage.Dispenser) closeDispenser()
        _state.update {
            if (it.pages.size <= 1) {
                it
            } else {
                val left = it.copy(
                    pages = it.pages.dropLast(1),
                    homeMessage = null,
                    accountActionError = null,
                    paymentError = null,
                )
                // A code or error left on the link page would greet the next visit.
                if (current == CoffeecAppPage.LinkTag) {
                    left.copy(
                        tagInput = "",
                        scannedUid = null,
                        scannedAtqaHex = null,
                        scannedSakHex = null,
                        tagError = null,
                        tagScanning = false,
                    )
                } else {
                    left
                }
            }
        }
    }

    fun setTagScanning(scanning: Boolean) {
        _state.update { it.copy(tagScanning = scanning) }
    }

    fun refresh() {
        if (_state.value.refreshing) return
        viewModelScope.launch {
            _state.update { it.copy(refreshing = true) }
            runCatching { repository.refresh() }
            _state.update { it.copy(refreshing = false) }
            AdbGrantState.refreshPermission(context)
        }
    }

    fun setPhone(value: String) {
        _state.update { it.copy(phone = value, loginError = null) }
    }

    fun setPhoneRegion(iso: String) {
        _state.update { it.copy(phoneRegion = iso, loginError = null) }
    }

    fun setPassword(value: String) {
        _state.update { it.copy(password = value, loginError = null) }
    }

    // --- Sign-up ---

    fun setSignUpPhone(value: String) {
        _state.update { it.copy(signUpPhone = value, signUpError = null) }
    }

    fun setSignUpRegion(iso: String) {
        _state.update { it.copy(signUpRegion = iso, signUpError = null) }
    }

    fun setSignUpEmail(value: String) {
        _state.update { it.copy(signUpEmail = value, signUpError = null) }
    }

    fun setSignUpPassword(value: String) {
        _state.update { it.copy(signUpPassword = value, signUpError = null) }
    }

    fun setSignUpConfirmPassword(value: String) {
        _state.update { it.copy(signUpConfirmPassword = value, signUpError = null) }
    }

    fun setSignUpAcceptTerms(accepted: Boolean) {
        _state.update { it.copy(signUpAcceptTerms = accepted, signUpError = null) }
    }

    fun setSignUpAcceptPrivacy(accepted: Boolean) {
        _state.update { it.copy(signUpAcceptPrivacy = accepted, signUpError = null) }
    }

    fun setSignUpConfirmAge16(confirmed: Boolean) {
        _state.update { it.copy(signUpConfirmAge16 = confirmed, signUpError = null) }
    }

    fun submitSignUp() {
        if (_state.value.signUpSubmitting) return
        if (repository.requiresRecaptcha) {
            _state.update { it.copy(pendingRecaptcha = CoffeecAppRecaptchaAction.SignUp, signUpError = null) }
        } else {
            executeSignUp(recaptchaToken = "")
        }
    }

    private fun executeSignUp(recaptchaToken: String) {
        val current = _state.value
        val dialCode = DialRegions.byIso(current.signUpRegion)?.dialCode ?: DialRegions.Italy.dialCode
        val normalizedPhone = normalizeCoffeecAppPhone(current.signUpPhone, dialCode)
        if (normalizedPhone == null) {
            _state.update { it.copy(signUpError = context.getString(R.string.coffeecapp_phone_invalid)) }
            return
        }
        val locale = if (Locale.getDefault().language.equals("it", ignoreCase = true)) "it" else "en"
        viewModelScope.launch {
            _state.update { it.copy(signUpSubmitting = true, signUpError = null) }
            try {
                val session = repository.signUp(
                    CoffeecAppSignUpRequest(
                        phone = normalizedPhone,
                        email = current.signUpEmail.trim(),
                        password = current.signUpPassword,
                        locale = locale,
                        recaptchaToken = recaptchaToken,
                        acceptTerms = current.signUpAcceptTerms,
                        acceptPrivacy = current.signUpAcceptPrivacy,
                        confirmAge16 = current.signUpConfirmAge16,
                    ),
                )
                _state.update {
                    it.copy(
                        session = session,
                        signUpSubmitting = false,
                        signUpPassword = "",
                        signUpConfirmPassword = "",
                        signUpError = null,
                        pages = listOf(CoffeecAppPage.Home),
                    )
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppAccountException) {
                _state.update {
                    it.copy(
                        signUpSubmitting = false,
                        signUpError = error.message ?: context.getString(R.string.coffeecapp_signup_failed),
                    )
                }
            } catch (_: Throwable) {
                _state.update {
                    it.copy(
                        signUpSubmitting = false,
                        signUpError = context.getString(R.string.coffeecapp_signup_failed),
                    )
                }
            }
        }
    }

    // --- Forgot password ---

    fun setForgotPhone(value: String) {
        _state.update { it.copy(forgotPhone = value, forgotError = null) }
    }

    fun setForgotRegion(iso: String) {
        _state.update { it.copy(forgotRegion = iso, forgotError = null) }
    }

    fun setForgotChannel(channel: CoffeecAppResetPasswordChannel) {
        _state.update { it.copy(forgotChannel = channel, forgotError = null) }
    }

    fun submitForgotPassword() {
        if (_state.value.forgotSubmitting) return
        if (repository.requiresRecaptcha) {
            _state.update { it.copy(pendingRecaptcha = CoffeecAppRecaptchaAction.ResetPassword, forgotError = null) }
        } else {
            executeResetPassword(recaptchaToken = "")
        }
    }

    private fun executeResetPassword(recaptchaToken: String) {
        val current = _state.value
        val dialCode = DialRegions.byIso(current.forgotRegion)?.dialCode ?: DialRegions.Italy.dialCode
        val normalizedPhone = normalizeCoffeecAppPhone(current.forgotPhone, dialCode)
        if (normalizedPhone == null) {
            _state.update { it.copy(forgotError = context.getString(R.string.coffeecapp_phone_invalid)) }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(forgotSubmitting = true, forgotError = null) }
            try {
                repository.resetPassword(normalizedPhone, current.forgotChannel, recaptchaToken)
                _state.update { it.copy(forgotSubmitting = false, forgotSent = true, forgotError = null) }
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppAccountException) {
                _state.update {
                    it.copy(
                        forgotSubmitting = false,
                        forgotError = error.message ?: context.getString(R.string.coffeecapp_forgot_failed),
                    )
                }
            } catch (_: Throwable) {
                _state.update {
                    it.copy(
                        forgotSubmitting = false,
                        forgotError = context.getString(R.string.coffeecapp_forgot_failed),
                    )
                }
            }
        }
    }

    // --- Account management ---

    fun saveProfile(update: CoffeecAppProfileUpdate) {
        if (_state.value.accountActionBusy) return
        viewModelScope.launch {
            _state.update { it.copy(accountActionBusy = true, accountActionError = null) }
            try {
                val updated = repository.updateProfile(update)
                _state.update {
                    it.copy(
                        session = updated,
                        accountActionBusy = false,
                        homeMessage = CoffeecAppHomeMessage.ProfileSaved,
                    )
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppAccountException) {
                _state.update {
                    it.copy(
                        accountActionBusy = false,
                        accountActionError = error.message ?: context.getString(R.string.coffeecapp_profile_save_failed),
                    )
                }
            } catch (_: Throwable) {
                _state.update {
                    it.copy(
                        accountActionBusy = false,
                        accountActionError = context.getString(R.string.coffeecapp_profile_save_failed),
                    )
                }
            }
        }
    }

    fun requestChangeEmail(newEmail: String) {
        if (_state.value.accountActionBusy) return
        if (repository.requiresRecaptcha) {
            _state.update {
                it.copy(pendingRecaptcha = CoffeecAppRecaptchaAction.ChangeEmail(newEmail), accountActionError = null)
            }
        } else {
            executeChangeEmail(newEmail, recaptchaToken = "")
        }
    }

    private fun executeChangeEmail(newEmail: String, recaptchaToken: String) {
        viewModelScope.launch {
            _state.update { it.copy(accountActionBusy = true, accountActionError = null) }
            try {
                val updated = repository.changeEmail(newEmail, recaptchaToken)
                _state.update {
                    it.copy(
                        session = updated,
                        accountActionBusy = false,
                        homeMessage = CoffeecAppHomeMessage.EmailUpdated,
                    )
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppAccountException) {
                _state.update { it.copy(accountActionBusy = false, accountActionError = error.message) }
            } catch (_: Throwable) {
                _state.update {
                    it.copy(accountActionBusy = false, accountActionError = context.getString(R.string.coffeecapp_profile_save_failed))
                }
            }
        }
    }

    fun resendEmailVerification() {
        if (_state.value.accountActionBusy) return
        viewModelScope.launch {
            _state.update { it.copy(accountActionBusy = true, accountActionError = null) }
            try {
                repository.resendEmailVerification()
                _state.update {
                    it.copy(accountActionBusy = false, homeMessage = CoffeecAppHomeMessage.EmailVerificationSent)
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                _state.update { it.copy(accountActionBusy = false, accountActionError = error.message) }
            }
        }
    }

    fun requestChangePhone(newPhone: String) {
        if (_state.value.accountActionBusy) return
        if (repository.requiresRecaptcha) {
            _state.update {
                it.copy(pendingRecaptcha = CoffeecAppRecaptchaAction.ChangePhone(newPhone), accountActionError = null)
            }
        } else {
            executeChangePhone(newPhone, recaptchaToken = "")
        }
    }

    private fun executeChangePhone(newPhone: String, recaptchaToken: String) {
        viewModelScope.launch {
            _state.update { it.copy(accountActionBusy = true, accountActionError = null) }
            try {
                val updated = repository.changePhone(newPhone, recaptchaToken)
                _state.update {
                    it.copy(
                        session = updated,
                        accountActionBusy = false,
                        homeMessage = CoffeecAppHomeMessage.PhoneUpdated,
                    )
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppAccountException) {
                _state.update { it.copy(accountActionBusy = false, accountActionError = error.message) }
            } catch (_: Throwable) {
                _state.update {
                    it.copy(accountActionBusy = false, accountActionError = context.getString(R.string.coffeecapp_profile_save_failed))
                }
            }
        }
    }

    fun resendPhoneVerification() {
        if (_state.value.accountActionBusy) return
        viewModelScope.launch {
            _state.update { it.copy(accountActionBusy = true, accountActionError = null) }
            try {
                repository.resendPhoneVerification()
                _state.update {
                    it.copy(accountActionBusy = false, homeMessage = CoffeecAppHomeMessage.PhoneVerificationSent)
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                _state.update { it.copy(accountActionBusy = false, accountActionError = error.message) }
            }
        }
    }

    fun verifyPhoneCode(code: String) {
        if (_state.value.accountActionBusy) return
        viewModelScope.launch {
            _state.update { it.copy(accountActionBusy = true, accountActionError = null) }
            try {
                val updated = repository.verifyPhoneCode(code)
                _state.update {
                    it.copy(
                        session = updated,
                        accountActionBusy = false,
                        homeMessage = CoffeecAppHomeMessage.PhoneVerified,
                    )
                }
            } catch (error: CancellationException) {
                throw error
            } catch (_: Throwable) {
                _state.update {
                    it.copy(
                        accountActionBusy = false,
                        accountActionError = context.getString(R.string.coffeecapp_phone_otp_invalid),
                    )
                }
            }
        }
    }

    fun changePassword(oldPassword: String, newPassword: String) {
        if (_state.value.accountActionBusy) return
        viewModelScope.launch {
            _state.update { it.copy(accountActionBusy = true, accountActionError = null) }
            try {
                repository.changePassword(oldPassword, newPassword)
                _state.update {
                    it.copy(
                        accountActionBusy = false,
                        accountActionError = null,
                        pages = it.pages.dropLast(1).ifEmpty { listOf(CoffeecAppPage.Account) },
                        homeMessage = CoffeecAppHomeMessage.PasswordChanged,
                    )
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppAccountException) {
                val message = when (error.field) {
                    "oldPassword" -> context.getString(R.string.coffeecapp_password_wrong_old)
                    else -> error.message ?: context.getString(R.string.coffeecapp_password_change_failed)
                }
                _state.update { it.copy(accountActionBusy = false, accountActionError = message) }
            } catch (_: Throwable) {
                _state.update {
                    it.copy(
                        accountActionBusy = false,
                        accountActionError = context.getString(R.string.coffeecapp_password_change_failed),
                    )
                }
            }
        }
    }

    fun deleteAccount() {
        if (_state.value.accountActionBusy) return
        viewModelScope.launch {
            _state.update { it.copy(accountActionBusy = true, accountActionError = null) }
            try {
                repository.deleteAccount()
                closeEmulator()
                closeDispenser()
                _state.update {
                    it.copy(
                        accountActionBusy = false,
                        pages = listOf(CoffeecAppPage.Login),
                        phone = "",
                        password = "",
                        loginError = null,
                        homeMessage = null,
                        emulation = CoffeecAppEmulationState(),
                    )
                }
            } catch (error: CancellationException) {
                throw error
            } catch (_: Throwable) {
                _state.update {
                    it.copy(
                        accountActionBusy = false,
                        homeMessage = CoffeecAppHomeMessage.DeleteAccountFailed,
                    )
                }
            }
        }
    }

    // --- reCAPTCHA callback ---

    fun onRecaptchaToken(token: String) {
        val action = _state.value.pendingRecaptcha ?: return
        _state.update { it.copy(pendingRecaptcha = null) }
        when (action) {
            CoffeecAppRecaptchaAction.SignUp -> executeSignUp(token)
            CoffeecAppRecaptchaAction.ResetPassword -> executeResetPassword(token)
            is CoffeecAppRecaptchaAction.ChangeEmail -> executeChangeEmail(action.email, token)
            is CoffeecAppRecaptchaAction.ChangePhone -> executeChangePhone(action.phone, token)
        }
    }

    fun dismissRecaptcha() {
        _state.update { it.copy(pendingRecaptcha = null) }
    }

    // --- Payment methods & wallet top-up ---

    fun loadPaymentSystems() {
        if (_state.value.paymentSystemsLoading) return
        val locale = if (Locale.getDefault().language.equals("it", ignoreCase = true)) "it" else "en"
        val satispay = isSatispayInstalled(context)
        viewModelScope.launch {
            _state.update { it.copy(paymentSystemsLoading = true) }
            val systems = runCatching { repository.paymentSystems(locale = locale, satispayInstalled = satispay) }
                .getOrDefault(emptyList())
            _state.update { it.copy(paymentSystems = systems, paymentSystemsLoading = false) }
        }
    }

    fun startAddCard() {
        if (_state.value.paymentBusy) return
        val existingCardIds = _state.value.session?.cards.orEmpty().map { it.id }.toSet()
        viewModelScope.launch {
            _state.update { it.copy(paymentBusy = true, paymentError = null) }
            try {
                val formUri = repository.initAddCard()
                pendingBrowserFlow = PendingBrowserFlow.AddCard(previousCardIds = existingCardIds)
                _state.update { it.copy(paymentBusy = false) }
                eventChannel.trySend(CoffeecAppEvent.OpenCustomTab(formUri))
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppPaymentException) {
                _state.update {
                    it.copy(
                        paymentBusy = false,
                        paymentError = if (error.code == CoffeecAppPaymentException.CARD_REGISTRATION_UNAVAILABLE) {
                            context.getString(R.string.coffeecapp_payments_add_card_unavailable)
                        } else {
                            error.message ?: context.getString(R.string.coffeecapp_payments_card_failed)
                        },
                    )
                }
            } catch (_: Throwable) {
                _state.update {
                    it.copy(
                        paymentBusy = false,
                        paymentError = context.getString(R.string.coffeecapp_payments_card_failed),
                    )
                }
            }
        }
    }

    fun removeCard(card: CoffeecAppCard) {
        if (_state.value.paymentBusy) return
        viewModelScope.launch {
            _state.update { it.copy(paymentBusy = true, paymentError = null) }
            try {
                repository.removeCard(card.id)
                _state.update {
                    it.copy(
                        paymentBusy = false,
                        homeMessage = CoffeecAppHomeMessage.CardRemoved,
                    )
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppPaymentException) {
                _state.update {
                    it.copy(
                        paymentBusy = false,
                        paymentError = error.message ?: context.getString(R.string.coffeecapp_payments_card_failed),
                    )
                }
            } catch (_: Throwable) {
                _state.update {
                    it.copy(
                        paymentBusy = false,
                        paymentError = context.getString(R.string.coffeecapp_payments_card_failed),
                    )
                }
            }
        }
    }

    fun rechargeWithCard(card: CoffeecAppCard, amountMilliEuros: Long) {
        if (_state.value.paymentBusy || _state.value.isUntold(CoffeecAppUnclear.Kind.TopUp)) return
        viewModelScope.launch {
            _state.update { it.copy(paymentBusy = true, paymentError = null) }
            try {
                when (val result = repository.rechargeWithCard(card.id, amountMilliEuros)) {
                    CoffeecAppRechargeResult.Completed -> {
                        _state.update {
                            it.copy(
                                paymentBusy = false,
                                homeMessage = CoffeecAppHomeMessage.TopUpCompleted,
                            )
                        }
                    }

                    is CoffeecAppRechargeResult.RequiresVerification -> {
                        pendingBrowserFlow = PendingBrowserFlow.VerifyCardRecharge(result.transactionId)
                        _state.update { it.copy(paymentBusy = false) }
                        eventChannel.trySend(CoffeecAppEvent.OpenCustomTab(result.url))
                    }
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppPaymentException) {
                _state.update {
                    it.copy(
                        paymentBusy = false,
                        paymentError = error.message ?: context.getString(R.string.coffeecapp_topup_failed),
                    )
                }
            } catch (_: CoffeecAppPaymentUnclearException) {
                // Told as [CoffeecAppUiState.unclear], for as long as it takes.
                val unclear = repository.observeUnclear().first()
                _state.update { it.copy(paymentBusy = false, unclear = unclear) }
            } catch (_: Throwable) {
                _state.update {
                    it.copy(
                        paymentBusy = false,
                        paymentError = context.getString(R.string.coffeecapp_topup_failed),
                    )
                }
            }
        }
    }

    fun openPaymentSystem(system: CoffeecAppPaymentSystem) {
        if (_state.value.isUntold(CoffeecAppUnclear.Kind.TopUp)) return
        _state.update { it.copy(paymentError = null) }
        pendingBrowserFlow = PendingBrowserFlow.ExternalPaymentSystem
        eventChannel.trySend(CoffeecAppEvent.OpenCustomTab(system.uri))
    }

    private fun completeBrowserFlow(flow: PendingBrowserFlow) {
        when (flow) {
            is PendingBrowserFlow.AddCard -> {
                viewModelScope.launch {
                    _state.update { it.copy(paymentBusy = true) }
                    val updated = runCatching { repository.refresh() }.getOrNull()
                    val added = updated != null && updated.cards.any { it.id !in flow.previousCardIds }
                    _state.update {
                        it.copy(
                            paymentBusy = false,
                            homeMessage = if (added) CoffeecAppHomeMessage.CardAdded else it.homeMessage,
                        )
                    }
                }
            }

            is PendingBrowserFlow.VerifyCardRecharge -> {
                viewModelScope.launch {
                    _state.update { it.copy(paymentBusy = true, paymentError = null) }
                    try {
                        repository.confirmCardRecharge(flow.transactionId)
                        _state.update {
                            it.copy(paymentBusy = false, homeMessage = CoffeecAppHomeMessage.TopUpCompleted)
                        }
                    } catch (error: CancellationException) {
                        throw error
                    } catch (error: CoffeecAppPaymentException) {
                        _state.update {
                            it.copy(
                                paymentBusy = false,
                                paymentError = error.message ?: context.getString(R.string.coffeecapp_topup_failed),
                            )
                        }
                    } catch (_: CoffeecAppPaymentUnclearException) {
                        val unclear = repository.observeUnclear().first()
                        _state.update { it.copy(paymentBusy = false, unclear = unclear) }
                    } catch (_: Throwable) {
                        _state.update {
                            it.copy(
                                paymentBusy = false,
                                paymentError = context.getString(R.string.coffeecapp_topup_failed),
                            )
                        }
                    }
                }
            }

            PendingBrowserFlow.ExternalPaymentSystem -> {
                refresh()
            }
        }
    }

    fun login() {
        val current = _state.value
        if (current.loginSubmitting) return
        val dialCode = DialRegions.byIso(current.phoneRegion)?.dialCode ?: DialRegions.Italy.dialCode
        val phone = normalizeCoffeecAppPhone(current.phone, dialCode)
        if (phone == null) {
            _state.update { it.copy(loginError = CoffeecAppLoginError.InvalidPhone) }
            return
        }
        if (current.password.isBlank()) {
            _state.update { it.copy(loginError = CoffeecAppLoginError.InvalidCredentials) }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(loginSubmitting = true, loginError = null) }
            try {
                val session = repository.login(phone, current.password)
                _state.update {
                    it.copy(
                        session = session,
                        loginSubmitting = false,
                        password = "",
                        loginError = null,
                        pages = listOf(CoffeecAppPage.Home),
                    )
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                _state.update { it.copy(loginSubmitting = false, loginError = coffeecAppLoginErrorFor(error)) }
            }
        }
    }

    fun logout() {
        viewModelScope.launch {
            runCatching { repository.logout() }
            closeEmulator()
            closeDispenser()
            _state.update {
                it.copy(
                    pages = listOf(CoffeecAppPage.Login),
                    phone = "",
                    password = "",
                    loginError = null,
                    homeMessage = null,
                    emulation = CoffeecAppEmulationState(),
                )
            }
        }
    }

    fun setTagInput(value: String) {
        _state.update {
            // A manual edit that no longer matches the scanned fob drops its captured ATQA/SAK.
            val keepScan = it.scannedUid != null &&
                normalizeCoffeecAppTagUid(value) == normalizeCoffeecAppTagUid(it.scannedUid)
            it.copy(
                tagInput = value,
                tagError = null,
                scannedUid = if (keepScan) it.scannedUid else null,
                scannedAtqaHex = if (keepScan) it.scannedAtqaHex else null,
                scannedSakHex = if (keepScan) it.scannedSakHex else null,
            )
        }
    }

    /** A fob read over NFC: fill the field and remember its anti-collision answers for emulation. */
    fun onTagScanned(uidHex: String, atqaHex: String?, sakHex: String?) {
        _state.update {
            it.copy(
                tagInput = uidHex,
                tagError = null,
                scannedUid = uidHex,
                scannedAtqaHex = atqaHex,
                scannedSakHex = sakHex,
            )
        }
    }

    fun linkTag() {
        val current = _state.value
        if (current.tagLinking) return
        val normalized = normalizeCoffeecAppTagUid(current.tagInput)
        if (normalized == null) {
            _state.update { it.copy(tagError = CoffeecAppTagError.Invalid) }
            return
        }
        // The fob's own ATQA/SAK, but only while the field still holds the UID that was scanned.
        val scanMatches = current.scannedUid != null &&
            normalizeCoffeecAppTagUid(current.scannedUid) == normalized
        val atqaHex = if (scanMatches) current.scannedAtqaHex else null
        val sakHex = if (scanMatches) current.scannedSakHex else null
        viewModelScope.launch {
            _state.update { it.copy(tagLinking = true, tagError = null) }
            try {
                val tag = repository.linkTag(normalized, atqaHex, sakHex)
                _state.update {
                    it.copy(
                        session = it.session?.copy(tag = tag),
                        tagLinking = false,
                        tagInput = "",
                        scannedUid = null,
                        scannedAtqaHex = null,
                        scannedSakHex = null,
                        tagError = null,
                        pages = it.pages.dropLast(1).ifEmpty { listOf(CoffeecAppPage.Home) },
                        homeMessage = CoffeecAppHomeMessage.TagLinked,
                    )
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppTagException) {
                val mapped = when (error.subCode) {
                    "ExternalIdNotExists" -> CoffeecAppTagError.Invalid
                    "ExternalIdAlreadyAssigned" -> CoffeecAppTagError.InUse
                    else -> CoffeecAppTagError.Failed
                }
                _state.update { it.copy(tagLinking = false, tagError = mapped) }
            } catch (_: Throwable) {
                _state.update { it.copy(tagLinking = false, tagError = CoffeecAppTagError.Failed) }
            }
        }
    }

    fun removeTag() {
        viewModelScope.launch {
            try {
                repository.removeTag()
                stopEmulation()
                _state.update {
                    it.copy(
                        session = it.session?.copy(tag = null),
                        homeMessage = CoffeecAppHomeMessage.TagRemoved,
                    )
                }
            } catch (error: CancellationException) {
                throw error
            } catch (_: Throwable) {
                _state.update { it.copy(homeMessage = CoffeecAppHomeMessage.TagRemoveFailed) }
            }
        }
    }

    /** @param shown The message that was closed: another one can have taken its place since. */
    fun dismissHomeMessage(shown: CoffeecAppHomeMessage) {
        _state.update { if (it.homeMessage == shown) it.copy(homeMessage = null) else it }
        CoffeecAppUnclear.Kind.entries.forEach { kind ->
            _state.value.session?.uid?.let { CoffeecAppUnclear(it, kind) }?.takeIf { it.message == shown }?.let(::told)
        }
    }

    /** From the note about an unclear payment on the machine's page to the balance. */
    fun checkBalance() {
        _state.value.session?.uid?.let { told(CoffeecAppUnclear(it, CoffeecAppUnclear.Kind.MachinePayment)) }
        back()
    }

    private fun told(unclear: CoffeecAppUnclear) {
        if (unclear !in _state.value.unclear) return
        _state.update { it.copy(unclear = it.unclear.filterNot { one -> one == unclear }) }
        viewModelScope.launch { repository.unclearTold(unclear) }
    }

    // Fallbacks for a tag linked by typing its UID, or before ATQA/SAK were captured: a 7- or
    // 10-byte UID is a double/triple-size ISO-DEP fob (ATQA 4403, SAK 20, the CoffeecApp fob's
    // own values), a 4-byte one the single-size default.
    private fun defaultAtqaForUid(uidHex: String): String =
        if (uidHex.length > 8) "4403" else "0400"

    private fun defaultSakForUid(uidHex: String): String =
        if (uidHex.length > 8) "20" else "08"

    fun startEmulation() {
        val current = _state.value
        val tag = current.session?.tag
        if (tag == null) {
            _state.update { it.copy(emulation = it.emulation.copy(error = CoffeecAppEmulationError.NoTag)) }
            return
        }
        if (!emulator.hasPermission()) {
            _state.update {
                it.copy(emulation = it.emulation.copy(error = CoffeecAppEmulationError.PermissionMissing))
            }
            return
        }
        if (!emulator.isNfcEnabled()) {
            _state.update {
                it.copy(emulation = it.emulation.copy(error = CoffeecAppEmulationError.NfcOff))
            }
            return
        }
        if (!recordSupport()) {
            _state.update {
                it.copy(emulation = it.emulation.copy(error = CoffeecAppEmulationError.Unsupported))
            }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(emulation = it.emulation.copy(starting = true, error = null)) }
            try {
                emulator.start(
                    EmulatedNfcTag(
                        uidHex = tag.uidHex,
                        atqaHex = tag.atqaHex ?: defaultAtqaForUid(tag.uidHex),
                        sakHex = tag.sakHex ?: defaultSakForUid(tag.uidHex),
                        oemFlagsHex = "81",
                    ),
                )
                _state.update {
                    it.copy(emulation = CoffeecAppEmulationState(active = true))
                }
                scheduleEmulationTimeout()
            } catch (error: CancellationException) {
                throw error
            } catch (_: Throwable) {
                _state.update {
                    it.copy(emulation = CoffeecAppEmulationState(error = CoffeecAppEmulationError.Failed))
                }
            }
        }
    }

    /** A forgotten overlay should not keep the radio busy: emulation ends on its own after a while. */
    private fun scheduleEmulationTimeout() {
        emulationTimeoutJob?.cancel()
        emulationTimeoutJob = viewModelScope.launch {
            delay(EMULATION_TIMEOUT_MILLIS)
            if (!_state.value.emulatorOpen || !_state.value.emulation.active) return@launch
            runCatching { emulator.stop() }
            _state.update { it.copy(emulation = CoffeecAppEmulationState(error = CoffeecAppEmulationError.TimedOut)) }
        }
    }

    fun stopEmulation() {
        emulationTimeoutJob?.cancel()
        emulationTimeoutJob = null
        if (!_state.value.emulation.active && !_state.value.emulation.starting) return
        viewModelScope.launch {
            runCatching { emulator.stop() }
            _state.update { it.copy(emulation = CoffeecAppEmulationState()) }
        }
    }

    fun openDispenserCode(raw: String) {
        if (paying || _state.value.isUntold(CoffeecAppUnclear.Kind.MachinePayment)) return
        val trimmed = raw.trim()
        if (trimmed.startsWith("PAGOPA|", ignoreCase = true)) {
            _state.update { it.copy(dispenser = CoffeecAppDispenserState.Error(CoffeecAppDispenserError.BillQr)) }
            return
        }
        val offline = OfflineDispenserQr.parse(trimmed)
        if (offline != null) {
            openOfflineDispenser(offline)
            return
        }
        if (trimmed.isEmpty()) {
            _state.update { it.copy(dispenser = CoffeecAppDispenserState.Error(CoffeecAppDispenserError.InvalidQr)) }
            return
        }
        if (_state.value.lowBalance) {
            _state.update { it.copy(dispenser = CoffeecAppDispenserState.Error(CoffeecAppDispenserError.LowBalance)) }
            return
        }
        pollJob?.cancel()
        dispatchJob?.cancel()
        dispatchJob = null
        openJob?.cancel()
        openJob = viewModelScope.launch {
            _state.update { it.copy(dispenser = CoffeecAppDispenserState.Opening) }
            try {
                val transaction = repository.openDispenser(trimmed)
                _state.update {
                    it.copy(
                        dispenser = CoffeecAppDispenserState.Online(
                            transactionId = transaction.id,
                            status = CoffeecAppTransactionStatus.OPEN,
                        ),
                    )
                }
                startPolling(transaction.id)
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppDispenserException) {
                val kind = when (error.subCode ?: error.code) {
                    "InvalidSticker", "VMNotExists" -> CoffeecAppDispenserError.InvalidQr
                    "StickerDisabled" -> CoffeecAppDispenserError.MachineRejected
                    else -> CoffeecAppDispenserError.MachineRejected
                }
                _state.update {
                    it.copy(dispenser = CoffeecAppDispenserState.Error(kind, error.message))
                }
            } catch (_: Throwable) {
                _state.update {
                    it.copy(dispenser = CoffeecAppDispenserState.Error(CoffeecAppDispenserError.Generic))
                }
            }
        }
    }

    /** Ends a scan before it pays; false when its payment is on its way. */
    private fun endScan(): Boolean = synchronized(scanLock) {
        if (!paying) dispatchJob?.cancel()
        !paying
    }

    fun closeDispenser() {
        if (!endScan()) return
        openJob?.cancel()
        openJob = null
        pollJob?.cancel()
        pollJob = null
        dispatchJob = null
        val current = _state.value.dispenser
        if (current is CoffeecAppDispenserState.Online) {
            viewModelScope.launch { runCatching { repository.closeDispenser(current.transactionId) } }
        }
        _state.update { it.copy(dispenser = CoffeecAppDispenserState.Idle) }
    }

    fun retryDispenser() {
        _state.update { it.copy(dispenser = CoffeecAppDispenserState.Idle) }
    }

    fun reportBluetoothPermissionNeeded() {
        _state.update {
            it.copy(dispenser = CoffeecAppDispenserState.Error(CoffeecAppDispenserError.BluetoothPermission))
        }
    }

    fun reportBluetoothDisabled() {
        _state.update {
            it.copy(dispenser = CoffeecAppDispenserState.Error(CoffeecAppDispenserError.BluetoothOff))
        }
    }

    fun requiredBluetoothPermissions(): List<String> = ble.requiredPermissions()

    fun hasBluetoothPermissions(): Boolean = ble.hasPermissions()

    fun isBluetoothEnabled(): Boolean = ble.isBluetoothEnabled()

    private fun openOfflineDispenser(qr: OfflineDispenserQr) {
        if (!endScan()) return
        openJob?.cancel()
        openJob = null
        pollJob?.cancel()
        pollJob = null
        dispatchJob = null
        if (!ble.hasPermissions()) {
            reportBluetoothPermissionNeeded()
            return
        }
        if (!ble.isBluetoothEnabled()) {
            reportBluetoothDisabled()
            return
        }
        if (_state.value.lowBalance) {
            _state.update { it.copy(dispenser = CoffeecAppDispenserState.Error(CoffeecAppDispenserError.LowBalance)) }
            return
        }
        // Not the view model's scope: a payment on its way outlives the app's window as well.
        dispatchJob = appScope.launch {
            val scan = coroutineContext.job
            // An earlier scan can take its time to end, and must not pass for this one's payment.
            var mine = false
            // Nor may it write over the next one's page.
            fun show(change: (CoffeecAppUiState) -> CoffeecAppUiState) = _state.update { if (scan.isActive) change(it) else it }
            show {
                it.copy(dispenser = CoffeecAppDispenserState.Offline(qr, OfflineDispensePhase.SCANNING))
            }
            try {
                repository.offlineDispense(qr) { phase ->
                    if (phase == OfflineDispensePhase.RECORDING_TRANSACTION) {
                        synchronized(scanLock) {
                            // Left in this very moment: nothing goes out.
                            scan.ensureActive()
                            paying = true
                            mine = true
                        }
                    }
                    show {
                        val dispenser = it.dispenser
                        if (dispenser is CoffeecAppDispenserState.Offline) {
                            it.copy(dispenser = dispenser.copy(phase = phase, done = phase == OfflineDispensePhase.DONE))
                        } else it
                    }
                }
                refresh()
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppBluetoothUnavailableException) {
                val kind = if (error.message?.contains("turned off", ignoreCase = true) == true) {
                    CoffeecAppDispenserError.BluetoothOff
                } else {
                    CoffeecAppDispenserError.OfflineFailed
                }
                show {
                    it.copy(dispenser = CoffeecAppDispenserState.Error(kind, error.message))
                }
            } catch (_: CoffeecAppPaymentUnclearException) {
                // Told to the account that paid, on this page or the home.
                val unclear = repository.observeUnclear().first()
                _state.update { it.copy(dispenser = CoffeecAppDispenserState.Idle, unclear = unclear) }
            } catch (error: CoffeecAppDispenserException) {
                show {
                    it.copy(dispenser = CoffeecAppDispenserState.Error(CoffeecAppDispenserError.OfflineFailed, error.message))
                }
            } catch (_: Throwable) {
                show {
                    it.copy(dispenser = CoffeecAppDispenserState.Error(CoffeecAppDispenserError.OfflineFailed))
                }
            } finally {
                if (mine) {
                    paying = false
                    // Nobody is on the machine's page: its next visit starts afresh.
                    _state.update {
                        if (it.page == CoffeecAppPage.Dispenser) it else it.copy(dispenser = CoffeecAppDispenserState.Idle)
                    }
                }
            }
        }
    }

    private fun startPolling(transactionId: String) {
        pollJob?.cancel()
        pollJob = viewModelScope.launch {
            while (isActive) {
                delay(3_000)
                if (_state.value.dispenser !is CoffeecAppDispenserState.Online) break
                val status = runCatching { repository.dispenserStatus(transactionId) }.getOrNull() ?: continue
                _state.update {
                    val dispenser = it.dispenser
                    if (dispenser is CoffeecAppDispenserState.Online) {
                        it.copy(dispenser = dispenser.copy(status = status))
                    } else it
                }
                if (status.isTerminal) break
            }
        }
    }

    override fun onCleared() {
        unwatchNfcState()
        pollJob?.cancel()
        openJob?.cancel()
        endScan()
        if (_state.value.emulation.active || _state.value.emulation.starting) {
            // viewModelScope is cancelled by now; the hardware must still be released.
            appScope.launch { emulator.stop() }
        }
        super.onCleared()
    }

    private companion object {
        /** What an ended link still leads to: what was saved, and the way to link it again. */
        val SAVED_PAGES = setOf(
            CoffeecAppPage.Home,
            CoffeecAppPage.Account,
            CoffeecAppPage.Tag,
            CoffeecAppPage.Login,
            CoffeecAppPage.SignUp,
            CoffeecAppPage.ForgotPassword,
        )
        const val EMULATION_PREFS = "coffeecapp_emulation"
        const val UNSUPPORTED_BUILD = "unsupported_build"
        const val EMULATION_TIMEOUT_MILLIS = 120_000L
    }
}
