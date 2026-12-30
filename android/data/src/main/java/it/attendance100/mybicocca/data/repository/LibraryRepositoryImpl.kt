package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.local.credentials.LibraryAccountStore
import it.attendance100.mybicocca.data.local.library.LibraryReservationDao
import it.attendance100.mybicocca.data.local.settings.LibraryPreferencesStore
import it.attendance100.mybicocca.data.mapper.library.LIBRARY_ROOT_ID
import it.attendance100.mybicocca.data.mapper.library.toAgreement
import it.attendance100.mybicocca.data.mapper.library.toConstraints
import it.attendance100.mybicocca.data.mapper.library.toDomain
import it.attendance100.mybicocca.data.mapper.library.toEntity
import it.attendance100.mybicocca.data.mapper.library.toLibrary
import it.attendance100.mybicocca.data.mapper.library.toLiveStatus
import it.attendance100.mybicocca.data.mapper.library.toSeat
import it.attendance100.mybicocca.data.mapper.library.toService
import it.attendance100.mybicocca.data.mapper.library.toWeekHours
import it.attendance100.mybicocca.data.mapper.library.toZone
import it.attendance100.mybicocca.data.network.isRefusal
import it.attendance100.mybicocca.data.network.neverReachedServer
import it.attendance100.mybicocca.data.remote.affluences.api.AffluencesApi
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesAccountAuth
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesCheckin
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesCheckinRequest
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesDeviceAuth
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesEmailTokenRequest
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesReservationRequest
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesReservationResult
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesReservationState
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesValidateReservationRequest
import it.attendance100.mybicocca.data.remote.affluences.exception.AffluencesException
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.model.library.Library
import it.attendance100.mybicocca.domain.model.library.LibraryAgreement
import it.attendance100.mybicocca.domain.model.library.LibraryBookingAnswer
import it.attendance100.mybicocca.domain.model.library.LibraryBookingConstraints
import it.attendance100.mybicocca.domain.model.library.LibraryBookingDraft
import it.attendance100.mybicocca.domain.model.library.LibraryBookingOutcome
import it.attendance100.mybicocca.domain.model.library.LibraryLiveStatus
import it.attendance100.mybicocca.domain.model.library.LibraryPendingValidation
import it.attendance100.mybicocca.domain.model.library.LibraryReservation
import it.attendance100.mybicocca.domain.model.library.LibraryReservationState
import it.attendance100.mybicocca.domain.model.library.LibrarySeat
import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import it.attendance100.mybicocca.domain.model.library.LibraryService
import it.attendance100.mybicocca.domain.model.library.LibraryServiceType
import it.attendance100.mybicocca.domain.model.library.LibraryWeekHours
import it.attendance100.mybicocca.domain.model.library.LibraryZone
import it.attendance100.mybicocca.domain.model.library.isBookableAt
import it.attendance100.mybicocca.domain.model.library.shortSeatName
import it.attendance100.mybicocca.domain.repository.LibraryEmailNotAllowedException
import it.attendance100.mybicocca.domain.repository.LibraryNoReservationsException
import it.attendance100.mybicocca.domain.repository.LibraryNotLoggedInException
import it.attendance100.mybicocca.domain.repository.LibraryPhoneRequiredException
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import it.attendance100.mybicocca.domain.repository.LibraryServiceException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Singleton
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf

private const val RESERVATION_CONFIRMED_SUCCESS = "reservation_confirmed_send"
private const val RESERVATION_PENDING_SUCCESS = "reservation_confirm_request_send"
private const val DEFAULT_APP_VERSION = "202605190"
private val CHECKIN_INTERVAL: Duration = Duration.ofDays(1)

/** How long the link in the confirmation email can be opened. */
private val CONFIRMATION_WINDOW: Duration = Duration.ofHours(2)

/**
 * Affluences-backed implementation of the library repository.
 *
 * Catalog and availability read straight from the Affluences API: the bookable libraries are
 * the children of the Bicocca root site, and status, timetable, zones, constraints, seats, and
 * agreements come from the per-site live-data, week-timetable, and reservation endpoints.
 * Reservations sync from the account "my reservations" endpoint into the Room cache the UI
 * reads. The account session — per-install device api key minted via check-in, plus the auth
 * token and e-mail of the validated address — lives in the encrypted account store. Failures
 * are recognized by the error code or HTTP status of [AffluencesException].
 */
@Singleton
class LibraryRepositoryImpl @Inject constructor(
    private val api: AffluencesApi,
    private val reservationDao: LibraryReservationDao,
    private val accountStore: LibraryAccountStore,
    private val preferencesStore: LibraryPreferencesStore,
    @ApplicationScope private val appScope: CoroutineScope,
) : LibraryRepository {

    private val defaultAppVersion: String = api.appVersion.takeIf { it.isNotBlank() } ?: DEFAULT_APP_VERSION
    private val linkedEmail = MutableStateFlow<String?>(null)
    private val linkEnded = MutableStateFlow(false)
    private val checkInMutex = Mutex()
    private val sentBookingLock = Mutex()

    /** The booking each account asked for last since the app was started. */
    private val latestBooking = ConcurrentHashMap<AccountId, LibrarySentBooking>()
    @Volatile
    private var activeAppVersion: String = defaultAppVersion
    @Volatile
    private var lastCheckinAtCache: Instant? = null

    init {
        // Each account has its own link, so switching accounts swaps the e-mail and the bookings.
        appScope.launch {
            var previous: AccountId? = null
            accountStore.activeAccountId.collect { active ->
                if (active != null) reservationDao.claimUnowned(active.value)
                showLink()
                if (previous != null && active != previous && isLoggedIn()) runCatching { refreshReservations() }
                previous = active
            }
        }
        appScope.launch {
            syncAppVersion()
            if (accountStore.apiKey() != null) {
                runDailyCheckInIfDue()
            }
        }
    }

    override suspend fun getLibraries(): List<Library> =
        withAppVersionRetry { api.sites.getChildren(LIBRARY_ROOT_ID) }
            .map { it.toLibrary() }
            .filter { it.bookable }

    override suspend fun getLibrary(libraryId: String): Library =
        withAppVersionRetry { api.sites.getSite(libraryId) }.toLibrary(liveStatus = null)

    override suspend fun getLibraryServices(libraryId: String): List<LibraryService> =
        withAppVersionRetry { api.sites.getDetails(libraryId) }.services
            .map { it.toService() }
            .filterNot { it.type == LibraryServiceType.Other && it.name.isBlank() }

    override suspend fun getLiveStatus(libraryId: String): LibraryLiveStatus =
        withAppVersionRetry { api.sites.getLiveData(libraryId) }.toLiveStatus()

    override suspend fun lastUsedLibraryId(): String? = preferencesStore.lastUsedLibraryId()

    override suspend fun recordLastUsedLibrary(libraryId: String) =
        preferencesStore.setLastUsedLibraryId(libraryId)

    override suspend fun getWeekHours(libraryId: String, weekOffset: Int): LibraryWeekHours =
        withAppVersionRetry { api.sites.getWeekTimetable(libraryId, weekOffset) }.toWeekHours()

    override suspend fun getZones(libraryId: String): List<LibraryZone> =
        withAppVersionRetry { api.reservations.getReservationInfo(libraryId) }.types.map { it.toZone() }

    override suspend fun getBookingConstraints(libraryId: String, zoneId: Int, date: LocalDate): LibraryBookingConstraints =
        withAppVersionRetry { api.reservations.getResourceTypeFilters(libraryId, zoneId, date) }.toConstraints()

    override suspend fun getAvailableSeats(
        libraryId: String,
        zoneId: Int,
        date: LocalDate,
        durationMinutes: Int,
        startTime: LocalTime?,
    ): List<LibrarySeat> =
        withAppVersionRetry {
            api.reservations.getAvailableResources(
                siteIdentifier = libraryId,
                date = date,
                resourceTypeId = zoneId,
                durationMinutes = durationMinutes,
            )
        }
            .map { it.toSeat() }
            .filter { seat -> if (startTime != null) seat.isBookableAt(startTime) else seat.slots.isNotEmpty() }

    override suspend fun getAgreements(libraryId: String): List<LibraryAgreement> =
        withAppVersionRetry { api.reservations.getAgreements(libraryId) }.map { it.toAgreement() }

    /**
     * Creates a reservation authenticated when a session exists, or anonymously otherwise so
     * first-time students can book before linking "My bookings". Authenticated bookings confirm
     * immediately; anonymous bookings await the 2-hour email confirmation link.
     *
     * The request is remembered as [sentBooking] before it goes out, and the answer with it as soon as
     * it is there. From then on that answer decides: what the account store does afterwards never
     * turns a booking into a failure, and the reservations are loaded without anyone waiting for them.
     */
    override suspend fun bookSeat(
        library: Library,
        zone: LibraryZone,
        seat: LibrarySeat,
        date: LocalDate,
        startTime: LocalTime,
        durationMinutes: Int,
        email: String,
        note: String?,
        phone: String?,
    ): LibraryBookingOutcome {
        val owner = accountStore.pinned(ServiceSlot.Active)
        val auth = owner?.let { accountAuth(it) }
        val endTime = LocalDateTime.of(date, startTime).plusMinutes(durationMinutes.toLong()).toLocalTime()
        val trimmedPhone = phone?.trim()?.takeIf { it.isNotEmpty() }
        val accountId = (owner as? ServiceSlot.Of)?.accountId
        val booking = LibrarySentBooking(
            libraryName = library.name,
            zoneName = zone.name,
            seatName = seat.shortName,
            date = date,
            startTime = startTime,
            durationMinutes = durationMinutes,
            email = email,
            linked = auth != null,
            accountId = accountId,
            sentAt = Instant.now(AppClock.clock),
        )
        accountId?.let { latestBooking[it] = booking }
        var sent = false
        var rejected: AffluencesException? = null
        val result = try {
            withAppVersionRetry {
                // The account has booked anew while the app version was renewed: this one isn't sent again.
                rejected?.let { if (accountId != null && latestBooking[accountId] !== booking) throw it }
                accountId?.let { runCatching { accountStore.setSentBooking(it, booking) } }
                currentCoroutineContext().ensureActive()
                sent = true
                try {
                    api.reservations.createReservation(
                        resourceId = seat.resourceId,
                        body = AffluencesReservationRequest(
                            email = email,
                            date = date,
                            startTime = startTime,
                            endTime = endTime,
                            personCount = 1,
                            note = note,
                            userPhone = trimmedPhone,
                        ),
                        auth = auth,
                    )
                } catch (cause: AffluencesException) {
                    rejected = cause
                    // Nothing was booked, also if the app is closed before the version is renewed.
                    if (cause.isRefusal()) {
                        sent = false
                        forgetSentBooking(booking)
                    }
                    throw cause
                }
            }
        } catch (cause: Exception) {
            val refusal = (cause as? AffluencesException)?.takeIf { it.isRefusal() }
            val notBooked = !sent || refusal != null || cause.neverReachedServer()
            if (notBooked) forgetSentBooking(booking)
            currentCoroutineContext().ensureActive()
            when {
                // Affluences may have kept the seat before the answer was lost.
                !notBooked -> return LibraryBookingOutcome.Unclear(booking, cause)
                refusal?.errorCode == AffluencesException.PHONE_REQUIRED -> throw LibraryPhoneRequiredException()
                refusal?.errorCode == AffluencesException.EMAIL_REQUIREMENTS_DO_NOT_MATCH ->
                    throw LibraryEmailNotAllowedException(email, refusal.serverMessage)
                auth != null && refusal != null && refusal.isSessionExpired() && linkHasEnded(owner, auth) ->
                    throw LibraryNotLoggedInException()
                else -> throw cause
            }
        }
        val outcome = result.toOutcome(booking)
        rememberAnswer(outcome)
        runCatching { preferencesStore.setLastUsedLibraryId(library.id) }

        // TODO(live-test): Report Live Test #3 — verify whether an unauthenticated POST /reserve/{id}
        // can ever return auth_token; persist the session defensively if present alongside an apiKey.
        val returnedAuthToken = result.authToken?.trim()?.takeIf { it.isNotEmpty() }
        if (auth == null && returnedAuthToken != null) {
            runCatching {
                if (owner != null && accountStore.apiKey() != null) {
                    accountStore.setSession(email, returnedAuthToken, owner)
                    showLink()
                }
            }
        }
        // The student may have switched to another account by then.
        if (owner is ServiceSlot.Of) appScope.launch { runCatching { refreshReservations(owner) } }
        return outcome
    }

    /**
     * What Affluences answered to [booking]. Only the words it is known to use count, and without
     * one the flag that asks for a confirmation or, for a linked account, the booking's id: any other
     * word is unclear.
     */
    // TODO(live-test): Report Live Test #1 — verify exact user_validation / success / token fields
    // returned by an anonymous POST /reserve/{id}.
    private fun AffluencesReservationResult.toOutcome(booking: LibrarySentBooking): LibraryBookingOutcome {
        val writtenTo = email?.trim()?.takeIf { it.isNotEmpty() } ?: booking.email
        val awaitsConfirmation = when (success) {
            RESERVATION_PENDING_SUCCESS -> true
            RESERVATION_CONFIRMED_SUCCESS, null -> userValidation == true
            else -> false
        }
        val confirmed = success == RESERVATION_CONFIRMED_SUCCESS ||
            (success == null && booking.linked && reservationId != null)
        return when {
            awaitsConfirmation -> LibraryBookingOutcome.AwaitingEmailConfirmation(
                booking = booking.copy(
                    email = writtenTo,
                    answer = LibraryBookingAnswer.AwaitingEmailConfirmation,
                    confirmBy = Instant.now(AppClock.clock).plus(CONFIRMATION_WINDOW),
                ),
                reservationId = reservationId?.toString(),
                cancellationToken = cancellationToken,
            )
            confirmed -> LibraryBookingOutcome.Confirmed(
                booking = booking.copy(answer = LibraryBookingAnswer.Confirmed),
                reservationId = reservationId?.toString(),
                reservationToken = reservationToken,
                cancellationToken = cancellationToken,
            )
            else -> LibraryBookingOutcome.Unclear(booking.copy(email = writtenTo))
        }
    }

    /** Kept with the booking until the student has seen it, also if they have left meanwhile. */
    private suspend fun rememberAnswer(outcome: LibraryBookingOutcome) {
        val accountId = outcome.booking.accountId ?: return
        if (outcome is LibraryBookingOutcome.Unclear) return
        withContext(NonCancellable) {
            runCatching {
                sentBookingLock.withLock {
                    val remembered = accountStore.sentBooking(accountId)
                    // One the account has made since is told rather than this one.
                    if (remembered == null || remembered.isSameRequestAs(outcome.booking)) {
                        accountStore.setSentBooking(accountId, outcome.booking)
                    }
                }
            }
        }
    }

    /** Also when the student has left meanwhile: nothing was booked, or the seat is in the list. */
    private suspend fun forgetSentBooking(booking: LibrarySentBooking) =
        withContext(NonCancellable) { runCatching { forgetSentBookingIf(booking) { it.isSameRequestAs(booking) } } }

    private suspend fun forgetSentBookingIf(booking: LibrarySentBooking, over: (LibrarySentBooking) -> Boolean) {
        val accountId = booking.accountId ?: return
        sentBookingLock.withLock {
            if (accountStore.sentBooking(accountId)?.let(over) == true) accountStore.clearSentBooking(accountId)
        }
    }

    override suspend fun sentBooking(): LibrarySentBooking? =
        accountStore.activeAccountId.first()?.let { accountStore.sentBooking(it) }

    override suspend fun clearSentBooking(booking: LibrarySentBooking) {
        forgetSentBookingIf(booking) { booking.tellsAllOf(it) }
    }

    override fun observeLinkedEmail(): Flow<String?> = linkedEmail.asStateFlow()

    override fun observeLinkEnded(): Flow<Boolean> = linkEnded.asStateFlow()

    /** Shows the active account's link, or that it has none or an ended one. */
    private suspend fun showLink() {
        linkEnded.value = accountStore.hasEnded()
        linkedEmail.value = accountStore.email()
    }

    override suspend fun isLoggedIn(): Boolean =
        accountStore.authToken() != null && accountStore.email() != null

    override suspend fun requestEmailValidation(email: String, slot: ServiceSlot): String {
        val apiKey = ensureApiKey()
        val request = try {
            withAppVersionRetry {
                api.account.requestEmailValidation(AffluencesEmailTokenRequest(email), AffluencesDeviceAuth(apiKey))
            }
        } catch (cause: AffluencesException) {
            if (cause.errorCode == AffluencesException.NOT_FOUND) throw LibraryNoReservationsException(email)
            throw LibraryServiceException(cause.statusCode, cause)
        }
        val uuid = request.requestUuid ?: error("Missing request_uuid from validation request")
        accountStore.setPendingValidation(
            LibraryPendingValidation(
                email = email,
                requestUuid = uuid,
                createdAt = Instant.now(AppClock.clock),
            ),
            slot,
        )
        return uuid
    }

    /**
     * Polls the validation request; the does_not_exist answer the server gives until the user
     * opens the e-mailed link maps to a pending `false`. Once a token arrives, the session is
     * stored and the reservation cache syncs.
     */
    override suspend fun confirmEmailValidation(email: String, requestUuid: String, slot: ServiceSlot): Boolean {
        val owner = accountStore.pinned(slot) ?: throw LibraryNotLoggedInException()
        val apiKey = ensureApiKey()
        val token = try {
            withAppVersionRetry {
                api.account.pollEmailValidation(requestUuid, AffluencesDeviceAuth(apiKey))
            }.authToken
        } catch (cause: Exception) {
            when {
                cause.isNotValidatedYet() -> return false
                cause is AffluencesException -> throw LibraryServiceException(cause.statusCode, cause)
                else -> throw cause
            }
        }
        if (token.isNullOrBlank()) return false
        accountStore.setSession(email, token, owner)
        accountStore.clearPendingValidation(owner)
        if (accountStore.isShown(owner)) {
            showLink()
            refreshReservations()
        }
        return true
    }

    override suspend fun adoptStagedSignIn(accountId: AccountId) {
        accountStore.adoptStaged(accountId)
        if (accountStore.activeAccountId.first() == accountId) {
            showLink()
            if (isLoggedIn()) runCatching { refreshReservations() }
        }
    }

    override suspend fun discardStagedSignIn() = accountStore.clearStaged()

    override suspend fun logout() {
        val owner = accountStore.pinned(ServiceSlot.Active) as? ServiceSlot.Of ?: return
        accountStore.clearSession(owner)
        accountStore.clearPendingValidation(owner)
        accountStore.clearBookingDraft(owner)
        reservationDao.clear(owner.accountId.value)
        showLink()
    }

    override suspend fun pendingValidation(slot: ServiceSlot): LibraryPendingValidation? =
        accountStore.pendingValidation(slot)

    override suspend fun clearPendingValidation(slot: ServiceSlot) = accountStore.clearPendingValidation(slot)

    override suspend fun bookingDraft(): LibraryBookingDraft? = accountStore.bookingDraft()

    override suspend fun saveBookingDraft(draft: LibraryBookingDraft) = accountStore.setBookingDraft(draft)

    override suspend fun clearBookingDraft() = accountStore.clearBookingDraft()

    @OptIn(ExperimentalCoroutinesApi::class)
    override fun observeReservations(): Flow<List<LibraryReservation>> =
        accountStore.activeAccountId.flatMapLatest { id ->
            if (id == null) flowOf(emptyList())
            else reservationDao.observe(id.value).map { entities -> entities.map { it.toDomain() } }
        }

    /**
     * Mirrors the server's "my reservations" list into the Room cache, leaving cancelled
     * bookings out so they are neither cached nor shown. A [sentBooking] found in it is
     * forgotten. A token that Affluences turns down for good ends the link and surfaces as
     * [LibraryNotLoggedInException]; the e-mail, the bookings and the draft stay.
     */
    override suspend fun refreshReservations() {
        refreshReservations(accountStore.pinned(ServiceSlot.Active) as? ServiceSlot.Of ?: throw LibraryNotLoggedInException())
    }

    private suspend fun refreshReservations(owner: ServiceSlot.Of) {
        val auth = accountAuth(owner) ?: throw LibraryNotLoggedInException()
        val list = try {
            withAppVersionRetry { api.account.getMyReservations(auth) }
        } catch (cause: Exception) {
            if (cause.isSessionExpired() && linkHasEnded(owner, auth)) throw LibraryNotLoggedInException()
            throw cause
        }
        val (cancelled, kept) = list.results
            .partition { it.state == AffluencesReservationState.Cancelled }
        val reservations = kept.map { it.toEntity(owner.accountId) }
        reservationDao.syncWithServer(
            accountId = owner.accountId.value,
            reservations = reservations,
            cancelledIds = cancelled.map { it.reservationId },
            nowEpochSeconds = Instant.now(AppClock.clock).epochSecond,
        )
        forgetSentBookingIfListed(owner.accountId, reservations.map { it.toDomain() })
    }

    /**
     * Whether Affluences has ended the link of [owner]: its public pages answer, and it turns [auth]
     * down once more. Anything else is trouble on its side and leaves the link as it is.
     */
    private suspend fun linkHasEnded(owner: ServiceSlot, auth: AffluencesAccountAuth): Boolean {
        val publicSideAnswers = runCatching { getLibraries() }.isSuccess
        currentCoroutineContext().ensureActive()
        if (!publicSideAnswers) return false
        val refusal = runCatching { withAppVersionRetry { api.account.getMyReservations(auth) } }.exceptionOrNull()
        currentCoroutineContext().ensureActive()
        if (refusal?.isSessionExpired() != true) return false
        // Whether or not that can be saved, the student has to link the e-mail again.
        runCatching {
            accountStore.endLink(auth.authToken, owner)
            if (accountStore.isShown(owner)) showLink()
        }
        currentCoroutineContext().ensureActive()
        return true
    }

    /**
     * A seat found in the list is where the student looks for it: nothing is left to tell. Not so one
     * that still waits for its confirmation by email, as the list does not say that.
     */
    private suspend fun forgetSentBookingIfListed(accountId: AccountId, reservations: List<LibraryReservation>) {
        val booking = runCatching { accountStore.sentBooking(accountId) }.getOrNull() ?: return
        val start = booking.date.atTime(booking.startTime)
        val listed = reservations.any {
            it.start == start && it.shortSeatName() == booking.seatName &&
                it.state != LibraryReservationState.AwaitingConfirmation
        }
        if (listed) forgetSentBooking(booking)
    }

    /**
     * Cancels through the reservation's own cancellation token; a reservation already gone
     * server-side counts as cancelled. Reservations without a token are left untouched.
     */
    override suspend fun cancelReservation(reservation: LibraryReservation) {
        val token = reservation.cancellationToken ?: return
        runCatching { withAppVersionRetry { api.reservations.cancelReservation(token) } }
            .onFailure { if (!it.isReservationGone()) throw it }
        runCatching { refreshReservations() }
    }

    /**
     * Validates the presence code against the logged-in e-mail; an invalid-code answer maps to
     * `false`, and a successful validation triggers a best-effort cache re-sync.
     */
    override suspend fun verifyPresence(code: String): Boolean {
        val email = accountStore.email() ?: throw LibraryNotLoggedInException()
        return try {
            withAppVersionRetry {
                api.reservations.validateReservation(AffluencesValidateReservationRequest(validationCode = code, email = email))
            }
            runCatching { refreshReservations() }
            true
        } catch (cause: Exception) {
            if (cause.isInvalidCode()) false else throw cause
        }
    }

    /**
     * Cancels with the reservation token carried by the e-mailed cancellation link; a
     * reservation already gone server-side counts as cancelled.
     */
    override suspend fun cancelByToken(token: String) {
        runCatching { withAppVersionRetry { api.reservations.cancelReservation(token) } }
            .onFailure { if (!it.isReservationGone()) throw it }
        runCatching { refreshReservations() }
    }

    /** Returns the stored device api key, registering the device via check-in once to mint it. */
    private suspend fun ensureApiKey(): String {
        syncAppVersion()
        accountStore.apiKey()?.let { return it }
        return checkInMutex.withLock {
            accountStore.apiKey() ?: run {
                val checkin = performCheckIn(accountStore.deviceId())
                val key = checkin.apiKey ?: error("Check-in did not return an api key")
                accountStore.setApiKey(key)
                key
            }
        }
    }

    /**
     * Runs an Affluences call with the active `x-app-version` header. If Affluences rejects the
     * version code with `error_invalid_version`, runs a fallback check-in once (without replacing
     * the stored API key) and repeats [block]. After a successful call, triggers a non-blocking
     * daily check-in when due so the code rolls forward before expiring.
     */
    private suspend fun <T> withAppVersionRetry(block: suspend () -> T): T {
        val attemptedVersion = syncAppVersion()
        val result = try {
            block()
        } catch (cause: AffluencesException) {
            if (cause.errorCode != AffluencesException.INVALID_VERSION) throw cause
            if (!recoverFromInvalidVersion(attemptedVersion)) throw cause
            block()
        }
        scheduleDailyCheckInIfDue()
        return result
    }

    /**
     * Recovers from `error_invalid_version` by checking in once with a fallback code (derived
     * from `lastSeenLatestBuild`, or the built-in default if different). Keeps any stored API key
     * untouched because the linked session is bound to it as `user-identifier`.
     */
    private suspend fun recoverFromInvalidVersion(rejectedVersion: String): Boolean =
        checkInMutex.withLock {
            if (activeAppVersion != rejectedVersion) {
                api.appVersion = activeAppVersion
                return@withLock true
            }
            try {
                val fallback = versionCodeFromLatestBuild(accountStore.lastSeenLatestBuild())
                    ?.takeIf { it != rejectedVersion }
                    ?: defaultAppVersion.takeIf { it != rejectedVersion }
                    ?: return@withLock false
                performCheckIn(
                    deviceId = accountStore.deviceId(),
                    initialVersionOverride = fallback,
                )
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                return@withLock false
            }
            activeAppVersion != rejectedVersion
        }

    /** Schedules a non-blocking background check-in at most once per 24 hours. */
    private fun scheduleDailyCheckInIfDue() {
        val cached = lastCheckinAtCache
        if (cached != null && Instant.now(AppClock.clock).isBefore(cached.plus(CHECKIN_INTERVAL))) {
            return
        }
        appScope.launch {
            runDailyCheckInIfDue()
        }
    }

    /**
     * Performs a version-only check-in if at least 24 hours have passed since the last check-in.
     * Preserves the stored API key so existing `myreservations` sessions remain valid.
     */
    private suspend fun runDailyCheckInIfDue() {
        if (!checkInMutex.tryLock()) return
        try {
            if (!isCheckInDue()) return
            performCheckIn(accountStore.deviceId())
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: Exception) {
            // Background check-in is best-effort; retry on the next session or entry point.
        } finally {
            checkInMutex.unlock()
        }
    }

    private suspend fun isCheckInDue(): Boolean {
        val now = Instant.now(AppClock.clock)
        val cached = lastCheckinAtCache
        if (cached != null && now.isBefore(cached.plus(CHECKIN_INTERVAL))) return false
        val stored = accountStore.lastCheckinAt() ?: return true
        if (now.isBefore(stored.plus(CHECKIN_INTERVAL))) {
            lastCheckinAtCache = stored
            return false
        }
        return true
    }

    /**
     * Calls check-in with the active `x-app-version` code (or [initialVersionOverride] when
     * recovering from a rejected code), retries once with the code derived from the last seen
     * `latestBuild` on `error_invalid_version`, rolls the stored code forward when Affluences
     * flags the current code as outdated or expired, and records the check-in timestamp. Does
     * not overwrite a stored API key.
     */
    suspend fun performCheckIn(
        deviceId: String,
        initialVersionOverride: String? = null,
    ): AffluencesCheckin {
        val storedVersion = accountStore.appVersion()?.takeIf { it.isNotBlank() }
        var usedVersion = initialVersionOverride ?: storedVersion ?: defaultAppVersion
        activeAppVersion = usedVersion
        api.appVersion = usedVersion

        val request = AffluencesCheckinRequest(deviceId = deviceId, deviceLang = "it")
        val checkin = try {
            api.account.checkIn(request)
        } catch (cause: AffluencesException) {
            if (initialVersionOverride != null || cause.errorCode != AffluencesException.INVALID_VERSION) {
                throw cause
            }
            val fallback = versionCodeFromLatestBuild(accountStore.lastSeenLatestBuild())
                ?.takeIf { it != usedVersion }
                ?: throw cause
            usedVersion = fallback
            activeAppVersion = usedVersion
            api.appVersion = usedVersion
            api.account.checkIn(request)
        }

        val latestBuild = checkin.latestBuild?.trim()?.takeIf { it.isNotEmpty() }
        if (latestBuild != null) {
            accountStore.setLastSeenLatestBuild(latestBuild)
        }

        val rolledForward = if (checkin.buildOutdated || checkin.buildExpired) {
            versionCodeFromLatestBuild(latestBuild)?.takeIf { it != usedVersion }
        } else {
            null
        }
        val versionToPersist = rolledForward ?: usedVersion
        if (versionToPersist != storedVersion) {
            accountStore.setAppVersion(versionToPersist)
        }
        activeAppVersion = versionToPersist
        api.appVersion = versionToPersist
        val now = Instant.now(AppClock.clock)
        lastCheckinAtCache = now
        accountStore.setLastCheckinAt(now)
        return checkin
    }

    private suspend fun syncAppVersion(): String {
        val active = accountStore.appVersion()?.takeIf { it.isNotBlank() } ?: defaultAppVersion
        activeAppVersion = active
        api.appVersion = active
        return active
    }

    /** The account credentials, once the e-mail validation has stored a session token. */
    private suspend fun accountAuth(owner: ServiceSlot): AffluencesAccountAuth? {
        syncAppVersion()
        val apiKey = accountStore.apiKey() ?: return null
        val token = accountStore.authToken(owner) ?: return null
        return AffluencesAccountAuth(apiKey = apiKey, authToken = token)
    }

    /** The does_not_exist answer (HTTP 404) given until the e-mailed link is opened. */
    private fun Throwable.isNotValidatedYet(): Boolean =
        (this as? AffluencesException)?.errorCode == AffluencesException.NOT_VALIDATED_YET

    /** An expired or rejected auth token (HTTP 401 or HTTP 400 `invalid_token`). */
    private fun Throwable.isSessionExpired(): Boolean =
        this is AffluencesException && (
            statusCode == 401 ||
                errorCode == AffluencesException.MISSING_AUTH_TOKEN ||
                errorCode == AffluencesException.INVALID_TOKEN
            )

    /** A reservation that no longer exists server-side. */
    private fun Throwable.isReservationGone(): Boolean =
        this is AffluencesException && (statusCode == 404 || errorCode?.contains("not_found") == true)

    /** A rejected presence-validation code. */
    private fun Throwable.isInvalidCode(): Boolean =
        (this as? AffluencesException)?.errorCode == AffluencesException.INVALID_VALIDATION_CODE

    internal companion object {
        /** Derives the 9-digit `x-app-version` header code from an 8-digit check-in `latestBuild`. */
        internal fun versionCodeFromLatestBuild(latestBuild: String?): String? {
            val cleaned = latestBuild?.trim().orEmpty()
            return when {
                cleaned.length == 8 && cleaned.all(Char::isDigit) -> "${cleaned}0"
                cleaned.length == 9 && cleaned.all(Char::isDigit) -> cleaned
                else -> null
            }
        }
    }
}
