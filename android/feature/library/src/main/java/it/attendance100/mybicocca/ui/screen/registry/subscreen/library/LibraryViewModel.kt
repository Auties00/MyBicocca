package it.attendance100.mybicocca.ui.screen.registry.subscreen.library

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.library.Library
import it.attendance100.mybicocca.domain.model.library.LibraryActionKind
import it.attendance100.mybicocca.domain.model.library.LibraryAgreement
import it.attendance100.mybicocca.domain.model.library.LibraryBookingConstraints
import it.attendance100.mybicocca.domain.model.library.LibraryBookingDraft
import it.attendance100.mybicocca.domain.model.library.LibraryBookingOutcome
import it.attendance100.mybicocca.domain.model.library.LibraryCampus
import it.attendance100.mybicocca.domain.model.library.LibraryCatalog
import it.attendance100.mybicocca.domain.model.library.LibraryDeepLinkAction
import it.attendance100.mybicocca.domain.model.library.LibraryLiveStatus
import it.attendance100.mybicocca.domain.model.library.LibraryReservation
import it.attendance100.mybicocca.domain.model.library.LibraryReservationState
import it.attendance100.mybicocca.domain.model.library.LibrarySeat
import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import it.attendance100.mybicocca.domain.model.library.LibraryService
import it.attendance100.mybicocca.domain.model.library.LibraryWeekHours
import it.attendance100.mybicocca.domain.model.library.LibraryWeekdayCrowding
import it.attendance100.mybicocca.domain.model.library.LibraryWeekdayCrowdingPage
import it.attendance100.mybicocca.domain.model.library.LibraryZone
import it.attendance100.mybicocca.domain.model.library.buildWeeklyCrowdingChart
import it.attendance100.mybicocca.domain.model.library.holdsAt
import it.attendance100.mybicocca.domain.model.library.isBookableAt
import it.attendance100.mybicocca.domain.model.library.isEndedAt
import it.attendance100.mybicocca.domain.model.library.libraryNow
import it.attendance100.mybicocca.domain.repository.LibraryEmailNotAllowedException
import it.attendance100.mybicocca.domain.repository.LibraryNotLoggedInException
import it.attendance100.mybicocca.domain.repository.LibraryPhoneRequiredException
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.library.BookLibrarySeatUseCase
import it.attendance100.mybicocca.domain.usecase.library.CancelLibraryBookingByTokenUseCase
import it.attendance100.mybicocca.domain.usecase.library.CancelLibraryReservationUseCase
import it.attendance100.mybicocca.domain.usecase.library.ClearLibraryBookingDraftUseCase
import it.attendance100.mybicocca.domain.usecase.library.ClearLibrarySentBookingUseCase
import it.attendance100.mybicocca.domain.usecase.library.ConfirmLibraryEmailValidationUseCase
import it.attendance100.mybicocca.domain.usecase.library.ConsumeLibraryActionUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetAvailableSeatsUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibrariesUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryAgreementsUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryBookingConstraintsUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryLiveStatusUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryPendingStateUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryServicesUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryWeekHoursUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryZonesUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetPreferredLibraryCampusUseCase
import it.attendance100.mybicocca.domain.usecase.library.LogoutLibraryUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryCrowdingHistoryUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryLinkEndedUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryLinkedEmailUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryReservationsUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObservePendingLibraryActionUseCase
import it.attendance100.mybicocca.domain.usecase.library.RecordLastUsedLibraryUseCase
import it.attendance100.mybicocca.domain.usecase.library.RefreshLibraryReservationsUseCase
import it.attendance100.mybicocca.domain.usecase.library.RequestLibraryEmailValidationUseCase
import it.attendance100.mybicocca.domain.usecase.library.SaveLibraryBookingDraftUseCase
import it.attendance100.mybicocca.domain.usecase.library.VerifyLibraryPresenceUseCase
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryAddressChooserState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryBookingsTab
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginFeedback
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginPhase
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.isBookingResult
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.resultPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.toldBooking
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.io.IOException
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import javax.inject.Inject

/**
 * Single owner of the Biblioteca modal: public library browsing, preferred-campus sorting,
 * crowding history and charts, account login (email validation with process-death persistence),
 * server-synced upcoming and past bookings (cached in Room for offline), and the seat booking
 * wizard.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class LibraryViewModel @Inject constructor(
    private val getLibraries: GetLibrariesUseCase,
    private val getLibrary: GetLibraryUseCase,
    private val getLibraryServices: GetLibraryServicesUseCase,
    private val getLiveStatus: GetLibraryLiveStatusUseCase,
    private val getWeekHours: GetLibraryWeekHoursUseCase,
    private val getZones: GetLibraryZonesUseCase,
    private val getAgreements: GetLibraryAgreementsUseCase,
    private val getConstraints: GetLibraryBookingConstraintsUseCase,
    private val getAvailableSeats: GetAvailableSeatsUseCase,
    private val bookSeat: BookLibrarySeatUseCase,
    observeReservations: ObserveLibraryReservationsUseCase,
    private val refreshReservations: RefreshLibraryReservationsUseCase,
    private val cancelReservation: CancelLibraryReservationUseCase,
    private val verifyPresenceUseCase: VerifyLibraryPresenceUseCase,
    observeLinkedEmail: ObserveLibraryLinkedEmailUseCase,
    observeLinkEnded: ObserveLibraryLinkEndedUseCase,
    private val requestEmailValidation: RequestLibraryEmailValidationUseCase,
    private val confirmEmailValidation: ConfirmLibraryEmailValidationUseCase,
    private val logout: LogoutLibraryUseCase,
    private val cancelBookingByToken: CancelLibraryBookingByTokenUseCase,
    private val observeActiveAccount: ObserveActiveAccountUseCase,
    observePendingLibraryAction: ObservePendingLibraryActionUseCase,
    consumeLibraryAction: ConsumeLibraryActionUseCase,
    private val getPendingState: GetLibraryPendingStateUseCase,
    private val saveBookingDraft: SaveLibraryBookingDraftUseCase,
    private val clearBookingDraft: ClearLibraryBookingDraftUseCase,
    private val getPreferredCampus: GetPreferredLibraryCampusUseCase,
    private val recordLastUsedLibrary: RecordLastUsedLibraryUseCase,
    private val observeCrowdingHistory: ObserveLibraryCrowdingHistoryUseCase,
    private val clearSentBooking: ClearLibrarySentBookingUseCase,
) : ViewModel() {

    private val _backStack = MutableStateFlow<List<LibraryPage>>(listOf(LibraryPage.Home))
    val backStack: StateFlow<List<LibraryPage>> = _backStack.asStateFlow()

    val linkedEmail: StateFlow<String?> =
        observeLinkedEmail().stateIn(viewModelScope, SharingStarted.Eagerly, null)

    /** Affluences has ended the link of [linkedEmail]: the bookings saved stay, new ones need it verified again. */
    val linkEnded: StateFlow<Boolean> =
        observeLinkEnded().stateIn(viewModelScope, SharingStarted.Eagerly, false)

    private val _preferredCampus = MutableStateFlow<LibraryCampus?>(null)
    val preferredCampus: StateFlow<LibraryCampus?> = _preferredCampus.asStateFlow()

    private val _rawLibraries = MutableStateFlow<Loadable<List<Library>>>(Loadable.NotYetLoaded)

    /** Bookable libraries ordered with [preferredCampus] first (Centrale first when null). */
    val libraries: StateFlow<Loadable<List<Library>>> =
        combine(_rawLibraries, _preferredCampus) { loadable, campus ->
            when (loadable) {
                is Loadable.Loaded -> Loadable.Loaded(LibraryCatalog.sortForCampus(loadable.value, campus))
                Loadable.NotYetLoaded -> Loadable.NotYetLoaded
            }
        }.stateIn(viewModelScope, SharingStarted.Eagerly, Loadable.NotYetLoaded)

    private val _librariesStatus = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val librariesStatus: StateFlow<SyncStatus> = _librariesStatus.asStateFlow()

    /** Active and upcoming non-cancelled bookings, earliest start first. */
    val reservations: StateFlow<Loadable<List<LibraryReservation>>> =
        observeReservations()
            .map<List<LibraryReservation>, Loadable<List<LibraryReservation>>> { list ->
                val now = LocalDateTime.now(AppClock.clock)
                Loadable.Loaded(
                    list.filter { it.state != LibraryReservationState.Cancelled && !it.isEndedAt(now) }
                        .sortedBy { it.start },
                )
            }
            .stateIn(viewModelScope, SharingStarted.Eagerly, Loadable.NotYetLoaded)

    /** Ended non-cancelled bookings ("Storico"), newest first, view-only. */
    val pastReservations: StateFlow<Loadable<List<LibraryReservation>>> =
        observeReservations()
            .map<List<LibraryReservation>, Loadable<List<LibraryReservation>>> { list ->
                val now = LocalDateTime.now(AppClock.clock)
                Loadable.Loaded(
                    list.filter { it.state != LibraryReservationState.Cancelled && it.isEndedAt(now) }
                        .sortedWith(
                            compareByDescending<LibraryReservation> { it.start }
                                .thenByDescending { it.end },
                        ),
                )
            }
            .stateIn(viewModelScope, SharingStarted.Eagerly, Loadable.NotYetLoaded)

    private val _bookingsTab = MutableStateFlow(LibraryBookingsTab.Upcoming)
    val bookingsTab: StateFlow<LibraryBookingsTab> = _bookingsTab.asStateFlow()

    /** Earliest-starting reservation that has not ended and is neither cancelled nor past. */
    val nextReservation: StateFlow<LibraryReservation?> =
        observeReservations()
            .map { list ->
                val now = LocalDateTime.now(AppClock.clock)
                list.filter {
                    it.state != LibraryReservationState.Cancelled && !it.isEndedAt(now)
                }.minByOrNull { it.start }
            }
            .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    private val _syncStatus = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val syncStatus: StateFlow<SyncStatus> = _syncStatus.asStateFlow()

    private val _cancellingId = MutableStateFlow<Int?>(null)
    val cancellingId: StateFlow<Int?> = _cancellingId.asStateFlow()

    private val _events = Channel<LibraryEvent>(Channel.BUFFERED)
    val events: Flow<LibraryEvent> = _events.receiveAsFlow()

    private val _openSheetRequests = Channel<Unit>(Channel.BUFFERED)
    val openSheetRequests: Flow<Unit> = _openSheetRequests.receiveAsFlow()

    /**
     * Pinned to the institutional (Esse3/Elearning) email — not user-editable — so bookings and
     * the account session always use the same address and therefore sync.
     */
    val institutionalEmail: StateFlow<String?> =
        observeActiveAccount().map { it?.username }
            .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    /** The linked Affluences e-mail, falling back to the institutional address. */
    val bookingEmail: StateFlow<String?> =
        combine(linkedEmail, institutionalEmail) { linked, institutional ->
            linked?.trim()?.takeIf { it.isNotEmpty() }
                ?: institutional?.trim()?.takeIf { it.isNotEmpty() }
        }.stateIn(viewModelScope, SharingStarted.Eagerly, null)

    private val _postBookingLinkEmail = MutableStateFlow<String?>(null)

    /** Target email shown on Login (prefers the booked email when linking right after a first booking). */
    val loginEmail: StateFlow<String> =
        combine(_postBookingLinkEmail, institutionalEmail) { booked, institutional ->
            booked?.trim()?.takeIf { it.isNotEmpty() }
                ?: institutional?.trim().orEmpty()
        }.stateIn(viewModelScope, SharingStarted.Eagerly, "")

    private val _loginPhase = MutableStateFlow(LibraryLoginPhase.EnterEmail)
    val loginPhase: StateFlow<LibraryLoginPhase> = _loginPhase.asStateFlow()

    private val _loginFeedback = MutableStateFlow<LibraryLoginFeedback?>(null)

    /** Transient in-content feedback shown over the login form after a verify attempt. */
    val loginFeedback: StateFlow<LibraryLoginFeedback?> = _loginFeedback.asStateFlow()

    private var requestUuid: String? = null
    private var pendingEmail: String? = null
    private var silentCheckJob: Job? = null
    private var saveDraftJob: Job? = null
    private var savingDraft = false
    private var restoring = false

    private var fetchLibrariesJob: Job? = null
    private var fetchLibrariesIncludesLive = false
    private var detailJob: Job? = null
    private val liveStatusDeferreds = mutableMapOf<String, Deferred<LibraryLiveStatus?>>()
    private val _liveStatusesByLibrary = MutableStateFlow<Map<String, LibraryLiveStatus>>(emptyMap())
    private val enrichedLibrariesById = mutableMapOf<String, Library>()

    private val _detailLibraryId = MutableStateFlow<String?>(null)

    private val _detailStatus = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val detailStatus: StateFlow<SyncStatus> = _detailStatus.asStateFlow()

    private val _liveStatus = MutableStateFlow<Loadable<LibraryLiveStatus>>(Loadable.NotYetLoaded)
    val liveStatus: StateFlow<Loadable<LibraryLiveStatus>> = _liveStatus.asStateFlow()

    private val _weekHours = MutableStateFlow<Loadable<LibraryWeekHours>>(Loadable.NotYetLoaded)
    val weekHours: StateFlow<Loadable<LibraryWeekHours>> = _weekHours.asStateFlow()

    private val _siteServices = MutableStateFlow<List<LibraryService>>(emptyList())
    val siteServices: StateFlow<List<LibraryService>> = _siteServices.asStateFlow()

    /** Cached weekday crowding history for the currently viewed library detail. */
    val crowdingHistory: StateFlow<Map<DayOfWeek, LibraryWeekdayCrowding>> =
        _detailLibraryId
            .flatMapLatest { id ->
                if (id == null) flowOf(emptyMap()) else observeCrowdingHistory(id)
            }
            .stateIn(viewModelScope, SharingStarted.Eagerly, emptyMap())

    /** Seven Monday-to-Sunday crowding chart pages for the currently viewed library detail. */
    val crowdingWeek: StateFlow<List<LibraryWeekdayCrowdingPage>> =
        combine(_liveStatus, _weekHours, crowdingHistory) { live, hours, history ->
            buildWeeklyCrowdingChart(
                today = LocalDate.now(AppClock.clock),
                nowTime = LocalTime.now(AppClock.clock),
                liveStatus = live.valueOrNull(),
                weekHours = hours.valueOrNull(),
                history = history,
            )
        }.stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())

    private val _addressChooser = MutableStateFlow<LibraryAddressChooserState?>(null)
    val addressChooser: StateFlow<LibraryAddressChooserState?> = _addressChooser.asStateFlow()

    private val _bookingLibrary = MutableStateFlow<Library?>(null)
    val bookingLibrary: StateFlow<Library?> = _bookingLibrary.asStateFlow()

    private val _zones = MutableStateFlow<Loadable<List<LibraryZone>>>(Loadable.NotYetLoaded)
    val zones: StateFlow<Loadable<List<LibraryZone>>> = _zones.asStateFlow()

    private val _zonesStatus = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val zonesStatus: StateFlow<SyncStatus> = _zonesStatus.asStateFlow()

    private val _agreements = MutableStateFlow<List<LibraryAgreement>>(emptyList())
    val agreements: StateFlow<List<LibraryAgreement>> = _agreements.asStateFlow()

    private val _selectedZone = MutableStateFlow<LibraryZone?>(null)
    val selectedZone: StateFlow<LibraryZone?> = _selectedZone.asStateFlow()

    private val _constraints = MutableStateFlow<Loadable<LibraryBookingConstraints>>(Loadable.NotYetLoaded)
    val constraints: StateFlow<Loadable<LibraryBookingConstraints>> = _constraints.asStateFlow()

    private val _constraintsStatus = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val constraintsStatus: StateFlow<SyncStatus> = _constraintsStatus.asStateFlow()

    private val _selectedDate = MutableStateFlow<LocalDate?>(null)
    val selectedDate: StateFlow<LocalDate?> = _selectedDate.asStateFlow()

    private val _selectedDuration = MutableStateFlow<Int?>(null)
    val selectedDuration: StateFlow<Int?> = _selectedDuration.asStateFlow()

    private val _seats = MutableStateFlow<Loadable<List<LibrarySeat>>>(Loadable.NotYetLoaded)
    val seats: StateFlow<Loadable<List<LibrarySeat>>> = _seats.asStateFlow()

    private val _seatsStatus = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val seatsStatus: StateFlow<SyncStatus> = _seatsStatus.asStateFlow()

    private val _selectedStartTime = MutableStateFlow<LocalTime?>(null)
    val selectedStartTime: StateFlow<LocalTime?> = _selectedStartTime.asStateFlow()

    private val _selectedSeat = MutableStateFlow<LibrarySeat?>(null)
    val selectedSeat: StateFlow<LibrarySeat?> = _selectedSeat.asStateFlow()

    private val _note = MutableStateFlow("")
    val note: StateFlow<String> = _note.asStateFlow()

    private val _phone = MutableStateFlow("")
    val phone: StateFlow<String> = _phone.asStateFlow()

    private val _phoneRequiredByServer = MutableStateFlow(false)
    val phoneRequiredByServer: StateFlow<Boolean> = _phoneRequiredByServer.asStateFlow()

    private val _consentAccepted = MutableStateFlow(false)
    val consentAccepted: StateFlow<Boolean> = _consentAccepted.asStateFlow()

    /**
     * Whether a booking request is out. Whatever becomes of the sheet, it stays so until the answer
     * is there or another account takes over.
     */
    private val _submitting = MutableStateFlow(false)
    val submitting: StateFlow<Boolean> = _submitting.asStateFlow()

    /** The booking request whose end this screen tells; one of an account left behind is not. */
    private var bookingRequest: Any? = null

    private var activeAccountId: AccountId? = null

    private val _showScanner = MutableStateFlow(false)
    val showScanner: StateFlow<Boolean> = _showScanner.asStateFlow()

    val availableStartTimes: StateFlow<List<LocalTime>> = _seats
        .map { loadable ->
            loadable.valueOrNull().orEmpty()
                .flatMap { seat -> seat.slots.filter { it.placesBookable > 0 }.map { it.start } }
                .distinct()
                .sorted()
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val seatsAtSelectedTime: List<LibrarySeat>
        get() {
            val start = _selectedStartTime.value ?: return emptyList()
            return _seats.value.valueOrNull().orEmpty().filter { it.isBookableAt(start) }
        }

    val requiresConsent: Boolean get() = _agreements.value.any { it.mandatory }
    val mandatoryAgreement: LibraryAgreement? get() = _agreements.value.firstOrNull { it.mandatory }

    init {
        viewModelScope.launch { refreshPreferredCampus() }
        fetchLibraries(fetchLiveStatuses = false)
        viewModelScope.launch { syncIfLoggedIn() }
        viewModelScope.launch {
            observeActiveAccount().map { it?.id }.distinctUntilChanged().collect { accountId ->
                val switched = activeAccountId != null
                activeAccountId = accountId
                if (switched) leaveBookingOfOtherAccount()
            }
        }
        viewModelScope.launch {
            observePendingLibraryAction().filterNotNull().collect { action ->
                consumeLibraryAction()
                _openSheetRequests.send(Unit)
                handleDeepLink(action)
            }
        }
        viewModelScope.launch {
            var previousEmail: String? = null
            observeLinkedEmail().collect { currentEmail ->
                if (previousEmail != null && currentEmail == null) {
                    val top = _backStack.value.lastOrNull()
                    if (
                        top is LibraryPage.Bookings ||
                        top is LibraryPage.Account ||
                        top is LibraryPage.ReservationDetail
                    ) {
                        _backStack.value = listOf(LibraryPage.Home)
                    }
                }
                previousEmail = currentEmail
            }
        }
    }

    /** Best-effort initial sync; signed-out state is never surfaced as an error. */
    private suspend fun syncIfLoggedIn() {
        runCatching { refreshReservations() }
            .onFailure { if (it !is LibraryNotLoggedInException) _events.send(LibraryEvent.SyncFailed(it)) }
    }

    /**
     * Entry point invoked each time the Biblioteca sheet opens: refreshes preferred campus,
     * fetches libraries together with live status for every library (reused across armchairs and
     * detail pages), tells what became of a booking the app was closed on, syncs reservations when
     * linked, and restores any interrupted booking flow.
     */
    fun onSheetOpened() {
        if (_backStack.value.size == 1) viewModelScope.launch { refreshPreferredCampus() }
        fetchLibraries(fetchLiveStatuses = true)
        viewModelScope.launch {
            // First what became of the last booking, whether or not the list can be loaded.
            val shown = showSentBooking()
            syncReservationsOnOpen()
            if (!shown) restorePendingBooking()
        }
    }

    /**
     * Opens the final page of a booking whose answer the student has not seen, or that never got one
     * because the app was closed. Returns whether it did.
     */
    private suspend fun showSentBooking(): Boolean {
        var accountId: AccountId?
        var booking: LibrarySentBooking?
        do {
            accountId = activeAccountId
            booking = runCatching { getPendingState.sentBooking() }.getOrNull()
            // Read again if another account took over meanwhile: the booking may be the other one's.
        } while (accountId != activeAccountId)
        if (booking == null) return false
        // A booking still under way, or one already told about, has its own page open.
        if (_backStack.value.any { it == LibraryPage.Confirm || it.isBookingResult }) return false
        push(booking.resultPage())
        return true
    }

    /** The student has been told what became of the booking and leaves its page. */
    private fun forgetSentBookingIfShown() {
        val booking = _backStack.value.firstNotNullOfOrNull { it.toldBooking } ?: return
        viewModelScope.launch { runCatching { clearSentBooking(booking) } }
    }

    /**
     * Another account is active now. The end of a booking made with the one before is not for this
     * student: its page goes, and what is remembered of it is told once that account is active again.
     */
    private fun leaveBookingOfOtherAccount() {
        val told = _backStack.value.firstNotNullOfOrNull { it.toldBooking }
        if (!_submitting.value && (told == null || told.accountId == activeAccountId)) return
        bookingRequest = null
        _submitting.value = false
        _backStack.value = listOf(LibraryPage.Home)
        clearBookingSession()
    }

    /** Called when the sheet opens: syncs reservations when linked without erroring if signed out. */
    fun syncReservationsOnOpen() {
        if (linkedEmail.value != null) refresh()
    }

    private suspend fun refreshPreferredCampus() {
        _preferredCampus.value = runCatching { getPreferredCampus() }.getOrNull()
    }

    // The campus is only re-read when the sheet opens, so the list never reorders under the student.
    private fun rememberLastUsed(libraryId: String) {
        viewModelScope.launch { runCatching { recordLastUsedLibrary(libraryId) } }
    }

    private fun push(page: LibraryPage) { _backStack.value = _backStack.value + page }

    private fun cutBackStackTo(target: LibraryPage) {
        val index = _backStack.value.indexOfLast { it == target }
        if (index >= 0) _backStack.value = _backStack.value.take(index + 1)
    }

    fun back() {
        if (_submitting.value) return
        if (_addressChooser.value != null) {
            _addressChooser.value = null
            return
        }
        val top = _backStack.value.lastOrNull()
        if (_backStack.value.size > 1) {
            _backStack.value = _backStack.value.dropLast(1)
            if (top is LibraryPage.Login && top.fromBooking) {
                viewModelScope.launch { runCatching { clearBookingDraft() } }
            }
            if (top is LibraryPage.LibraryDetail) {
                _addressChooser.value = null
            }
        }
    }

    /**
     * Back to Home with nothing chosen. A booking under way keeps its page and its choices, for the
     * sheet to show when it opens again and for the answer to belong to.
     */
    fun resetNavigation() {
        if (_submitting.value) return
        forgetSentBookingIfShown()
        silentCheckJob?.cancel()
        silentCheckJob = null
        saveDraftJob?.cancel()
        saveDraftJob = null
        savingDraft = false
        detailJob?.cancel()
        detailJob = null
        clearSessionLiveCache()
        _backStack.value = listOf(LibraryPage.Home)
        _bookingsTab.value = LibraryBookingsTab.Upcoming
        _addressChooser.value = null
        _showScanner.value = false
        _detailLibraryId.value = null
        _postBookingLinkEmail.value = null
        clearBookingSession()
        _liveStatus.value = Loadable.NotYetLoaded
        _weekHours.value = Loadable.NotYetLoaded
        _siteServices.value = emptyList()
        _detailStatus.value = SyncStatus.Idle
        viewModelScope.launch { runCatching { clearBookingDraft() } }
    }

    fun openLibraries() {
        when (_backStack.value.lastOrNull()) {
            LibraryPage.Libraries -> Unit
            LibraryPage.Bookings -> _backStack.value = _backStack.value.dropLast(1) + LibraryPage.Libraries
            else -> push(LibraryPage.Libraries)
        }
    }

    private fun isLinked(): Boolean = linkedEmail.value != null && !linkEnded.value

    fun openServices() = push(LibraryPage.Services)

    fun selectBookingsTab(tab: LibraryBookingsTab) {
        _bookingsTab.value = tab
    }

    fun openReservation(reservation: LibraryReservation) =
        push(LibraryPage.ReservationDetail(reservation.reservationId))

    fun openBookings() {
        if (linkedEmail.value == null) openLogin(fromBooking = false)
        else push(LibraryPage.Bookings)
    }

    fun openAccount() = push(LibraryPage.Account)

    fun openLibrary(library: Library) {
        _addressChooser.value = null
        _detailLibraryId.value = library.id
        push(LibraryPage.LibraryDetail(library.id))
        rememberLastUsed(library.id)
        loadDetail(library.id, forceRefresh = false)
    }

    fun openQrScanner() {
        _showScanner.value = true
    }

    fun dismissQrScanner() {
        _showScanner.value = false
    }

    /** Opens [LibraryPage.LibraryDetail] directly from a global search result. */
    fun openLibraryFromSearch(libraryId: String) {
        if (_submitting.value) return
        _addressChooser.value = null
        _showScanner.value = false
        _detailLibraryId.value = libraryId
        _backStack.value = listOf(LibraryPage.Home, LibraryPage.LibraryDetail(libraryId))
        rememberLastUsed(libraryId)
        loadDetail(libraryId, forceRefresh = false)
    }

    /** Opens [LibraryPage.ReservationDetail] directly from a global search result. */
    fun openReservationFromSearch(reservationId: String) {
        if (_submitting.value) return
        val id = reservationId.toIntOrNull() ?: return
        _addressChooser.value = null
        _showScanner.value = false
        val pastList = pastReservations.value.valueOrNull().orEmpty()
        _bookingsTab.value = if (pastList.any { it.reservationId == id }) {
            LibraryBookingsTab.History
        } else {
            LibraryBookingsTab.Upcoming
        }
        _backStack.value = listOf(
            LibraryPage.Home,
            LibraryPage.Bookings,
            LibraryPage.ReservationDetail(id),
        )
        syncReservationsOnOpen()
    }

    /** Opens the QR check-in presence scanner directly from a global search action. */
    fun openQrCheckInFromSearch() {
        if (_submitting.value) return
        _addressChooser.value = null
        _backStack.value = listOf(LibraryPage.Home)
        _showScanner.value = true
    }

    fun openAddressChooser(library: Library) {
        val cleanedAddress = LibraryCatalog.cleanAddress(library.address) ?: return
        _addressChooser.value = LibraryAddressChooserState(
            address = cleanedAddress,
            buildingCode = LibraryCatalog.byId(library.id)?.mapBuildingCode,
        )
    }

    fun dismissAddressChooser() {
        _addressChooser.value = null
    }

    fun finishBooking() = resetNavigation()

    /** Leaves an unclear booking for "My bookings", loaded again to show whether the seat is there. */
    fun checkBookings() {
        resetNavigation()
        openBookings()
        if (linkedEmail.value != null) refresh()
    }

    fun openLogin(fromBooking: Boolean = false) {
        silentCheckJob?.cancel()
        silentCheckJob = null
        _postBookingLinkEmail.value = null
        _loginPhase.value = LibraryLoginPhase.EnterEmail
        _loginFeedback.value = null
        requestUuid = null
        pendingEmail = null
        val target = LibraryPage.Login(fromBooking)
        push(target)
        viewModelScope.launch {
            val email = institutionalEmail.value?.trim()?.takeIf { it.isNotEmpty() }
                ?: observeActiveAccount().firstOrNull()?.username?.trim()?.takeIf { it.isNotEmpty() }
                ?: return@launch
            val pending = runCatching { getPendingState.pendingValidation() }.getOrNull() ?: return@launch
            if (
                pending.email.equals(email, ignoreCase = true) &&
                _backStack.value.lastOrNull() == target &&
                _loginPhase.value == LibraryLoginPhase.EnterEmail
            ) {
                requestUuid = pending.requestUuid
                pendingEmail = pending.email
                _loginPhase.value = LibraryLoginPhase.AwaitingClick
            }
        }
    }

    /**
     * Opens the sign-in link page right after an unlinked first booking and immediately requests
     * the link for [email]. If Affluences still answers `not_found` because the student hasn't
     * confirmed the booking email yet, the UI explains that and lets them retry.
     */
    fun startPostBookingLink(email: String) {
        // TODO(live-test): Report Live Test #1 — confirm whether POST /myreservations/token succeeds
        // immediately after an unconfirmed booking or only after the confirmation email is clicked.
        silentCheckJob?.cancel()
        silentCheckJob = null
        _postBookingLinkEmail.value = email.trim().takeIf { it.isNotEmpty() }
        _loginPhase.value = LibraryLoginPhase.EnterEmail
        _loginFeedback.value = null
        requestUuid = null
        pendingEmail = null
        push(LibraryPage.Login(fromBooking = false, afterFirstBooking = true))
        sendLoginEmail()
    }

    fun sendLoginEmail() {
        val email = (_postBookingLinkEmail.value ?: institutionalEmail.value)?.trim().orEmpty()
        if (email.isBlank()) return
        if (_loginPhase.value == LibraryLoginPhase.Sending || _loginPhase.value == LibraryLoginPhase.Verifying) return
        val previousUuid = requestUuid
        _loginPhase.value = LibraryLoginPhase.Sending
        viewModelScope.launch {
            silentCheckJob?.cancelAndJoin()
            silentCheckJob = null
            if (_loginFeedback.value == LibraryLoginFeedback.LoggedIn) return@launch
            runCatching { requestEmailValidation(email) }.fold(
                onSuccess = { uuid ->
                    requestUuid = uuid
                    pendingEmail = email
                    _loginPhase.value = LibraryLoginPhase.AwaitingClick
                    _events.send(LibraryEvent.LoginEmailSent(email))
                },
                onFailure = {
                    _loginPhase.value = if (previousUuid != null) {
                        LibraryLoginPhase.AwaitingClick
                    } else {
                        LibraryLoginPhase.EnterEmail
                    }
                    _events.send(LibraryEvent.LoginRequestFailed(it))
                },
            )
        }
    }

    fun resendLoginEmail() {
        if (_loginPhase.value != LibraryLoginPhase.AwaitingClick) return
        sendLoginEmail()
    }

    /**
     * On success the login page shows its in-content feedback panel and a reservations refresh
     * starts, so the bookings are populated on return; navigation itself waits for
     * [dismissLoginFeedback].
     */
    fun verifyLogin() {
        val email = (pendingEmail ?: _postBookingLinkEmail.value ?: institutionalEmail.value)?.trim().orEmpty()
        val uuid = requestUuid ?: return
        if (email.isBlank()) return
        if (_loginPhase.value == LibraryLoginPhase.Verifying || _loginPhase.value == LibraryLoginPhase.Sending) return
        _loginPhase.value = LibraryLoginPhase.Verifying
        viewModelScope.launch {
            silentCheckJob?.cancelAndJoin()
            silentCheckJob = null
            if (_loginFeedback.value == LibraryLoginFeedback.LoggedIn) return@launch
            runCatching { confirmEmailValidation(email, uuid) }.fold(
                onSuccess = { validated ->
                    if (validated) {
                        _loginFeedback.value = LibraryLoginFeedback.LoggedIn
                        refresh()
                    } else {
                        _loginPhase.value = LibraryLoginPhase.AwaitingClick
                        _loginFeedback.value = LibraryLoginFeedback.LinkNotOpened
                    }
                },
                onFailure = {
                    _loginPhase.value = LibraryLoginPhase.AwaitingClick
                    _events.send(LibraryEvent.LoginFailed(it))
                },
            )
        }
    }

    /**
     * Polls validation once while Login is on top in [LibraryLoginPhase.AwaitingClick].
     * On success behaves like manual verification; otherwise leaves visible state untouched.
     */
    fun checkValidationSilently() {
        if (_backStack.value.lastOrNull() !is LibraryPage.Login) return
        if (_loginPhase.value != LibraryLoginPhase.AwaitingClick) return
        if (_loginFeedback.value != null) return
        if (silentCheckJob?.isActive == true) return
        val email = (pendingEmail ?: _postBookingLinkEmail.value ?: institutionalEmail.value)?.trim().orEmpty()
        val uuid = requestUuid ?: return
        if (email.isBlank()) return
        silentCheckJob = viewModelScope.launch {
            try {
                val validated = confirmEmailValidation(email, uuid)
                if (validated && _backStack.value.lastOrNull() is LibraryPage.Login) {
                    _loginFeedback.value = LibraryLoginFeedback.LoggedIn
                    refresh()
                }
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Throwable) {
                // Silent poll never flashes spinners, panels, or error outcomes.
            } finally {
                silentCheckJob = null
            }
        }
    }

    /**
     * Called by the login page once its in-content feedback animation has played: a warning
     * reverts to the form, a success pops the login page and re-checks seat availability if the
     * login started from Confirm, or lands on Bookings after linking a first booking.
     */
    fun dismissLoginFeedback() {
        val feedback = _loginFeedback.value ?: return
        _loginFeedback.value = null
        val loginPage = _backStack.value.lastOrNull() as? LibraryPage.Login ?: return
        if (feedback == LibraryLoginFeedback.LoggedIn) {
            _postBookingLinkEmail.value = null
            if (loginPage.afterFirstBooking) {
                forgetSentBookingIfShown()
                clearBookingSession()
                _backStack.value = listOf(LibraryPage.Home, LibraryPage.Bookings)
                viewModelScope.launch { runCatching { clearBookingDraft() } }
            } else {
                _backStack.value = _backStack.value.dropLast(1)
                if (loginPage.fromBooking) {
                    viewModelScope.launch { onReturnedFromBookingLogin() }
                }
            }
        }
    }

    private suspend fun onReturnedFromBookingLogin() {
        runCatching { clearBookingDraft() }
        recheckSelectedSeat()
    }

    /**
     * Loads the free seats again while Confirm is open. If the chosen one is gone, goes back to
     * where another can be picked, says so and returns true.
     */
    private suspend fun recheckSelectedSeat(): Boolean {
        val library = _bookingLibrary.value ?: return false
        val zone = _selectedZone.value ?: return false
        val date = _selectedDate.value ?: return false
        val duration = _selectedDuration.value ?: return false
        val startTime = _selectedStartTime.value ?: return false
        val selectedSeat = _selectedSeat.value ?: return false

        _seatsStatus.value = SyncStatus.Refreshing
        runCatching {
            getAvailableSeats(library.id, zone.resourceTypeId, date, duration, startTime = null)
        }.fold(
            onSuccess = { seats ->
                if (_backStack.value.lastOrNull() != LibraryPage.Confirm) {
                    _seatsStatus.value = SyncStatus.Idle
                    return false
                }
                _seats.value = Loadable.Loaded(seats)
                _seatsStatus.value = SyncStatus.Idle
                val refreshedSeat = seats.firstOrNull {
                    it.resourceId == selectedSeat.resourceId && it.isBookableAt(startTime)
                }
                when {
                    refreshedSeat != null -> _selectedSeat.value = refreshedSeat
                    seats.any { it.isBookableAt(startTime) } -> {
                        _selectedSeat.value = null
                        cutBackStackTo(LibraryPage.Seats)
                        _events.send(LibraryEvent.SeatNoLongerAvailable)
                        return true
                    }
                    else -> {
                        _selectedSeat.value = null
                        _selectedStartTime.value = null
                        cutBackStackTo(LibraryPage.DateTime)
                        _events.send(LibraryEvent.SlotNoLongerAvailable)
                        return true
                    }
                }
            },
            onFailure = {
                _seatsStatus.value = SyncStatus.Idle
            },
        )
        return false
    }

    /**
     * Rebuilds an interrupted booking-plus-login flow after process death when the sheet opens
     * on Home while signed out and both a valid draft and pending validation are stored.
     */
    fun restorePendingBooking() {
        if (restoring) return
        if (_backStack.value != listOf(LibraryPage.Home)) return
        if (isLinked()) return
        restoring = true
        viewModelScope.launch {
            try {
                val draft = runCatching { getPendingState.bookingDraft() }.getOrNull() ?: return@launch
                val pending = runCatching { getPendingState.pendingValidation() }.getOrNull() ?: return@launch
                if (_backStack.value != listOf(LibraryPage.Home) || isLinked()) return@launch

                val libraries = getLibraries()
                _rawLibraries.value = Loadable.Loaded(mergeCachedState(libraries))
                _librariesStatus.value = SyncStatus.Idle
                val library = libraries.firstOrNull { it.id == draft.libraryId }
                    ?: return@launch failRestore()

                val (zones, agreements) = coroutineScope {
                    val zonesDeferred = async { getZones(library.id) }
                    val agreementsDeferred = async { runCatching { getAgreements(library.id) }.getOrDefault(emptyList()) }
                    zonesDeferred.await() to agreementsDeferred.await()
                }
                val zone = zones.firstOrNull { it.resourceTypeId == draft.zoneId }
                    ?: return@launch failRestore()

                val (constraints, seats) = coroutineScope {
                    val constraintsDeferred = async {
                        getConstraints(library.id, zone.resourceTypeId, LocalDate.now(AppClock.clock))
                    }
                    val seatsDeferred = async {
                        getAvailableSeats(library.id, zone.resourceTypeId, draft.date, draft.durationMinutes, startTime = null)
                    }
                    constraintsDeferred.await() to seatsDeferred.await()
                }
                val seat = seats.firstOrNull { it.resourceId == draft.seatResourceId }
                    ?: return@launch failRestore()

                if (_backStack.value != listOf(LibraryPage.Home) || isLinked()) return@launch

                _detailLibraryId.value = library.id
                _bookingLibrary.value = library
                _zones.value = Loadable.Loaded(zones)
                _zonesStatus.value = SyncStatus.Idle
                _agreements.value = agreements
                _selectedZone.value = zone
                _constraints.value = Loadable.Loaded(constraints)
                _constraintsStatus.value = SyncStatus.Idle
                _selectedDate.value = draft.date
                _selectedDuration.value = draft.durationMinutes
                _seats.value = Loadable.Loaded(seats)
                _seatsStatus.value = SyncStatus.Idle
                _selectedStartTime.value = draft.startTime
                _selectedSeat.value = seat
                _note.value = draft.note
                _phone.value = draft.phone
                _consentAccepted.value = draft.consentAccepted
                requestUuid = pending.requestUuid
                pendingEmail = pending.email
                _loginFeedback.value = null
                _loginPhase.value = LibraryLoginPhase.AwaitingClick
                _backStack.value = listOf(
                    LibraryPage.Home,
                    LibraryPage.Libraries,
                    LibraryPage.LibraryDetail(library.id),
                    LibraryPage.Zones,
                    LibraryPage.DateTime,
                    LibraryPage.Seats,
                    LibraryPage.Confirm,
                    LibraryPage.Login(fromBooking = true),
                )
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Throwable) {
                failRestore()
            } finally {
                restoring = false
            }
        }
    }

    private suspend fun failRestore() {
        // The student may have started another booking while this one was being rebuilt.
        if (_backStack.value == listOf(LibraryPage.Home)) clearBookingSession()
        runCatching { clearBookingDraft() }
    }

    fun logoutAccount() {
        viewModelScope.launch {
            runCatching { logout() }
            if (_backStack.value.lastOrNull() is LibraryPage.Account) {
                _backStack.value = listOf(LibraryPage.Home)
            }
        }
    }

    fun refresh() {
        viewModelScope.launch {
            _syncStatus.value = SyncStatus.Refreshing
            runCatching { refreshReservations() }.fold(
                onSuccess = { _syncStatus.value = SyncStatus.Idle },
                onFailure = {
                    _syncStatus.value = if (it is LibraryNotLoggedInException) SyncStatus.Idle else SyncStatus.Failed(it)
                    if (it !is LibraryNotLoggedInException) _events.send(LibraryEvent.SyncFailed(it))
                },
            )
        }
    }

    private fun fetchLibraries(fetchLiveStatuses: Boolean) {
        if (fetchLibrariesJob?.isActive == true) {
            if (fetchLibrariesIncludesLive || !fetchLiveStatuses) return
            fetchLibrariesJob?.cancel()
        }
        fetchLibrariesIncludesLive = fetchLiveStatuses
        fetchLibrariesJob = viewModelScope.launch {
            _librariesStatus.value = SyncStatus.Refreshing
            runCatching { getLibraries() }.fold(
                onSuccess = { fetched ->
                    val merged = mergeCachedState(fetched)
                    _rawLibraries.value = Loadable.Loaded(merged)
                    _librariesStatus.value = SyncStatus.Idle
                    if (fetchLiveStatuses) {
                        prefetchLiveStatuses(merged)
                    }
                },
                onFailure = { cause ->
                    if (cause is CancellationException) throw cause
                    // A failed silent refresh keeps already-loaded libraries visible.
                    _librariesStatus.value = if (_rawLibraries.value is Loadable.Loaded) {
                        SyncStatus.Idle
                    } else {
                        SyncStatus.Failed(cause)
                    }
                },
            )
        }
    }

    private fun prefetchLiveStatuses(libraries: List<Library>) {
        for (library in libraries) {
            if (currentLiveStatus(library.id) != null) continue
            if (liveStatusDeferreds[library.id]?.isActive == true) continue
            val deferred = viewModelScope.async {
                try {
                    val live = getLiveStatus(library.id)
                    cacheLiveStatus(library.id, live)
                    live
                } catch (cause: CancellationException) {
                    throw cause
                } catch (_: Throwable) {
                    null
                }
            }
            liveStatusDeferreds[library.id] = deferred
        }
    }

    /** The session's answer for a library, unless its closing or opening time has passed since. */
    private fun currentLiveStatus(libraryId: String): LibraryLiveStatus? =
        _liveStatusesByLibrary.value[libraryId]?.takeIf { it.holdsAt(libraryNow()) }

    private fun cacheLiveStatus(libraryId: String, live: LibraryLiveStatus) {
        _liveStatusesByLibrary.value = _liveStatusesByLibrary.value + (libraryId to live)
        val current = _rawLibraries.value as? Loadable.Loaded ?: return
        _rawLibraries.value = Loadable.Loaded(
            current.value.map { lib ->
                if (lib.id == libraryId) lib.copy(liveStatus = live) else lib
            },
        )
    }

    private fun mergeLibraryDetails(libraryId: String, detail: Library) {
        if (detail.id != libraryId) return
        enrichedLibrariesById[libraryId] = detail
        val current = _rawLibraries.value as? Loadable.Loaded ?: return
        _rawLibraries.value = Loadable.Loaded(
            current.value.map { existing ->
                if (existing.id != libraryId) existing else applyEnrichedDetails(existing, detail)
            },
        )
    }

    private fun mergeCachedState(fetched: List<Library>): List<Library> {
        return fetched.map { lib ->
            val withDetails = enrichedLibrariesById[lib.id]?.let { applyEnrichedDetails(lib, it) } ?: lib
            currentLiveStatus(lib.id)?.let { withDetails.copy(liveStatus = it) } ?: withDetails
        }
    }

    private fun applyEnrichedDetails(base: Library, detail: Library): Library = base.copy(
        secondaryName = detail.secondaryName?.takeIf { it.isNotBlank() } ?: base.secondaryName,
        address = detail.address?.takeIf { it.isNotBlank() } ?: base.address,
        latitude = detail.latitude ?: base.latitude,
        longitude = detail.longitude ?: base.longitude,
        pictureUrl = detail.pictureUrl?.takeIf { it.isNotBlank() } ?: base.pictureUrl,
        phone = detail.phone?.takeIf { it.isNotBlank() } ?: base.phone,
        email = detail.email?.takeIf { it.isNotBlank() } ?: base.email,
        websiteUrl = detail.websiteUrl?.takeIf { it.isNotBlank() } ?: base.websiteUrl,
    )

    private fun clearSessionLiveCache() {
        liveStatusDeferreds.values.forEach { it.cancel() }
        liveStatusDeferreds.clear()
        _liveStatusesByLibrary.value = emptyMap()
    }

    fun refreshLibraries() {
        clearSessionLiveCache()
        fetchLibraries(fetchLiveStatuses = true)
    }

    fun cancel(reservation: LibraryReservation) {
        if (_cancellingId.value != null) return
        _cancellingId.value = reservation.reservationId
        viewModelScope.launch {
            runCatching { cancelReservation(reservation) }.fold(
                onSuccess = { _events.send(LibraryEvent.ReservationCancelled) },
                onFailure = { _events.send(LibraryEvent.CancelFailed(it)) },
            )
            _cancellingId.value = null
        }
    }

    fun verifyPresence(code: String) {
        val trimmed = code.trim()
        if (trimmed.isBlank()) return
        viewModelScope.launch {
            runCatching { verifyPresenceUseCase(trimmed) }.fold(
                onSuccess = { ok -> _events.send(if (ok) LibraryEvent.PresenceVerified else LibraryEvent.PresenceInvalidCode) },
                onFailure = { _events.send(LibraryEvent.PresenceFailed(it)) },
            )
        }
    }

    fun handleDeepLink(action: LibraryDeepLinkAction) {
        viewModelScope.launch {
            when (action.kind) {
                LibraryActionKind.Cancel -> runCatching { cancelBookingByToken(action.reservationToken) }.fold(
                    onSuccess = { _events.send(LibraryEvent.ReservationCancelled) },
                    onFailure = { _events.send(LibraryEvent.CancelFailed(it)) },
                )
            }
        }
    }

    fun retryDetail() {
        currentDetailLibraryId()?.let { loadDetail(it, forceRefresh = true) }
    }

    private fun currentDetailLibraryId(): String? =
        (_backStack.value.lastOrNull { it is LibraryPage.LibraryDetail } as? LibraryPage.LibraryDetail)?.libraryId

    private fun loadDetail(libraryId: String, forceRefresh: Boolean) {
        detailJob?.cancel()
        detailJob = viewModelScope.launch {
            _detailStatus.value = SyncStatus.Refreshing
            val cachedLive = if (forceRefresh) null else currentLiveStatus(libraryId)
            _liveStatus.value = if (cachedLive != null) Loadable.Loaded(cachedLive) else Loadable.NotYetLoaded
            _weekHours.value = Loadable.NotYetLoaded
            _siteServices.value = emptyList()

            try {
                coroutineScope {
                    val liveDeferred = async {
                        if (cachedLive != null) return@async cachedLive
                        if (!forceRefresh) {
                            liveStatusDeferreds[libraryId]?.await()
                                ?.takeIf { it.holdsAt(libraryNow()) }
                                ?.let { return@async it }
                        }
                        val fresh = getLiveStatus(libraryId)
                        cacheLiveStatus(libraryId, fresh)
                        fresh
                    }
                    val hoursDeferred = async { getWeekHours(libraryId) }
                    val servicesDeferred = async {
                        runCatching { getLibraryServices(libraryId) }.getOrDefault(emptyList())
                    }
                    val siteDeferred = async {
                        runCatching { getLibrary(libraryId) }.getOrNull()
                    }

                    val live = liveDeferred.await()
                    _liveStatus.value = Loadable.Loaded(live)
                    val hours = hoursDeferred.await()
                    _weekHours.value = Loadable.Loaded(hours)
                    _siteServices.value = servicesDeferred.await()
                    siteDeferred.await()?.let { mergeLibraryDetails(libraryId, it) }
                    _detailStatus.value = SyncStatus.Idle
                }
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Throwable) {
                _detailStatus.value = SyncStatus.Failed(cause)
            }
        }
    }

    fun startBooking(library: Library) {
        if (_submitting.value) return
        clearBookingSession()
        _bookingLibrary.value = library
        push(LibraryPage.Zones)
        loadZones(library.id)
        viewModelScope.launch { prefillFromAccount() }
    }

    fun retryZones() { _bookingLibrary.value?.let { loadZones(it.id) } }

    private fun loadZones(libraryId: String) {
        viewModelScope.launch {
            _zonesStatus.value = SyncStatus.Refreshing
            runCatching {
                coroutineScope {
                    val zonesDeferred = async { getZones(libraryId) }
                    val agreementsDeferred = async { runCatching { getAgreements(libraryId) }.getOrDefault(emptyList()) }
                    zonesDeferred.await() to agreementsDeferred.await()
                }
            }.fold(
                onSuccess = { (zones, agreements) ->
                    _zones.value = Loadable.Loaded(zones)
                    _agreements.value = agreements
                    _zonesStatus.value = SyncStatus.Idle
                },
                onFailure = { _zonesStatus.value = SyncStatus.Failed(it) },
            )
        }
    }

    fun selectZone(zone: LibraryZone) {
        _selectedZone.value = zone
        _selectedDate.value = null
        _selectedDuration.value = null
        _selectedStartTime.value = null
        _selectedSeat.value = null
        _phoneRequiredByServer.value = false
        _seats.value = Loadable.NotYetLoaded
        push(LibraryPage.DateTime)
        loadConstraints(zone)
    }

    fun retryConstraints() { _selectedZone.value?.let(::loadConstraints) }

    private fun loadConstraints(zone: LibraryZone) {
        val library = _bookingLibrary.value ?: return
        viewModelScope.launch {
            _constraintsStatus.value = SyncStatus.Refreshing
            runCatching { getConstraints(library.id, zone.resourceTypeId, LocalDate.now(AppClock.clock)) }.fold(
                onSuccess = { constraints ->
                    _constraints.value = Loadable.Loaded(constraints)
                    _constraintsStatus.value = SyncStatus.Idle
                    if (_selectedDuration.value == null) _selectedDuration.value = constraints.durationsMinutes.firstOrNull()
                    if (_selectedDate.value == null) constraints.openDays.firstOrNull()?.let { _selectedDate.value = it }
                    maybeLoadSeats()
                },
                onFailure = { _constraintsStatus.value = SyncStatus.Failed(it) },
            )
        }
    }

    fun selectDate(date: LocalDate) {
        if (_selectedDate.value == date) return
        _selectedDate.value = date
        _selectedStartTime.value = null
        _selectedSeat.value = null
        maybeLoadSeats()
    }

    fun selectDuration(minutes: Int) {
        if (_selectedDuration.value == minutes) return
        _selectedDuration.value = minutes
        _selectedStartTime.value = null
        _selectedSeat.value = null
        maybeLoadSeats()
    }

    fun selectStartTime(time: LocalTime) {
        _selectedStartTime.value = time
        _selectedSeat.value = null
    }

    fun retrySeats() = maybeLoadSeats()

    private fun maybeLoadSeats() {
        val library = _bookingLibrary.value ?: return
        val zone = _selectedZone.value ?: return
        val date = _selectedDate.value ?: return
        val duration = _selectedDuration.value ?: return
        _seats.value = Loadable.NotYetLoaded
        _seatsStatus.value = SyncStatus.Refreshing
        viewModelScope.launch {
            runCatching {
                getAvailableSeats(library.id, zone.resourceTypeId, date, duration, startTime = null)
            }.fold(
                onSuccess = { seats ->
                    if (_selectedDate.value == date && _selectedDuration.value == duration) {
                        _seats.value = Loadable.Loaded(seats)
                        _seatsStatus.value = SyncStatus.Idle
                        val start = _selectedStartTime.value
                        if (start != null && seats.none { it.isBookableAt(start) }) _selectedStartTime.value = null
                    }
                },
                onFailure = {
                    if (_selectedDate.value == date && _selectedDuration.value == duration) {
                        _seatsStatus.value = SyncStatus.Failed(it)
                    }
                },
            )
        }
    }

    fun goToSeats() { if (_selectedStartTime.value != null) push(LibraryPage.Seats) }

    fun selectSeat(seat: LibrarySeat) {
        _selectedSeat.value = seat
        _phoneRequiredByServer.value = false
        push(LibraryPage.Confirm)
    }

    fun autoSelectSeat() { seatsAtSelectedTime.firstOrNull()?.let(::selectSeat) }

    fun setNote(value: String) { _note.value = value }
    fun setPhone(value: String) { _phone.value = value }
    fun setConsent(value: Boolean) { _consentAccepted.value = value }

    fun submit() {
        if (_submitting.value) return
        // The page that tells how a booking ended slides in over a button that can still be tapped.
        if (_backStack.value.lastOrNull() != LibraryPage.Confirm) return
        val library = _bookingLibrary.value ?: return
        val zone = _selectedZone.value ?: return
        val seat = _selectedSeat.value ?: return
        val date = _selectedDate.value ?: return
        val startTime = _selectedStartTime.value ?: return
        val duration = _selectedDuration.value ?: return
        val email = bookingEmail.value?.trim().orEmpty()
        if (email.isBlank()) return

        if (seat.noteRequired && _note.value.isBlank()) return
        val needsPhone = seat.phoneRequired || _phoneRequiredByServer.value
        if (needsPhone && _phone.value.isBlank()) return
        if (requiresConsent && !_consentAccepted.value) return

        val request = Any()
        bookingRequest = request
        _submitting.value = true
        viewModelScope.launch {
            try {
                val result = runCatching {
                    bookSeat(
                        library = library,
                        zone = zone,
                        seat = seat,
                        date = date,
                        startTime = startTime,
                        durationMinutes = duration,
                        email = email,
                        note = _note.value.trim().takeIf { it.isNotBlank() },
                        phone = _phone.value.trim().takeIf { it.isNotBlank() },
                    )
                }
                // Not the active account's any more: see leaveBookingOfOtherAccount.
                if (bookingRequest !== request) return@launch
                result.fold(
                    onSuccess = { outcome ->
                        runCatching { clearBookingDraft() }
                        if (bookingRequest !== request) return@launch
                        rememberLastUsed(library.id)
                        if (outcome is LibraryBookingOutcome.Unclear) outcome.cause?.let { Telemetry.handled(it) }
                        push(outcome.booking.resultPage())
                    },
                    onFailure = { cause ->
                        if (cause is CancellationException) throw cause
                        when (cause) {
                            is LibraryNotLoggedInException ->
                                saveDraftAndOpenLogin(library, zone, seat, date, startTime, duration)
                            is LibraryPhoneRequiredException -> {
                                _phoneRequiredByServer.value = true
                                _events.send(LibraryEvent.BookingFailed(cause))
                            }
                            is LibraryEmailNotAllowedException ->
                                _events.send(LibraryEvent.BookingFailed(cause))
                            // Affluences was not reached, so it cannot say which seats are free either.
                            is IOException -> _events.send(LibraryEvent.BookingFailed(cause))
                            else -> if (!recheckSelectedSeat()) _events.send(LibraryEvent.BookingFailed(cause))
                        }
                    },
                )
            } finally {
                if (bookingRequest === request) _submitting.value = false
            }
        }
    }

    private fun saveDraftAndOpenLogin(
        library: Library,
        zone: LibraryZone,
        seat: LibrarySeat,
        date: LocalDate,
        startTime: LocalTime,
        duration: Int,
    ) {
        if (savingDraft) return
        savingDraft = true
        val draft = LibraryBookingDraft(
            libraryId = library.id,
            zoneId = zone.resourceTypeId,
            date = date,
            durationMinutes = duration,
            startTime = startTime,
            seatResourceId = seat.resourceId,
            note = _note.value,
            consentAccepted = _consentAccepted.value,
            savedAt = Instant.now(AppClock.clock),
            phone = _phone.value,
        )
        saveDraftJob = viewModelScope.launch {
            try {
                runCatching { saveBookingDraft(draft) }
                if (_backStack.value.lastOrNull() == LibraryPage.Confirm) {
                    openLogin(fromBooking = true)
                }
            } finally {
                savingDraft = false
                saveDraftJob = null
            }
        }
    }

    private suspend fun prefillFromAccount() {
        val account = observeActiveAccount().firstOrNull() ?: return
        if (_note.value.isBlank()) account.displayName.trim().takeIf { it.isNotEmpty() }?.let { _note.value = it }
    }

    private fun clearBookingSession() {
        _bookingLibrary.value = null
        _zones.value = Loadable.NotYetLoaded
        _zonesStatus.value = SyncStatus.Idle
        _agreements.value = emptyList()
        _selectedZone.value = null
        _constraints.value = Loadable.NotYetLoaded
        _constraintsStatus.value = SyncStatus.Idle
        _selectedDate.value = null
        _selectedDuration.value = null
        _seats.value = Loadable.NotYetLoaded
        _seatsStatus.value = SyncStatus.Idle
        _selectedStartTime.value = null
        _selectedSeat.value = null
        _note.value = ""
        _phone.value = ""
        _phoneRequiredByServer.value = false
        _consentAccepted.value = false
    }
}
