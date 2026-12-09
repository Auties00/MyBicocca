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
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTag
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransactionStatus
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispensePhase
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenserQr
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppPhone
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppTagUid
import it.attendance100.mybicocca.domain.repository.CoffeecAppBluetoothUnavailableException
import it.attendance100.mybicocca.domain.repository.CoffeecAppDispenserException
import it.attendance100.mybicocca.domain.repository.CoffeecAppInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import it.attendance100.mybicocca.domain.repository.CoffeecAppTagException
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.settings.ObserveBadgeCardThemeUseCase
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import javax.inject.Inject
import it.attendance100.mybicocca.domain.model.phone.DialRegions
import it.attendance100.mybicocca.domain.model.career.newestOpenOrFirst

sealed interface CoffeecAppPage {
    data object Login : CoffeecAppPage
    data object Home : CoffeecAppPage
    data object Account : CoffeecAppPage
    /** The linked key fob: its code, and changing or removing it. */
    data object Tag : CoffeecAppPage
    data object LinkTag : CoffeecAppPage
    data object Dispenser : CoffeecAppPage
}

enum class CoffeecAppLoginError { InvalidCredentials, InvalidPhone, Generic }

/** How a failed sign-in reads to the user, the same here and in onboarding. */
internal fun coffeecAppLoginErrorFor(error: Throwable): CoffeecAppLoginError =
    if (error is CoffeecAppInvalidCredentialsException) CoffeecAppLoginError.InvalidCredentials
    else CoffeecAppLoginError.Generic

enum class CoffeecAppTagError { Invalid, InUse, Failed }

enum class CoffeecAppHomeMessage { TagLinked, TagRemoved, TagRemoveFailed }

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
enum class CoffeecAppEvent { OpenAdbSetup, EmulationUnsupported }

enum class CoffeecAppDispenserError {
    InvalidQr,
    BillQr,
    LowBalance,
    MachineRejected,
    OfflineFailed,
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
    val tagInput: String = "",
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
    /** Set by the home's QR card: the dispenser page opens straight on the camera, once. */
    val scanOnOpen: Boolean = false,
) {
    val page: CoffeecAppPage get() = pages.last()

    val lowBalance: Boolean
        get() = session?.wallet?.isBelowDispenserMinimum == true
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
                    val pages = when {
                        session == null -> listOf(CoffeecAppPage.Login)
                        current.page == CoffeecAppPage.Login && !current.loginSubmitting ->
                            listOf(CoffeecAppPage.Home)
                        else -> current.pages
                    }
                    current.copy(session = session, sessionLoading = false, pages = pages)
                }
            }
        }
        viewModelScope.launch { runCatching { repository.refresh() } }
    }

    fun onSheetOpened() {
        AdbGrantState.refreshPermission(context)
        if (_state.value.session != null) refresh()
        recordSupport()
    }

    fun onResumed() {
        // Returning from Settings or the official top-up app can change the grant or the wallet.
        if (_state.value.session != null) refresh()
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
                tagInput = "",
                tagError = null,
                tagScanning = false,
                dispenser = CoffeecAppDispenserState.Idle,
                homeMessage = null,
                emulation = it.emulation.copy(error = null),
            )
        }
    }

    /** The home's QR card: the dispenser page, with the camera already open. */
    fun openDispenserScanner() {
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
            current.session?.tag == null -> navigate(CoffeecAppPage.LinkTag)
            current.emulationUnsupported || !recordSupport() -> eventChannel.trySend(CoffeecAppEvent.EmulationUnsupported)
            !emulator.hasPermission() -> eventChannel.trySend(CoffeecAppEvent.OpenAdbSetup)
            else -> {
                _state.update { it.copy(emulatorOpen = true, emulation = CoffeecAppEmulationState()) }
                watchNfcState()
                startEmulation()
            }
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
        _state.update {
            if (it.page == page) it else it.copy(pages = it.pages + page, homeMessage = null)
        }
    }

    fun back() {
        val current = _state.value.page
        if (current == CoffeecAppPage.Dispenser) closeDispenser()
        _state.update {
            if (it.pages.size <= 1) {
                it
            } else {
                val left = it.copy(pages = it.pages.dropLast(1), homeMessage = null)
                // A code or error left on the link page would greet the next visit.
                if (current == CoffeecAppPage.LinkTag) {
                    left.copy(tagInput = "", tagError = null, tagScanning = false)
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
        _state.update { it.copy(tagInput = value, tagError = null) }
    }

    fun linkTag() {
        val current = _state.value
        if (current.tagLinking) return
        val normalized = normalizeCoffeecAppTagUid(current.tagInput)
        if (normalized == null) {
            _state.update { it.copy(tagError = CoffeecAppTagError.Invalid) }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(tagLinking = true, tagError = null) }
            try {
                val tag = repository.linkTag(normalized)
                _state.update {
                    it.copy(
                        session = it.session?.copy(tag = tag),
                        tagLinking = false,
                        tagInput = "",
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

    fun dismissHomeMessage() {
        _state.update { it.copy(homeMessage = null) }
    }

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
                emulator.start(EmulatedNfcTag(uidHex = tag.uidHex, oemFlagsHex = "81"))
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

    fun closeDispenser() {
        openJob?.cancel()
        openJob = null
        pollJob?.cancel()
        pollJob = null
        dispatchJob?.cancel()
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
        openJob?.cancel()
        openJob = null
        pollJob?.cancel()
        pollJob = null
        dispatchJob?.cancel()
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
        dispatchJob = viewModelScope.launch {
            _state.update {
                it.copy(dispenser = CoffeecAppDispenserState.Offline(qr, OfflineDispensePhase.SCANNING))
            }
            try {
                repository.offlineDispense(qr) { phase ->
                    _state.update {
                        val dispenser = it.dispenser
                        if (dispenser is CoffeecAppDispenserState.Offline) {
                            it.copy(dispenser = dispenser.copy(phase = phase, done = phase == OfflineDispensePhase.DONE))
                        } else it
                    }
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: CoffeecAppBluetoothUnavailableException) {
                val kind = if (error.message?.contains("turned off", ignoreCase = true) == true) {
                    CoffeecAppDispenserError.BluetoothOff
                } else {
                    CoffeecAppDispenserError.OfflineFailed
                }
                _state.update {
                    it.copy(dispenser = CoffeecAppDispenserState.Error(kind, error.message))
                }
            } catch (error: CoffeecAppDispenserException) {
                _state.update {
                    it.copy(dispenser = CoffeecAppDispenserState.Error(CoffeecAppDispenserError.OfflineFailed, error.message))
                }
            } catch (_: Throwable) {
                _state.update {
                    it.copy(dispenser = CoffeecAppDispenserState.Error(CoffeecAppDispenserError.OfflineFailed))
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
        dispatchJob?.cancel()
        if (_state.value.emulation.active || _state.value.emulation.starting) {
            // viewModelScope is cancelled by now; the hardware must still be released.
            appScope.launch { emulator.stop() }
        }
        super.onCleared()
    }

    private companion object {
        const val EMULATION_PREFS = "coffeecapp_emulation"
        const val UNSUPPORTED_BUILD = "unsupported_build"
        const val EMULATION_TIMEOUT_MILLIS = 120_000L
    }
}
