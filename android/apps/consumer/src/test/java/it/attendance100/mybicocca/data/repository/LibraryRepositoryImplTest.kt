package it.attendance100.mybicocca.data.repository

import com.google.common.truth.Truth.assertThat
import io.mockk.Runs
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.coVerifyOrder
import io.mockk.every
import io.mockk.just
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.local.credentials.LibraryAccountStore
import it.attendance100.mybicocca.data.local.library.LibraryReservationDao
import it.attendance100.mybicocca.data.local.library.LibraryReservationEntity
import it.attendance100.mybicocca.data.local.settings.LibraryPreferencesStore
import it.attendance100.mybicocca.data.remote.affluences.exception.AffluencesException
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesValidateReservationRequest
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesEmailTokenRequest
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesDeviceAuth
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesCheckinRequest
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesAccountAuth
import it.attendance100.mybicocca.data.remote.affluences.api.AffluencesApi
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesBookingInfo
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesCheckin
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesEmailLinkRequest
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesEmailValidation
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesMyReservation
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesMyReservations
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesReservationRequest
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesReservationResult
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesReservationState
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesReservationValidation
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesSite
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesSiteCard
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesSiteDetails
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesSiteService
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import it.attendance100.mybicocca.domain.model.library.Library
import it.attendance100.mybicocca.domain.model.library.LibraryBookingDraft
import it.attendance100.mybicocca.domain.model.library.LibraryBookingAnswer
import it.attendance100.mybicocca.domain.model.library.LibraryBookingOutcome
import it.attendance100.mybicocca.domain.model.library.LibraryCatalog
import it.attendance100.mybicocca.domain.model.library.LibraryPendingValidation
import it.attendance100.mybicocca.domain.model.library.LibraryReservation
import it.attendance100.mybicocca.domain.model.library.LibraryReservationState
import it.attendance100.mybicocca.domain.model.library.LibrarySeat
import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import it.attendance100.mybicocca.domain.model.library.LibraryServiceType
import it.attendance100.mybicocca.domain.model.library.LibraryZone
import it.attendance100.mybicocca.domain.model.library.LibraryZoneColor
import it.attendance100.mybicocca.domain.repository.LibraryEmailNotAllowedException
import it.attendance100.mybicocca.domain.repository.LibraryNoReservationsException
import it.attendance100.mybicocca.domain.repository.LibraryNotLoggedInException
import it.attendance100.mybicocca.domain.repository.LibraryPhoneRequiredException
import it.attendance100.mybicocca.domain.repository.LibraryServiceException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.SerializationException
import org.junit.After
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneOffset

/**
 * Affluences-backed library repository policy: catalog booking-flag filtering, the
 * email-validation handshake (pending vs. confirmed), the "my reservations" sync that drops
 * cancelled bookings and ends the link when its token is turned down for good, and the error-key sniffers that map
 * a gone reservation / invalid presence code to graceful outcomes.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class LibraryRepositoryImplTest {

    private val api: AffluencesApi = mockk(relaxed = true)
    private val reservationDao: LibraryReservationDao = mockk(relaxed = true)
    private val accountStore: LibraryAccountStore = mockk(relaxed = true)
    private val preferencesStore: LibraryPreferencesStore = mockk(relaxed = true)
    private val appScope: CoroutineScope = CoroutineScope(UnconfinedTestDispatcher())

    private val owner = ServiceSlot.Of(AccountId("acc"))

    private lateinit var repository: LibraryRepositoryImpl

    @Before
    fun setUp() {
        AppClock.clock = Clock.fixed(Instant.parse("2026-06-15T10:00:00Z"), ZoneOffset.UTC)
        every { accountStore.activeAccountId } returns flowOf(AccountId("acc"))
        coEvery { accountStore.pinned(ServiceSlot.Active) } returns owner
        coEvery { accountStore.isShown(any()) } returns true
        coEvery { accountStore.hasEnded(any()) } returns false
        // The note of the last booking, kept as the real store keeps it.
        var kept: LibrarySentBooking? = null
        coEvery { accountStore.setSentBooking(any(), any()) } coAnswers { kept = secondArg() }
        coEvery { accountStore.sentBooking(any()) } coAnswers { kept }
        coEvery { accountStore.clearSentBooking(any()) } coAnswers { kept = null }
        coEvery { accountStore.email() } returns null
        // No key yet and a check-in just now, so the daily check-in stays out of tests that don't
        // stub these themselves (the relaxed store would answer "" and run it before their stubs).
        coEvery { accountStore.apiKey() } returns null
        coEvery { accountStore.lastCheckinAt() } returns Instant.parse("2026-06-15T10:00:00Z")
        repository = LibraryRepositoryImpl(api, reservationDao, accountStore, preferencesStore, appScope)
    }

    @After
    fun tearDown() {
        AppClock.clock = Clock.systemDefaultZone()
    }

    @Test
    fun `getLibraries keeps only bookable children`() = runTest {
        val bookable = AffluencesSiteCard(id = "a", slug = "lib-a", primaryName = "Biblioteca A")
        val notBookable = AffluencesSiteCard(
            id = "b",
            slug = "lib-b",
            primaryName = "Biblioteca B",
            booking = AffluencesBookingInfo(hasBooking = false),
        )
        coEvery { api.sites.getChildren(any()) } returns listOf(bookable, notBookable)

        val libraries = repository.getLibraries()

        assertThat(libraries).hasSize(1)
        assertThat(libraries.single().id).isEqualTo("a")
        assertThat(libraries.single().bookable).isTrue()
    }

    @Test
    fun `isLoggedIn is true only when both token and email are stored`() = runTest {
        coEvery { accountStore.authToken(any()) } returns "tok"
        coEvery { accountStore.email() } returns "mario@campus.unimib.it"

        assertThat(repository.isLoggedIn()).isTrue()
    }

    @Test
    fun `isLoggedIn is false without a token`() = runTest {
        coEvery { accountStore.authToken(any()) } returns null
        coEvery { accountStore.email() } returns "mario@campus.unimib.it"

        assertThat(repository.isLoggedIn()).isFalse()
    }

    @Test
    fun `requestEmailValidation mints an api key via check-in when none is stored`() = runTest {
        coEvery { accountStore.apiKey() } returns null
        coEvery { accountStore.deviceId() } returns "device-1"
        coEvery { api.account.checkIn(AffluencesCheckinRequest(deviceId = "device-1", deviceLang = "it")) } returns
            AffluencesCheckin(apiKey = "minted-key")
        coEvery { accountStore.setApiKey("minted-key") } just Runs
        coEvery { api.account.requestEmailValidation(AffluencesEmailTokenRequest("mario@campus.unimib.it"), AffluencesDeviceAuth("minted-key")) } returns
            AffluencesEmailLinkRequest(requestUuid = "req-uuid")

        val uuid = repository.requestEmailValidation("mario@campus.unimib.it")

        assertThat(uuid).isEqualTo("req-uuid")
        coVerify(exactly = 1) { accountStore.setApiKey("minted-key") }
        coVerify(exactly = 1) {
            accountStore.setPendingValidation(
                LibraryPendingValidation(
                    email = "mario@campus.unimib.it",
                    requestUuid = "req-uuid",
                    createdAt = Instant.parse("2026-06-15T10:00:00Z"),
                ),
            )
        }
    }

    @Test
    fun `requestEmailValidation reports an address Affluences has no bookings for`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { api.account.requestEmailValidation(AffluencesEmailTokenRequest("mario@campus.unimib.it"), AffluencesDeviceAuth("key")) } throws
            AffluencesException(404, "not_found", "This address does not seem to be associated with any existing reservation.")

        val error = assertThrows(LibraryNoReservationsException::class.java) {
            runBlocking { repository.requestEmailValidation("mario@campus.unimib.it") }
        }

        assertThat(error.email).isEqualTo("mario@campus.unimib.it")
        coVerify(exactly = 0) { accountStore.setPendingValidation(any()) }
    }

    @Test
    fun `requestEmailValidation wraps other Affluences errors with their status`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { api.account.requestEmailValidation(AffluencesEmailTokenRequest("mario@campus.unimib.it"), AffluencesDeviceAuth("key")) } throws
            AffluencesException(503, null, "Service unavailable")

        val error = assertThrows(LibraryServiceException::class.java) {
            runBlocking { repository.requestEmailValidation("mario@campus.unimib.it") }
        }

        assertThat(error.statusCode).isEqualTo(503)
    }

    @Test
    fun `confirmEmailValidation returns false while still pending`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { api.account.pollEmailValidation("req", AffluencesDeviceAuth("key")) } throws AffluencesException(404, AffluencesException.NOT_VALIDATED_YET, "Not validated yet")

        val confirmed = repository.confirmEmailValidation("mario@campus.unimib.it", "req")

        assertThat(confirmed).isFalse()
        coVerify(exactly = 0) { accountStore.setSession(any(), any()) }
    }

    @Test
    fun `confirmEmailValidation rethrows a non-pending failure`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { api.account.pollEmailValidation("req", AffluencesDeviceAuth("key")) } throws RuntimeException("500 server error")

        assertThrows(RuntimeException::class.java) {
            runBlocking { repository.confirmEmailValidation("m@x.it", "req") }
        }
    }

    @Test
    fun `confirmEmailValidation returns false when the token is blank`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { api.account.pollEmailValidation("req", AffluencesDeviceAuth("key")) } returns AffluencesEmailValidation(authToken = "")

        assertThat(repository.confirmEmailValidation("m@x.it", "req")).isFalse()
    }

    @Test
    fun `confirmEmailValidation stores the session and syncs on success`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { api.account.pollEmailValidation("req", AffluencesDeviceAuth("key")) } returns AffluencesEmailValidation(authToken = "auth")
        coEvery { accountStore.setSession("m@x.it", "auth", any()) } just Runs
        coEvery { accountStore.authToken(any()) } returns "auth"
        coEvery { api.account.getMyReservations(AffluencesAccountAuth("key", "auth")) } returns AffluencesMyReservations(results = emptyList())
        coEvery { reservationDao.syncWithServer(any(), any(), any(), any()) } just Runs

        val confirmed = repository.confirmEmailValidation("m@x.it", "req")

        assertThat(confirmed).isTrue()
        coVerify(exactly = 1) { accountStore.setSession("m@x.it", "auth", any()) }
        coVerify(exactly = 1) { accountStore.clearPendingValidation(any()) }
        coVerify(exactly = 1) { reservationDao.syncWithServer(any(), any(), any(), any()) }
    }

    @Test
    fun `refreshReservations throws when not logged in`() = runTest {
        coEvery { accountStore.apiKey() } returns null

        assertThrows(LibraryNotLoggedInException::class.java) {
            runBlocking { repository.refreshReservations() }
        }
    }

    @Test
    fun `refreshReservations caches the server list dropping cancelled bookings`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns "auth"
        val upcoming = myReservation(1, AffluencesReservationState.Upcoming)
        val cancelled = myReservation(2, AffluencesReservationState.Cancelled)
        coEvery { api.account.getMyReservations(AffluencesAccountAuth("key", "auth")) } returns
            AffluencesMyReservations(results = listOf(upcoming, cancelled))
        val written = slot<List<LibraryReservationEntity>>()
        val cancelledIds = slot<List<Int>>()
        coEvery {
            reservationDao.syncWithServer(any(), capture(written), capture(cancelledIds), any())
        } just Runs

        repository.refreshReservations()

        assertThat(written.captured).hasSize(1)
        assertThat(written.captured.single().reservationId).isEqualTo(1)
        assertThat(cancelledIds.captured).containsExactly(2)
    }

    @Test
    fun `refreshReservations ends the link and throws on an expired token`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns "auth"
        coEvery { api.account.getMyReservations(AffluencesAccountAuth("key", "auth")) } throws AffluencesException(401, "missing_auth_token", "Unauthorized")

        assertThrows(LibraryNotLoggedInException::class.java) {
            runBlocking { repository.refreshReservations() }
        }

        coVerify(exactly = 1) { accountStore.endLink("auth", owner) }
        coVerify(exactly = 0) { accountStore.clearSession(any()) }
        coVerify(exactly = 0) { reservationDao.clear(any()) }
    }

    @Test
    fun `refreshReservations ends the link and throws on HTTP 400 invalid_token`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns "revoked-token"
        coEvery { api.account.getMyReservations(AffluencesAccountAuth("key", "revoked-token")) } throws
            AffluencesException(400, AffluencesException.INVALID_TOKEN, "No user found for this token.")

        assertThrows(LibraryNotLoggedInException::class.java) {
            runBlocking { repository.refreshReservations() }
        }

        coVerify(exactly = 1) { accountStore.endLink("revoked-token", owner) }
        coVerify(exactly = 0) { accountStore.clearSession(any()) }
        coVerify(exactly = 0) { reservationDao.clear(any()) }
    }

    @Test
    fun `performCheckIn rolls x-app-version forward when buildOutdated is true`() = runTest {
        coEvery { accountStore.appVersion() } returns "202512010"
        coEvery { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) } returns AffluencesCheckin(
            apiKey = "key-1",
            latestVersion = "5.19.0",
            latestBuild = "20251217",
            buildExpired = false,
            buildOutdated = true,
        )

        repository.performCheckIn("dev-1")

        coVerify(exactly = 1) { accountStore.setLastSeenLatestBuild("20251217") }
        coVerify(exactly = 1) { accountStore.setAppVersion("202512170") }
        verify { api.appVersion = "202512170" }
    }

    @Test
    fun `performCheckIn rolls x-app-version forward when buildExpired is true`() = runTest {
        coEvery { accountStore.appVersion() } returns "202512010"
        coEvery { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) } returns AffluencesCheckin(
            apiKey = "key-1",
            latestVersion = "5.20.0",
            latestBuild = "20260601",
            buildExpired = true,
            buildOutdated = false,
        )

        repository.performCheckIn("dev-1")

        coVerify(exactly = 1) { accountStore.setLastSeenLatestBuild("20260601") }
        coVerify(exactly = 1) { accountStore.setAppVersion("202606010") }
        verify { api.appVersion = "202606010" }
    }

    @Test
    fun `performCheckIn retries once with lastSeenLatestBuild code on error_invalid_version`() = runTest {
        coEvery { accountStore.appVersion() } returns "202512010"
        coEvery { accountStore.lastSeenLatestBuild() } returns "20251217"
        val versionsUsed = mutableListOf<String>()
        every { api.appVersion = capture(versionsUsed) } just Runs
        coEvery { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) } throws
            AffluencesException(400, AffluencesException.INVALID_VERSION, "Invalid app version") andThen
            AffluencesCheckin(
                apiKey = "minted-after-retry",
                latestVersion = "5.19.0",
                latestBuild = "20251217",
                buildExpired = false,
                buildOutdated = false,
            )

        val result = repository.performCheckIn("dev-1")

        assertThat(result.apiKey).isEqualTo("minted-after-retry")
        assertThat(versionsUsed).containsAtLeast("202512010", "202512170").inOrder()
        coVerify(exactly = 2) { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) }
        coVerify(exactly = 1) { accountStore.setAppVersion("202512170") }
    }

    @Test
    fun `performCheckIn does not retry error_invalid_version when lastSeenLatestBuild matches current code`() = runTest {
        coEvery { accountStore.appVersion() } returns "202512170"
        coEvery { accountStore.lastSeenLatestBuild() } returns "20251217"
        coEvery { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) } throws
            AffluencesException(400, AffluencesException.INVALID_VERSION, "Invalid app version")

        assertThrows(AffluencesException::class.java) {
            runBlocking { repository.performCheckIn("dev-1") }
        }

        coVerify(exactly = 1) { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) }
    }

    @Test
    fun `daily re-check-in on init rolls outdated version forward without replacing stored api key`() = runTest {
        coEvery { accountStore.apiKey() } returns "stored-key"
        coEvery { accountStore.deviceId() } returns "dev-1"
        coEvery { accountStore.appVersion() } returns "202512010"
        coEvery { accountStore.lastCheckinAt() } returns Instant.parse("2026-06-14T09:00:00Z")
        coEvery { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) } returns AffluencesCheckin(
            apiKey = "replacement-key-ignored",
            latestVersion = "5.19.0",
            latestBuild = "20251217",
            buildExpired = false,
            buildOutdated = true,
        )

        LibraryRepositoryImpl(api, reservationDao, accountStore, preferencesStore, appScope)

        coVerify(exactly = 1) { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) }
        coVerify(exactly = 1) { accountStore.setLastSeenLatestBuild("20251217") }
        coVerify(exactly = 1) { accountStore.setAppVersion("202512170") }
        coVerify(exactly = 1) { accountStore.setLastCheckinAt(Instant.parse("2026-06-15T10:00:00Z")) }
        verify { api.appVersion = "202512170" }
        coVerify(exactly = 0) { accountStore.setApiKey(any()) }
    }

    @Test
    fun `daily re-check-in runs at most once per day and triggers after 24 hours`() = runTest {
        coEvery { accountStore.apiKey() } returns "stored-key"
        coEvery { accountStore.deviceId() } returns "dev-1"
        coEvery { accountStore.appVersion() } returns "202512010"
        coEvery { accountStore.lastCheckinAt() } returns Instant.parse("2026-06-15T00:00:00Z")
        coEvery { api.sites.getChildren(any()) } returns emptyList()
        coEvery { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) } returns AffluencesCheckin(
            apiKey = "replacement-key-ignored",
            latestVersion = "5.19.0",
            latestBuild = "20251217",
            buildOutdated = true,
        )

        val repo = LibraryRepositoryImpl(api, reservationDao, accountStore, preferencesStore, appScope)
        repo.getLibraries()
        coVerify(exactly = 0) { api.account.checkIn(any()) }

        AppClock.clock = Clock.fixed(Instant.parse("2026-06-16T00:00:00Z"), ZoneOffset.UTC)
        repo.getLibraries()
        coVerify(exactly = 1) { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) }
        coVerify(exactly = 1) { accountStore.setAppVersion("202512170") }
        coVerify(exactly = 0) { accountStore.setApiKey(any()) }

        AppClock.clock = Clock.fixed(Instant.parse("2026-06-16T01:00:00Z"), ZoneOffset.UTC)
        repo.getLibraries()
        coVerify(exactly = 1) { api.account.checkIn(any()) }
    }

    @Test
    fun `bookSeat recovers from error_invalid_version with one fallback check-in without replacing api key`() = runTest {
        coEvery { accountStore.apiKey() } returns "stored-key"
        coEvery { accountStore.authToken(any()) } returns "auth"
        coEvery { accountStore.deviceId() } returns "dev-1"
        coEvery { accountStore.appVersion() } returns "202512010"
        coEvery { accountStore.lastSeenLatestBuild() } returns "20251217"
        coEvery { accountStore.lastCheckinAt() } returns Instant.parse("2026-06-15T09:00:00Z")
        val versionsUsed = mutableListOf<String>()
        every { api.appVersion = capture(versionsUsed) } just Runs
        coEvery {
            api.reservations.createReservation(10, any(), AffluencesAccountAuth("stored-key", "auth"))
        } throws AffluencesException(400, AffluencesException.INVALID_VERSION, "Invalid app version") andThen
            AffluencesReservationResult(
                reservationId = 900,
                userValidation = false,
                success = "reservation_confirmed_send",
                reservationToken = "CODE90",
            )
        coEvery { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) } returns AffluencesCheckin(
            apiKey = "replacement-key-ignored",
            latestVersion = "5.19.0",
            latestBuild = "20251217",
            buildOutdated = false,
        )
        coEvery { api.account.getMyReservations(any()) } returns AffluencesMyReservations(results = emptyList())

        val outcome = repository.bookSeat(
            library = library(),
            zone = zone(),
            seat = seat(),
            date = LocalDate.of(2026, 6, 16),
            startTime = LocalTime.of(10, 0),
            durationMinutes = 60,
            email = "student@campus.unimib.it",
            note = null,
        )

        assertThat(outcome).isEqualTo(
            LibraryBookingOutcome.Confirmed(
                booking = sentBooking(linked = true).copy(answer = LibraryBookingAnswer.Confirmed),
                reservationId = "900",
                reservationToken = "CODE90",
                cancellationToken = null,
            ),
        )
        assertThat(versionsUsed).containsAtLeast("202512010", "202512170").inOrder()
        // Verified on the sub-APIs: counting through api.account also counts every getter call.
        val accountApi = api.account
        val reservationsApi = api.reservations
        coVerify(exactly = 2) { reservationsApi.createReservation(10, any(), AffluencesAccountAuth("stored-key", "auth")) }
        coVerify(exactly = 1) { accountApi.checkIn(AffluencesCheckinRequest("dev-1", "it")) }
        coVerify(exactly = 1) { accountStore.setAppVersion("202512170") }
        coVerify(exactly = 0) { accountStore.setApiKey(any()) }
    }

    @Test
    fun `refreshReservations recovers from error_invalid_version with one retry without replacing api key`() = runTest {
        coEvery { accountStore.apiKey() } returns "stored-key"
        coEvery { accountStore.authToken(any()) } returns "auth"
        coEvery { accountStore.deviceId() } returns "dev-1"
        coEvery { accountStore.appVersion() } returns "202512010"
        coEvery { accountStore.lastSeenLatestBuild() } returns "20251217"
        coEvery { accountStore.lastCheckinAt() } returns Instant.parse("2026-06-15T09:00:00Z")
        val upcoming = myReservation(1, AffluencesReservationState.Upcoming)
        coEvery { api.account.getMyReservations(AffluencesAccountAuth("stored-key", "auth")) } throws
            AffluencesException(400, AffluencesException.INVALID_VERSION, "Invalid app version") andThen
            AffluencesMyReservations(results = listOf(upcoming))
        coEvery { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) } returns AffluencesCheckin(
            apiKey = "replacement-key-ignored",
            latestBuild = "20251217",
            buildOutdated = false,
        )
        coEvery { reservationDao.syncWithServer(any(), any(), any(), any()) } just Runs

        repository.refreshReservations()

        // Verified on the sub-APIs: counting through api.account also counts every getter call.
        val accountApi = api.account
        coVerify(exactly = 2) { accountApi.getMyReservations(AffluencesAccountAuth("stored-key", "auth")) }
        coVerify(exactly = 1) { accountApi.checkIn(AffluencesCheckinRequest("dev-1", "it")) }
        coVerify(exactly = 1) { accountStore.setAppVersion("202512170") }
        coVerify(exactly = 0) { accountStore.setApiKey(any()) }
        coVerify(exactly = 0) { accountStore.clearSession(any()) }
        coVerify(exactly = 1) { reservationDao.syncWithServer(any(), any(), any(), any()) }
    }

    @Test
    fun `confirmEmailValidation recovers from error_invalid_version with one retry without replacing api key`() = runTest {
        coEvery { accountStore.apiKey() } returns "stored-key"
        coEvery { accountStore.deviceId() } returns "dev-1"
        coEvery { accountStore.appVersion() } returns "202512010"
        coEvery { accountStore.lastSeenLatestBuild() } returns "20251217"
        coEvery { accountStore.lastCheckinAt() } returns Instant.parse("2026-06-15T09:00:00Z")
        coEvery { api.account.pollEmailValidation("req", AffluencesDeviceAuth("stored-key")) } throws
            AffluencesException(400, AffluencesException.INVALID_VERSION, "Invalid app version") andThen
            AffluencesEmailValidation(authToken = "auth")
        coEvery { api.account.checkIn(AffluencesCheckinRequest("dev-1", "it")) } returns AffluencesCheckin(
            apiKey = "replacement-key-ignored",
            latestBuild = "20251217",
            buildOutdated = false,
        )
        coEvery { accountStore.setSession("m@x.it", "auth", any()) } just Runs
        coEvery { accountStore.authToken(any()) } returns "auth"
        coEvery { api.account.getMyReservations(AffluencesAccountAuth("stored-key", "auth")) } returns
            AffluencesMyReservations(results = emptyList())
        coEvery { reservationDao.syncWithServer(any(), any(), any(), any()) } just Runs

        val confirmed = repository.confirmEmailValidation("m@x.it", "req")

        assertThat(confirmed).isTrue()
        // Verified on the sub-APIs: counting through api.account also counts every getter call.
        val accountApi = api.account
        coVerify(exactly = 2) { accountApi.pollEmailValidation("req", AffluencesDeviceAuth("stored-key")) }
        coVerify(exactly = 1) { accountApi.checkIn(AffluencesCheckinRequest("dev-1", "it")) }
        coVerify(exactly = 0) { accountStore.setApiKey(any()) }
    }

    @Test
    fun `logout clears the session, pending validation, draft and cache`() = runTest {
        coEvery { accountStore.clearSession(any()) } just Runs
        coEvery { accountStore.clearPendingValidation(any()) } just Runs
        coEvery { accountStore.clearBookingDraft(any()) } just Runs
        coEvery { reservationDao.clear("acc") } just Runs

        repository.logout()

        coVerify(exactly = 1) { accountStore.clearSession(any()) }
        coVerify(exactly = 1) { accountStore.clearPendingValidation(any()) }
        coVerify(exactly = 1) { accountStore.clearBookingDraft(any()) }
        coVerify(exactly = 1) { reservationDao.clear("acc") }
    }

    @Test
    fun `bookSeat calls API anonymously when unauthenticated and returns AwaitingEmailConfirmation`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null
        val capturedRequest = slot<AffluencesReservationRequest>()
        coEvery {
            api.reservations.createReservation(
                resourceId = 10,
                body = capture(capturedRequest),
                auth = null,
            )
        } returns AffluencesReservationResult(
            reservationId = 777,
            userValidation = true,
            success = "reservation_confirm_request_send",
            email = "student@campus.unimib.it",
        )

        val outcome = repository.bookSeat(
            library = library(),
            zone = zone(),
            seat = seat(),
            date = LocalDate.of(2026, 6, 16),
            startTime = LocalTime.of(10, 0),
            durationMinutes = 60,
            email = "student@campus.unimib.it",
            note = "Mario Rossi",
            phone = "+39 333 1234567",
        )

        assertThat(outcome).isEqualTo(
            LibraryBookingOutcome.AwaitingEmailConfirmation(
                booking = sentBooking(linked = false).copy(
                    answer = LibraryBookingAnswer.AwaitingEmailConfirmation,
                    confirmBy = Instant.parse("2026-06-15T12:00:00Z"),
                ),
                reservationId = "777",
                cancellationToken = null,
            ),
        )
        assertThat(capturedRequest.captured.userPhone).isEqualTo("+39 333 1234567")
        coVerify(exactly = 1) { api.reservations.createReservation(10, any(), null) }
        coVerify(exactly = 0) { api.account.getMyReservations(any()) }
    }

    @Test
    fun `bookSeat returns Confirmed with tokens when authenticated`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns "auth"
        coEvery {
            api.reservations.createReservation(10, any(), AffluencesAccountAuth("key", "auth"))
        } returns AffluencesReservationResult(
            reservationId = 888,
            userValidation = false,
            success = "reservation_confirmed_send",
            reservationToken = "CODE88",
            cancellationToken = "cancel-888",
        )
        coEvery { api.account.getMyReservations(any()) } returns AffluencesMyReservations(results = emptyList())

        val outcome = repository.bookSeat(
            library = library(),
            zone = zone(),
            seat = seat(),
            date = LocalDate.of(2026, 6, 16),
            startTime = LocalTime.of(10, 0),
            durationMinutes = 60,
            email = "student@campus.unimib.it",
            note = null,
        )

        assertThat(outcome).isEqualTo(
            LibraryBookingOutcome.Confirmed(
                booking = sentBooking(linked = true).copy(answer = LibraryBookingAnswer.Confirmed),
                reservationId = "888",
                reservationToken = "CODE88",
                cancellationToken = "cancel-888",
            ),
        )
    }

    @Test
    fun `an answer that does not say what happened is unclear, never booked`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null
        listOf(
            AffluencesReservationResult(),
            AffluencesReservationResult(userValidation = false),
            AffluencesReservationResult(reservationId = 5, reservationToken = "CODE5"),
            AffluencesReservationResult(success = "something_new"),
            AffluencesReservationResult(success = "something_new", userValidation = true),
        ).forEach { answer ->
            coEvery { api.reservations.createReservation(10, any(), null) } returns answer

            assertThat(book()).isEqualTo(LibraryBookingOutcome.Unclear(sentBooking(linked = false)))
        }

        coEvery { accountStore.authToken(any()) } returns "auth"
        coEvery { api.account.getMyReservations(any()) } returns AffluencesMyReservations(results = emptyList())
        coEvery { api.reservations.createReservation(10, any(), AffluencesAccountAuth("key", "auth")) } returns
            AffluencesReservationResult(userValidation = false) andThen
            AffluencesReservationResult(reservationId = 5, success = "reservation_waiting_list") andThen
            AffluencesReservationResult(reservationId = 6)

        assertThat(book()).isEqualTo(LibraryBookingOutcome.Unclear(sentBooking(linked = true)))
        assertThat(book()).isEqualTo(LibraryBookingOutcome.Unclear(sentBooking(linked = true)))
        assertThat(book()).isEqualTo(
            LibraryBookingOutcome.Confirmed(
                sentBooking(linked = true).copy(answer = LibraryBookingAnswer.Confirmed),
                reservationId = "6",
            ),
        )
    }

    @Test
    fun `an answer lost after the request went out is unclear and not sent again`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null
        listOf(
            SocketTimeoutException("timeout"),
            IOException("unexpected end of stream"),
            SerializationException("empty body"),
            AffluencesException(408, null, "Request timeout"),
            AffluencesException(500, null, "Internal server error"),
            AffluencesException(503, null, "Service unavailable"),
        ).forEach { cause ->
            var requests = 0
            coEvery { api.reservations.createReservation(10, any(), null) } coAnswers {
                requests++
                throw cause
            }

            assertThat(book()).isEqualTo(
                LibraryBookingOutcome.Unclear(sentBooking(linked = false), cause = cause),
            )
            assertThat(requests).isEqualTo(1)
        }
    }

    @Test
    fun `a booking turned down or never sent is a failure`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null
        listOf(
            AffluencesException(400, "resource_already_booked", "Already booked"),
            AffluencesException(409, null, "Conflict"),
            UnknownHostException("reservation.affluences.com"),
            ConnectException("Connection refused"),
        ).forEach { cause ->
            coEvery { api.reservations.createReservation(10, any(), null) } throws cause

            assertThat(runCatching { book() }.exceptionOrNull()).isSameInstanceAs(cause)
        }
    }

    @Test
    fun `bookSeat maps phone_required and email_requirements_do_not_match to domain exceptions`() = runTest {
        coEvery { accountStore.apiKey() } returns null
        coEvery { accountStore.authToken(any()) } returns null
        coEvery { api.reservations.createReservation(10, any(), null) } throws
            AffluencesException(400, AffluencesException.PHONE_REQUIRED, "The telephone field is not filled in.")

        assertThrows(LibraryPhoneRequiredException::class.java) {
            runBlocking {
                repository.bookSeat(
                    library = library(),
                    zone = zone(),
                    seat = seat(),
                    date = LocalDate.of(2026, 6, 16),
                    startTime = LocalTime.of(10, 0),
                    durationMinutes = 60,
                    email = "student@campus.unimib.it",
                    note = null,
                )
            }
        }

        coEvery { api.reservations.createReservation(10, any(), null) } throws
            AffluencesException(400, AffluencesException.EMAIL_REQUIREMENTS_DO_NOT_MATCH, "Domain not allowed")

        val emailError = assertThrows(LibraryEmailNotAllowedException::class.java) {
            runBlocking {
                repository.bookSeat(
                    library = library(),
                    zone = zone(),
                    seat = seat(),
                    date = LocalDate.of(2026, 6, 16),
                    startTime = LocalTime.of(10, 0),
                    durationMinutes = 60,
                    email = "personal@gmail.com",
                    note = null,
                )
            }
        }
        assertThat(emailError.email).isEqualTo("personal@gmail.com")
    }

    @Test
    fun `pending validation and booking draft methods delegate to account store`() = runTest {
        val pending = LibraryPendingValidation("student@campus.unimib.it", "req-1", Instant.parse("2026-06-15T10:00:00Z"))
        val draft = LibraryBookingDraft(
            libraryId = "lib-1",
            zoneId = 1,
            date = LocalDate.of(2026, 6, 16),
            durationMinutes = 120,
            startTime = LocalTime.of(9, 0),
            seatResourceId = 10,
            note = "Note",
            consentAccepted = true,
            savedAt = Instant.parse("2026-06-15T10:00:00Z"),
        )
        coEvery { accountStore.pendingValidation() } returns pending
        coEvery { accountStore.bookingDraft() } returns draft

        assertThat(repository.pendingValidation()).isEqualTo(pending)
        assertThat(repository.bookingDraft()).isEqualTo(draft)

        repository.saveBookingDraft(draft)
        repository.clearBookingDraft()
        repository.clearPendingValidation()

        coVerify(exactly = 1) { accountStore.setBookingDraft(draft) }
        coVerify(exactly = 1) { accountStore.clearBookingDraft(any()) }
        coVerify(exactly = 1) { accountStore.clearPendingValidation(any()) }
    }

    @Test
    fun `cancelReservation skips reservations without a cancellation token`() = runTest {
        val reservation = reservation(cancellationToken = null)

        repository.cancelReservation(reservation)

        coVerify(exactly = 0) { api.reservations.cancelReservation(any()) }
    }

    @Test
    fun `cancelReservation tolerates a reservation already gone server-side`() = runTest {
        coEvery { api.reservations.cancelReservation("ct") } throws AffluencesException(404, null, "Not found")
        coEvery { accountStore.apiKey() } returns null

        repository.cancelReservation(reservation(cancellationToken = "ct"))

        coVerify(exactly = 1) { api.reservations.cancelReservation("ct") }
    }

    @Test
    fun `cancelReservation rethrows an unrelated cancellation failure`() = runTest {
        coEvery { api.reservations.cancelReservation("ct") } throws RuntimeException("500 server error")

        assertThrows(RuntimeException::class.java) {
            runBlocking { repository.cancelReservation(reservation(cancellationToken = "ct")) }
        }
    }

    @Test
    fun `verifyPresence throws when not logged in`() = runTest {
        coEvery { accountStore.email() } returns null

        assertThrows(LibraryNotLoggedInException::class.java) {
            runBlocking { repository.verifyPresence("code") }
        }
    }

    @Test
    fun `verifyPresence maps an invalid code to false`() = runTest {
        coEvery { accountStore.email() } returns "m@x.it"
        coEvery { api.reservations.validateReservation(AffluencesValidateReservationRequest("code", "m@x.it")) } throws
            AffluencesException(400, AffluencesException.INVALID_VALIDATION_CODE, "Invalid code")

        assertThat(repository.verifyPresence("code")).isFalse()
    }

    @Test
    fun `verifyPresence returns true on a successful validation`() = runTest {
        coEvery { accountStore.email() } returns "m@x.it"
        coEvery { api.reservations.validateReservation(AffluencesValidateReservationRequest("code", "m@x.it")) } returns
            AffluencesReservationValidation()
        coEvery { accountStore.apiKey() } returns null

        assertThat(repository.verifyPresence("code")).isTrue()
    }

    @Test
    fun `verifyPresence rethrows an unrelated failure`() = runTest {
        coEvery { accountStore.email() } returns "m@x.it"
        coEvery { api.reservations.validateReservation(AffluencesValidateReservationRequest("code", "m@x.it")) } throws
            RuntimeException("503 unavailable")

        assertThrows(RuntimeException::class.java) {
            runBlocking { repository.verifyPresence("code") }
        }
    }

    @Test
    fun `cancelByToken tolerates a reservation already gone server-side`() = runTest {
        coEvery { api.reservations.cancelReservation("tok") } throws AffluencesException(404, "not_found", "Not found")
        coEvery { accountStore.apiKey() } returns null

        repository.cancelByToken("tok")

        coVerify(exactly = 1) { api.reservations.cancelReservation("tok") }
    }

    @Test
    fun `getLibrary returns full site details with live photo override`() = runTest {
        coEvery { api.sites.getSite(LibraryCatalog.CENTRALE_ID) } returns AffluencesSite(
            id = LibraryCatalog.CENTRALE_ID,
            slug = "centrale",
            primaryName = "Biblioteca Centrale",
            secondaryName = "Ed. U6 Agorà (Unimib)",
            address = "Piazza dell'Ateneo Nuovo 1, Milano, Italie",
            phone = "+390264486251",
            email = "biblioteca.centrale@unimib.it",
            pictures = listOf("https://ignored.example/old.jpg"),
        )

        val result = repository.getLibrary(LibraryCatalog.CENTRALE_ID)

        assertThat(result.address).isEqualTo("Piazza dell'Ateneo Nuovo 1, Milano, Italie")
        assertThat(result.phone).isEqualTo("+390264486251")
        assertThat(result.email).isEqualTo("biblioteca.centrale@unimib.it")
        assertThat(result.pictureUrl).isEqualTo(LibraryCatalog.Centrale.photoUrl)
    }

    @Test
    fun `getLibraryServices maps details services and drops blank unknown entries`() = runTest {
        coEvery { api.sites.getDetails(LibraryCatalog.CENTRALE_ID) } returns AffluencesSiteDetails(
            services = listOf(
                AffluencesSiteService("wifi", "Wi-Fi"),
                AffluencesSiteService("study_room", "Sale studio"),
                AffluencesSiteService("custom", "Armadietti"),
                AffluencesSiteService("empty_unknown", "   "),
            ),
        )

        val services = repository.getLibraryServices(LibraryCatalog.CENTRALE_ID)

        assertThat(services.map { it.type }).containsExactly(
            LibraryServiceType.Wifi,
            LibraryServiceType.StudyRoom,
            LibraryServiceType.Other,
        ).inOrder()
        assertThat(services.last().name).isEqualTo("Armadietti")
    }

    @Test
    fun `bookSeat persists lastUsedLibraryId on success`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns "auth"
        coEvery { api.reservations.createReservation(any(), any(), any()) } returns AffluencesReservationResult(reservationId = 42)
        coEvery { api.account.getMyReservations(any()) } returns AffluencesMyReservations(results = emptyList())

        repository.bookSeat(
            library = library().copy(id = LibraryCatalog.MEDICINA_ID),
            zone = zone(),
            seat = seat(),
            date = LocalDate.of(2026, 6, 16),
            startTime = LocalTime.of(10, 0),
            durationMinutes = 60,
            email = "student@campus.unimib.it",
            note = null,
        )

        coVerify(exactly = 1) { preferencesStore.setLastUsedLibraryId(LibraryCatalog.MEDICINA_ID) }
    }

    @Test
    fun `lastUsedLibraryId and recordLastUsedLibrary delegate to preferencesStore`() = runTest {
        coEvery { preferencesStore.lastUsedLibraryId() } returns LibraryCatalog.CENTRALE_ID

        assertThat(repository.lastUsedLibraryId()).isEqualTo(LibraryCatalog.CENTRALE_ID)
        repository.recordLastUsedLibrary(LibraryCatalog.MEDICINA_ID)

        coVerify(exactly = 1) { preferencesStore.setLastUsedLibraryId(LibraryCatalog.MEDICINA_ID) }
    }

    private fun myReservation(id: Int, state: AffluencesReservationState) = AffluencesMyReservation(
        reservationId = id,
        resourceName = "Posto $id",
        siteName = "Biblioteca",
        reservationToken = "code-$id",
        cancellationToken = "cancel-$id",
        startDateTime = "2026-06-15T08:00:00Z",
        endDateTime = "2026-06-15T10:00:00Z",
        state = state,
    )

    private fun reservation(cancellationToken: String?) = LibraryReservation(
        reservationId = 1,
        libraryName = "Biblioteca",
        librarySecondaryName = null,
        seatName = "Posto 1",
        start = LocalDateTime.of(2026, 6, 15, 8, 0),
        end = LocalDateTime.of(2026, 6, 15, 10, 0),
        note = null,
        reservationCode = "code",
        cancellationToken = cancellationToken,
        state = LibraryReservationState.Upcoming,
    )

    private fun library() = Library(
        id = "lib-1",
        slug = "lib-1",
        name = "Biblioteca",
        secondaryName = null,
        address = null,
        latitude = null,
        longitude = null,
        pictureUrl = null,
        phone = null,
        email = null,
        websiteUrl = null,
        bookable = true,
        liveStatus = null,
    )

    @Test
    fun `an accepted booking stays accepted when its session cannot be saved`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null
        coEvery { accountStore.setSession(any(), any(), any()) } throws SecurityException("Could not encrypt value")
        coEvery { api.reservations.createReservation(10, any(), null) } returns
            AffluencesReservationResult(success = "reservation_confirm_request_send", authToken = "new")

        assertThat(book()).isInstanceOf(LibraryBookingOutcome.AwaitingEmailConfirmation::class.java)
        coVerify(exactly = 1) { accountStore.setSession(any(), any(), any()) }
    }

    @Test
    fun `an accepted booking stays accepted when the account cannot be read after it`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null andThenThrows SecurityException("Could not decrypt value")
        coEvery { api.reservations.createReservation(10, any(), null) } returns
            AffluencesReservationResult(success = "reservation_confirm_request_send")

        assertThat(book()).isInstanceOf(LibraryBookingOutcome.AwaitingEmailConfirmation::class.java)
        coVerify(exactly = 2) { accountStore.authToken(any()) }
    }

    @Test
    fun `an ended link is still told when that cannot be saved`() = runTest {
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns "auth"
        coEvery { accountStore.endLink(any(), any()) } throws SecurityException("Could not decrypt value")
        coEvery { api.account.getMyReservations(any()) } throws
            AffluencesException(401, AffluencesException.INVALID_TOKEN, "Expired")
        coEvery { api.reservations.createReservation(10, any(), any()) } throws
            AffluencesException(401, AffluencesException.INVALID_TOKEN, "Expired")

        assertThat(runCatching { book() }.exceptionOrNull()).isInstanceOf(LibraryNotLoggedInException::class.java)
    }

    @Test
    fun `a refused app version stays a refusal when the last build cannot be read`() = runTest {
        val refusal = AffluencesException(400, AffluencesException.INVALID_VERSION, "Invalid version")
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null
        coEvery { accountStore.lastSeenLatestBuild() } throws SecurityException("Could not decrypt value")
        coEvery { api.reservations.createReservation(10, any(), null) } throws refusal

        assertThat(runCatching { book() }.exceptionOrNull()).isSameInstanceAs(refusal)
    }

    @Test
    fun `a booking is remembered before it goes out, then with its answer or forgotten if refused`() = runTest {
        val account = AccountId("acc-1")
        every { accountStore.activeAccountId } returns flowOf(account)
        coEvery { accountStore.pinned(ServiceSlot.Active) } returns ServiceSlot.Of(account)
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null
        coEvery { api.reservations.createReservation(10, any(), null) } returns
            AffluencesReservationResult(success = "reservation_confirm_request_send") andThenThrows
            AffluencesException(400, "resource_already_booked", "Already booked") andThenThrows
            UnknownHostException("reservation.affluences.com")

        repeat(3) { runCatching { book() } }

        coVerifyOrder {
            accountStore.setSentBooking(account, sentBooking(linked = false, account))
            api.reservations.createReservation(10, any(), null)
            accountStore.setSentBooking(
                account,
                sentBooking(linked = false, account).copy(
                    answer = LibraryBookingAnswer.AwaitingEmailConfirmation,
                    confirmBy = Instant.parse("2026-06-15T12:00:00Z"),
                ),
            )
            repeat(2) {
                accountStore.setSentBooking(account, sentBooking(linked = false, account))
                api.reservations.createReservation(10, any(), null)
                accountStore.clearSentBooking(account)
            }
        }
    }

    @Test
    fun `a booking is answered without waiting for the list of bookings`() = runTest {
        val account = AccountId("acc-1")
        // The student switches to another account before the list is there.
        var active = account
        every { accountStore.activeAccountId } returns flowOf(account)
        coEvery { accountStore.pinned(ServiceSlot.Active) } answers { ServiceSlot.Of(active) }
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } answers { "auth of ${(firstArg<ServiceSlot>() as? ServiceSlot.Of)?.accountId?.value}" }
        val list = CompletableDeferred<AffluencesMyReservations>()
        coEvery { api.account.getMyReservations(any()) } coAnswers { list.await() }
        coEvery { api.reservations.createReservation(10, any(), any()) } answers {
            active = AccountId("acc-2")
            AffluencesReservationResult(success = "reservation_confirmed_send")
        }

        assertThat(withTimeout(1_000) { book() }).isInstanceOf(LibraryBookingOutcome.Confirmed::class.java)

        coVerify(exactly = 1) { api.account.getMyReservations(any()) }
        coVerify(exactly = 1) { api.account.getMyReservations(AffluencesAccountAuth("key", "auth of acc-1")) }
        coVerify(exactly = 1) {
            accountStore.setSentBooking(account, sentBooking(linked = true, account).copy(answer = LibraryBookingAnswer.Confirmed))
        }
        coVerify(exactly = 0) { reservationDao.syncWithServer(any(), any(), any(), any()) }
        list.complete(AffluencesMyReservations(results = emptyList()))
        coVerify(exactly = 1) { reservationDao.syncWithServer("acc-1", any(), any(), any()) }
    }

    @Test
    fun `a booking refused for the app version is not unclear when the student leaves before the second try`() = runTest {
        val account = AccountId("acc-1")
        every { accountStore.activeAccountId } returns flowOf(account)
        coEvery { accountStore.pinned(ServiceSlot.Active) } returns ServiceSlot.Of(account)
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null
        coEvery { api.reservations.createReservation(10, any(), null) } throws
            AffluencesException(400, AffluencesException.INVALID_VERSION, "Invalid version")
        val renewing = CompletableDeferred<Unit>()
        coEvery { api.account.checkIn(any()) } coAnswers {
            renewing.complete(Unit)
            awaitCancellation()
        }
        coEvery { accountStore.lastSeenLatestBuild() } returns "20251217"

        val job = launch { book() }
        renewing.await()
        coVerify(exactly = 1) { accountStore.clearSentBooking(account) }
        job.cancel()
        job.join()

        coVerify(exactly = 1) { accountStore.setSentBooking(any(), any()) }
    }

    @Test
    fun `a booking stays remembered while its answer is missing, lost or unknown`() = runTest {
        val account = AccountId("acc-1")
        every { accountStore.activeAccountId } returns flowOf(account)
        coEvery { accountStore.pinned(ServiceSlot.Active) } returns ServiceSlot.Of(account)
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null

        coEvery { api.reservations.createReservation(10, any(), null) } throws SocketTimeoutException("timeout")
        book()
        coEvery { api.reservations.createReservation(10, any(), null) } returns AffluencesReservationResult()
        book()
        // The student leaves the app while the request is out.
        val out = CompletableDeferred<Unit>()
        coEvery { api.reservations.createReservation(10, any(), null) } coAnswers {
            out.complete(Unit)
            awaitCancellation()
        }
        val job = launch { book() }
        out.await()
        job.cancel()
        job.join()

        coVerify(exactly = 3) { accountStore.setSentBooking(account, sentBooking(linked = false, account)) }
        coVerify(exactly = 0) { accountStore.clearSentBooking(any()) }
    }

    @Test
    fun `a remembered booking is forgotten once its seat is in the list of bookings and confirmed`() = runTest {
        val account = AccountId("acc-1")
        every { accountStore.activeAccountId } returns flowOf(account)
        coEvery { accountStore.pinned(ServiceSlot.Active) } returns ServiceSlot.Of(account)
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns "auth"
        coEvery { accountStore.sentBooking(account) } returns sentBooking(linked = true, account)
        // Ten o'clock in Milan.
        val seat = myReservation(1, AffluencesReservationState.Upcoming).copy(
            resourceName = "10 - Posto con presa elettrica",
            startDateTime = "2026-06-16T08:00:00Z",
            endDateTime = "2026-06-16T09:00:00Z",
        )
        coEvery { api.account.getMyReservations(any()) } returnsMany listOf(
            emptyList(),
            listOf(seat.copy(state = AffluencesReservationState.Cancelled)),
            listOf(seat.copy(state = AffluencesReservationState.AwaitingConfirmation)),
            listOf(seat.copy(resourceName = "11"), seat.copy(startDateTime = "2026-06-16T09:00:00Z")),
        ).map { AffluencesMyReservations(results = it) }

        repeat(4) { repository.refreshReservations() }
        coVerify(exactly = 0) { accountStore.clearSentBooking(any()) }

        coEvery { api.account.getMyReservations(any()) } returns AffluencesMyReservations(results = listOf(seat))
        repository.refreshReservations()
        coVerify(exactly = 1) { accountStore.clearSentBooking(account) }
    }

    @Test
    fun `a booking still goes out when it cannot be remembered`() = runTest {
        coEvery { accountStore.pinned(ServiceSlot.Active) } returns ServiceSlot.Of(AccountId("acc-1"))
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null
        coEvery { accountStore.setSentBooking(any(), any()) } throws SecurityException("Could not encrypt value")
        coEvery { api.reservations.createReservation(10, any(), null) } returns
            AffluencesReservationResult(success = "reservation_confirm_request_send")

        assertThat(book()).isInstanceOf(LibraryBookingOutcome.AwaitingEmailConfirmation::class.java)
    }

    @Test
    fun `only the booking told is forgotten, for the account that made it`() = runTest {
        val account = AccountId("acc-1")
        val told = sentBooking(linked = true, account)
        // Another account is active by then.
        every { accountStore.activeAccountId } returns flowOf(AccountId("acc-2"))

        // The account has booked the same seat again since.
        coEvery { accountStore.sentBooking(account) } returns told.copy(sentAt = Instant.parse("2026-06-15T10:05:00Z"))
        repository.clearSentBooking(told)
        coVerify(exactly = 0) { accountStore.clearSentBooking(any()) }

        // The answer came after the student was told that none had: that is still to be told.
        val answered = told.copy(
            answer = LibraryBookingAnswer.AwaitingEmailConfirmation,
            confirmBy = Instant.parse("2026-06-15T12:00:00Z"),
        )
        coEvery { accountStore.sentBooking(account) } returns answered
        repository.clearSentBooking(told)
        coVerify(exactly = 0) { accountStore.clearSentBooking(any()) }

        repository.clearSentBooking(answered)
        // Told as unclear because its link had expired.
        repository.clearSentBooking(answered.copy(answer = null))
        coVerify(exactly = 2) { accountStore.clearSentBooking(any()) }
        coVerify(exactly = 2) { accountStore.clearSentBooking(account) }
    }

    @Test
    fun `a late answer leaves the note of a later booking alone`() = runTest {
        val account = AccountId("acc-1")
        every { accountStore.activeAccountId } returns flowOf(account)
        coEvery { accountStore.pinned(ServiceSlot.Active) } returns ServiceSlot.Of(account)
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null
        val later = sentBooking(linked = false, account).copy(sentAt = Instant.parse("2026-06-15T10:01:00Z"))
        val answers = listOf(
            Result.failure(AffluencesException(400, "resource_already_booked", "Already booked")),
            Result.success(AffluencesReservationResult(success = "reservation_confirm_request_send")),
        )
        answers.forEach { late ->
            AppClock.clock = Clock.fixed(Instant.parse("2026-06-15T10:00:00Z"), ZoneOffset.UTC)
            val answer = CompletableDeferred<Unit>()
            coEvery { api.reservations.createReservation(10, any(), null) } coAnswers {
                answer.await()
                late.getOrThrow()
            }
            val first = launch { runCatching { book() } }
            testScheduler.advanceUntilIdle()

            AppClock.clock = Clock.fixed(Instant.parse("2026-06-15T10:01:00Z"), ZoneOffset.UTC)
            coEvery { api.reservations.createReservation(10, any(), null) } throws SocketTimeoutException("timeout")
            book()
            answer.complete(Unit)
            first.join()

            assertThat(accountStore.sentBooking(account)).isEqualTo(later)
        }
    }

    @Test
    fun `a booking refused for the app version is not sent again once the account has booked anew`() = runTest {
        val account = AccountId("acc-1")
        every { accountStore.activeAccountId } returns flowOf(account)
        coEvery { accountStore.pinned(ServiceSlot.Active) } returns ServiceSlot.Of(account)
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns null
        coEvery { accountStore.lastSeenLatestBuild() } returns "20251217"
        val refusal = AffluencesException(400, AffluencesException.INVALID_VERSION, "Invalid version")
        val renewed = CompletableDeferred<AffluencesCheckin>()
        coEvery { api.account.checkIn(any()) } coAnswers { renewed.await() }
        coEvery { api.reservations.createReservation(10, any(), null) } throws refusal andThenThrows
            SocketTimeoutException("timeout") andThen
            AffluencesReservationResult(success = "reservation_confirm_request_send")

        val first = async { runCatching { book() } }
        testScheduler.advanceUntilIdle()
        AppClock.clock = Clock.fixed(Instant.parse("2026-06-15T10:01:00Z"), ZoneOffset.UTC)
        book()
        renewed.complete(AffluencesCheckin(apiKey = "key", latestBuild = "20260601"))

        assertThat(first.await().exceptionOrNull()).isSameInstanceAs(refusal)
        // Taken aside: counting through api.reservations also counts every getter call.
        val reservationsApi = api.reservations
        coVerify(exactly = 2) { reservationsApi.createReservation(10, any(), null) }
        assertThat(accountStore.sentBooking(account))
            .isEqualTo(sentBooking(linked = false, account).copy(sentAt = Instant.parse("2026-06-15T10:01:00Z")))
    }

    @Test
    fun `an answer for an account left behind signs no other one out of the library or in`() = runTest {
        val account = ServiceSlot.Of(AccountId("acc-1"))
        val active = MutableStateFlow(account.accountId)
        every { accountStore.activeAccountId } returns active
        coEvery { accountStore.pinned(ServiceSlot.Active) } coAnswers { ServiceSlot.Of(active.value) }
        coEvery { accountStore.apiKey() } returns "key"
        coEvery { accountStore.authToken(any()) } returns "auth"
        val expired = AffluencesException(401, AffluencesException.INVALID_TOKEN, "Expired")
        coEvery { api.sites.getChildren(any()) } returns emptyList()
        coEvery { api.account.getMyReservations(any()) } throws expired
        coEvery { api.reservations.createReservation(10, any(), any()) } coAnswers {
            active.value = AccountId("acc-2")
            throw expired
        }

        // Its own link ends, and nothing else.
        assertThat(runCatching { book() }.exceptionOrNull()).isInstanceOf(LibraryNotLoggedInException::class.java)
        coVerify(exactly = 0) { accountStore.clearSession(any()) }
        coVerify(exactly = 1) { accountStore.endLink(any(), any()) }
        coVerify(exactly = 1) { accountStore.endLink("auth", account) }

        active.value = account.accountId
        coEvery { accountStore.authToken(any()) } returns null
        coEvery { api.reservations.createReservation(10, any(), null) } coAnswers {
            active.value = AccountId("acc-2")
            AffluencesReservationResult(success = "reservation_confirm_request_send", authToken = "new")
        }

        assertThat(book()).isInstanceOf(LibraryBookingOutcome.AwaitingEmailConfirmation::class.java)
        coVerify(exactly = 1) { accountStore.setSession(any(), any(), any()) }
        coVerify(exactly = 1) { accountStore.setSession(any(), "new", account) }
    }

    private fun sentBooking(linked: Boolean, accountId: AccountId? = owner.accountId) = LibrarySentBooking(
        libraryName = "Biblioteca",
        zoneName = "Sala lettura",
        seatName = "10",
        date = LocalDate.of(2026, 6, 16),
        startTime = LocalTime.of(10, 0),
        durationMinutes = 60,
        email = "student@campus.unimib.it",
        linked = linked,
        accountId = accountId,
        sentAt = Instant.parse("2026-06-15T10:00:00Z"),
    )

    private suspend fun book(): LibraryBookingOutcome = repository.bookSeat(
        library = library(),
        zone = zone(),
        seat = seat(),
        date = LocalDate.of(2026, 6, 16),
        startTime = LocalTime.of(10, 0),
        durationMinutes = 60,
        email = "student@campus.unimib.it",
        note = null,
    )

    private fun zone() = LibraryZone(
        resourceTypeId = 1,
        name = "Sala lettura",
        subdescription = null,
        imageUrl = null,
        color = LibraryZoneColor.Verde,
    )

    private fun seat() = LibrarySeat(
        resourceId = 10,
        name = "Posto 10",
        shortName = "10",
        hasPowerOutlet = false,
        description = null,
        noteRequired = false,
        noteLabel = null,
        slots = emptyList(),
    )
}
