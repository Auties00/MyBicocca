package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.library.Library
import it.attendance100.mybicocca.domain.model.library.LibraryAgreement
import it.attendance100.mybicocca.domain.model.library.LibraryBookingConstraints
import it.attendance100.mybicocca.domain.model.library.LibraryBookingDraft
import it.attendance100.mybicocca.domain.model.library.LibraryBookingOutcome
import it.attendance100.mybicocca.domain.model.library.LibraryLiveStatus
import it.attendance100.mybicocca.domain.model.library.LibraryPendingValidation
import it.attendance100.mybicocca.domain.model.library.LibraryReservation
import it.attendance100.mybicocca.domain.model.library.LibrarySeat
import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import it.attendance100.mybicocca.domain.model.library.LibraryService
import it.attendance100.mybicocca.domain.model.library.LibraryWeekHours
import it.attendance100.mybicocca.domain.model.library.LibraryZone
import kotlinx.coroutines.flow.Flow
import java.time.LocalDate
import java.time.LocalTime
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot

/**
 * Raised when a reservations call needs a logged-in Affluences session and there is none, or the
 * stored one has expired.
 */
class LibraryNotLoggedInException : Exception("Not logged in to Affluences")

/**
 * Affluences only e-mails a sign-in link to an address that has booked at least once; any other
 * address is refused and no e-mail is sent.
 */
class LibraryNoReservationsException(val email: String) :
    Exception("No Affluences reservations for this address")

/** Affluences answered with an error the app has no specific handling for. */
class LibraryServiceException(val statusCode: Int, cause: Throwable) :
    Exception("Affluences request failed with status $statusCode", cause)

/** The selected resource requires a phone number (e.g. Biblioteca Centrale carrels). */
class LibraryPhoneRequiredException : Exception("A phone number is required for this resource")

/** The booking email does not match the domains accepted by the selected resource. */
class LibraryEmailNotAllowedException(
    val email: String,
    val serverMessage: String? = null,
) : Exception("Email domain not allowed for this resource")

/**
 * Library seat booking for the Bicocca libraries, backed by Affluences.
 *
 * Catalog and availability data (libraries, status, hours, zones, constraints, seats,
 * agreements) is volatile and network-only — never cached. Reservations are server-owned and
 * listed via the account session; Room only caches the last synced list so it still shows
 * offline. Calls that need the account session throw [LibraryNotLoggedInException] when no valid
 * session exists.
 */
interface LibraryRepository {

    /** The bookable Bicocca libraries — children of the Affluences root site that accept booking. */
    suspend fun getLibraries(): List<Library>

    /** Full site metadata (address, phone, e-mail, website, coordinates) for a single library. */
    suspend fun getLibrary(libraryId: String): Library

    /** Facilities and services published on a library's Affluences site details page. */
    suspend fun getLibraryServices(libraryId: String): List<LibraryService>

    /** A library's full live status, including the occupancy forecast ranges. */
    suspend fun getLiveStatus(libraryId: String): LibraryLiveStatus

    /** Persisted Affluences site id of the library the student last opened or booked, if any. */
    suspend fun lastUsedLibraryId(): String?

    /** Records the Affluences site id of the library the student opened or booked. */
    suspend fun recordLastUsedLibrary(libraryId: String)

    /** A library's opening hours for the week [weekOffset] weeks after the current one. */
    suspend fun getWeekHours(libraryId: String, weekOffset: Int = 0): LibraryWeekHours

    /** A library's bookable seating zones. */
    suspend fun getZones(libraryId: String): List<LibraryZone>

    /** The open days, start times, and durations a zone accepts around [date]. */
    suspend fun getBookingConstraints(libraryId: String, zoneId: Int, date: LocalDate): LibraryBookingConstraints

    /**
     * The zone's seats free on [date] for [durationMinutes]; a non-null [startTime] keeps only
     * seats bookable at exactly that time, otherwise seats with any open slot are returned.
     */
    suspend fun getAvailableSeats(
        libraryId: String,
        zoneId: Int,
        date: LocalDate,
        durationMinutes: Int,
        startTime: LocalTime?,
    ): List<LibrarySeat>

    /** The library's terms-of-use agreements to display for consent before booking. */
    suspend fun getAgreements(libraryId: String): List<LibraryAgreement>

    /**
     * Creates a booking, authenticated when a session exists or anonymously otherwise. Authenticated
     * bookings confirm immediately and re-sync the cached list; anonymous bookings await email
     * confirmation within 2 hours. Throws when Affluences turned the booking down or was never
     * reached; once the request went out, a lost or unknown answer is [LibraryBookingOutcome.Unclear].
     */
    suspend fun bookSeat(
        library: Library,
        zone: LibraryZone,
        seat: LibrarySeat,
        date: LocalDate,
        startTime: LocalTime,
        durationMinutes: Int,
        email: String,
        note: String?,
        phone: String? = null,
    ): LibraryBookingOutcome

    /** The validated e-mail, or `null` when not logged in. Hot — emits on login and logout. */
    fun observeLinkedEmail(): Flow<String?>

    /** Whether Affluences has ended the link; its e-mail and the bookings saved stay to be seen. */
    fun observeLinkEnded(): Flow<Boolean>

    /** Whether a validated e-mail and session token are stored. */
    suspend fun isLoggedIn(): Boolean

    /**
     * Registers the device if needed and asks the server to e-mail a validation link. Returns
     * the request id used to poll for completion.
     */
    suspend fun requestEmailValidation(email: String, slot: ServiceSlot = ServiceSlot.Active): String

    /**
     * Polls the validation request. Returns `true` once the user has opened the e-mailed link —
     * storing the session and syncing reservations — and `false` while still pending.
     */
    suspend fun confirmEmailValidation(
        email: String,
        requestUuid: String,
        slot: ServiceSlot = ServiceSlot.Active,
    ): Boolean

    /** Keeps the sign-in staged during setup as [accountId]'s own, replacing any it had. */
    suspend fun adoptStagedSignIn(accountId: AccountId)

    /** Forgets a sign-in staged during a setup that was abandoned. */
    suspend fun discardStagedSignIn()

    /** Clears the stored session, pending validation, booking draft, and cached reservation list. */
    suspend fun logout()

    /** Returns the persisted pending e-mail validation request, if any. */
    suspend fun pendingValidation(slot: ServiceSlot = ServiceSlot.Active): LibraryPendingValidation?

    /** Clears the persisted pending e-mail validation request. */
    suspend fun clearPendingValidation(slot: ServiceSlot = ServiceSlot.Active)

    /** Returns the persisted booking wizard draft, if any. */
    suspend fun bookingDraft(): LibraryBookingDraft?

    /** Persists the current booking wizard draft across process death. */
    suspend fun saveBookingDraft(draft: LibraryBookingDraft)

    /** Clears any persisted booking wizard draft. */
    suspend fun clearBookingDraft()

    /**
     * The active account's last booking request with the answer it got, until [clearSentBooking] or
     * until the seat is found in the account's reservations.
     */
    suspend fun sentBooking(): LibrarySentBooking?

    /**
     * Forgets [booking], a [sentBooking] the student has been told about, for the account it was made
     * with. One that account has made since stays, and so does an answer that came after the telling.
     */
    suspend fun clearSentBooking(booking: LibrarySentBooking)

    /** Streams the cached reservation list — the last server sync, kept in Room. */
    fun observeReservations(): Flow<List<LibraryReservation>>

    /**
     * Pulls the server's "my reservations" list into the Room cache. Throws
     * [LibraryNotLoggedInException] when there is no valid session, including when the stored
     * token has expired.
     */
    suspend fun refreshReservations()

    /**
     * Cancels the reservation through its own cancellation token, then re-syncs the cached list;
     * a reservation without a cancellation token is left untouched.
     */
    suspend fun cancelReservation(reservation: LibraryReservation)

    /**
     * Validates on-site presence with a code (scanned QR or typed) against the logged-in e-mail.
     * Returns `true` when accepted and `false` when the code is invalid.
     */
    suspend fun verifyPresence(code: String): Boolean

    /**
     * Cancels a booking from the reservation token in its e-mailed cancellation link (a deep
     * link the app opens), then re-syncs so the change is reflected.
     */
    suspend fun cancelByToken(token: String)
}
