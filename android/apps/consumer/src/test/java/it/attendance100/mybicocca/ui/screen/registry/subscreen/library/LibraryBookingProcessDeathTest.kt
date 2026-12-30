package it.attendance100.mybicocca.ui.screen.registry.subscreen.library

import androidx.lifecycle.viewModelScope
import com.google.common.truth.Truth.assertThat
import dagger.Lazy
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.local.credentials.LibraryAccountStore
import it.attendance100.mybicocca.data.local.library.LibraryReservationDao
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.data.remote.affluences.api.AffluencesApi
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesCheckin
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesMyReservations
import it.attendance100.mybicocca.data.remote.affluences.dto.AffluencesReservationResult
import it.attendance100.mybicocca.data.remote.affluences.exception.AffluencesException
import it.attendance100.mybicocca.data.repository.LibraryRepositoryImpl
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.library.Library
import it.attendance100.mybicocca.domain.model.library.LibraryBookingAnswer
import it.attendance100.mybicocca.domain.model.library.LibraryBookingConstraints
import it.attendance100.mybicocca.domain.model.library.LibrarySeat
import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import it.attendance100.mybicocca.domain.model.library.LibrarySlot
import it.attendance100.mybicocca.domain.model.library.LibraryZone
import it.attendance100.mybicocca.domain.model.library.LibraryZoneColor
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.library.BookLibrarySeatUseCase
import it.attendance100.mybicocca.domain.usecase.library.ClearLibraryBookingDraftUseCase
import it.attendance100.mybicocca.domain.usecase.library.ClearLibrarySentBookingUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetAvailableSeatsUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibrariesUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryAgreementsUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryBookingConstraintsUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryPendingStateUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryZonesUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetPreferredLibraryCampusUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryCrowdingHistoryUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryLinkEndedUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryLinkedEmailUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryReservationsUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObservePendingLibraryActionUseCase
import it.attendance100.mybicocca.domain.usecase.library.RefreshLibraryReservationsUseCase
import it.attendance100.mybicocca.testing.InMemorySharedPreferences
import it.attendance100.mybicocca.testing.MainDispatcherRule
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryPage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import java.io.IOException
import java.net.SocketTimeoutException
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset

/**
 * The app is killed at the worst moments of a booking and started again. Each [Phone] is one run of
 * the app, from the account store to the view model; the next one gets only what was on disk.
 * The store hears of another active account ([active]) before the screen does ([shown]).
 */
class LibraryBookingProcessDeathTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val account = AccountId("acc-1")
    private val otherAccount = AccountId("acc-2")
    private val active = MutableStateFlow<AccountId?>(account)
    private val shown = MutableStateFlow<Account?>(null)
    private val email = "mario.rossi@campus.unimib.it"
    private val tomorrow = LocalDate.of(2026, 6, 16)
    private val api: AffluencesApi = mockk(relaxed = true)

    @Before
    fun setUp() {
        AppClock.clock = Clock.fixed(Instant.parse("2026-06-15T10:00:00Z"), ZoneOffset.UTC)
    }

    @After
    fun tearDown() {
        AppClock.clock = Clock.systemDefaultZone()
    }

    private inner class Phone(private val prefs: InMemorySharedPreferences = InMemorySharedPreferences()) {
        private val appScope = CoroutineScope(Dispatchers.Unconfined)
        val store = LibraryAccountStore(
            Lazy { prefs },
            mockk<ActiveAccountStore> { every { activeAccountId } returns active.filterNotNull() },
        )

        suspend fun signIn(linked: Boolean) {
            store.setApiKey("key")
            store.setLastCheckinAt(Instant.now(AppClock.clock))
            store.setLastSeenLatestBuild("20251217")
            if (linked) store.setSession(email, "auth")
        }

        fun start(): LibraryViewModel {
            val dao: LibraryReservationDao = mockk(relaxed = true) { every { observe(any()) } returns flowOf(emptyList()) }
            val repository = LibraryRepositoryImpl(api, dao, store, mockk(relaxed = true), appScope)
            val getZones: GetLibraryZonesUseCase = mockk { coEvery { this@mockk(any()) } returns listOf(zone) }
            val getAgreements: GetLibraryAgreementsUseCase = mockk { coEvery { this@mockk(any()) } returns emptyList() }
            val getConstraints: GetLibraryBookingConstraintsUseCase = mockk {
                coEvery { this@mockk(any(), any(), any()) } returns
                    LibraryBookingConstraints(listOf(tomorrow), listOf(LocalTime.of(14, 0)), listOf(120))
            }
            val getSeats: GetAvailableSeatsUseCase = mockk {
                coEvery { this@mockk(any(), any(), any(), any(), any()) } returns listOf(seat)
            }
            val getLibraries: GetLibrariesUseCase = mockk { coEvery { this@mockk() } returns listOf(library) }
            val observeAccount: ObserveActiveAccountUseCase = mockk { every { this@mockk() } returns shown }
            val observeAction: ObservePendingLibraryActionUseCase = mockk { every { this@mockk() } returns flowOf(null) }
            val preferredCampus: GetPreferredLibraryCampusUseCase = mockk { coEvery { this@mockk() } returns null }
            val history: ObserveLibraryCrowdingHistoryUseCase = mockk { every { this@mockk(any()) } returns flowOf(emptyMap()) }
            return LibraryViewModel(
                getLibraries, mockk(relaxed = true), mockk(relaxed = true), mockk(relaxed = true), mockk(relaxed = true),
                getZones, getAgreements, getConstraints, getSeats, BookLibrarySeatUseCase(repository),
                ObserveLibraryReservationsUseCase(repository), RefreshLibraryReservationsUseCase(repository),
                mockk(relaxed = true), mockk(relaxed = true), ObserveLibraryLinkedEmailUseCase(repository),
                ObserveLibraryLinkEndedUseCase(repository),
                mockk(relaxed = true), mockk(relaxed = true), mockk(relaxed = true), mockk(relaxed = true),
                observeAccount, observeAction, mockk(relaxed = true),
                GetLibraryPendingStateUseCase(repository), mockk(relaxed = true),
                ClearLibraryBookingDraftUseCase(repository), preferredCampus,
                mockk(relaxed = true), history, ClearLibrarySentBookingUseCase(repository),
            ).also { viewModel = it }
        }

        private var viewModel: LibraryViewModel? = null

        /** What is on disk is taken first: a killed process runs nothing more, not even its clean-up. */
        fun kill(): Phone {
            val left = prefs.afterProcessDeath()
            viewModel?.viewModelScope?.cancel()
            appScope.cancel()
            return Phone(left)
        }
    }

    private val library = Library(
        id = "lib-1",
        slug = "centrale",
        name = "Biblioteca Centrale",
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
    private val zone = LibraryZone(1, "Sala lettura", null, null, LibraryZoneColor.Verde)
    private val seat = LibrarySeat(
        resourceId = 10,
        name = "Posto 10",
        shortName = "10",
        hasPowerOutlet = false,
        description = null,
        noteRequired = false,
        noteLabel = null,
        slots = listOf(LibrarySlot(LocalTime.of(14, 0), 120, 1)),
    )
    private val booked = LibrarySentBooking(
        libraryName = "Biblioteca Centrale",
        zoneName = "Sala lettura",
        seatName = "10",
        date = tomorrow,
        startTime = LocalTime.of(14, 0),
        durationMinutes = 120,
        email = email,
        linked = true,
        answer = LibraryBookingAnswer.Confirmed,
        accountId = account,
        sentAt = Instant.parse("2026-06-15T10:00:00Z"),
    )

    /** The other account's, with its answer still missing and nobody told of it. */
    private val othersBooking = booked.copy(accountId = otherAccount, seatName = "11", linked = false, answer = null)

    private fun student(id: AccountId) = Account(
        id = id,
        username = email,
        displayName = "Mario Rossi",
        academic = AcademicIdentity(recordUserId = "u1", personId = 7L, fiscalCode = null, careers = emptyList()),
        learning = LearningIdentity(
            lmsUserId = 11,
            lmsUsername = email,
            locale = "it",
            isSiteAdmin = false,
            maxUploadFileSizeBytes = 0L,
            storageQuotaBytes = 0L,
        ),
        createdAt = Instant.EPOCH,
        lastUsedAt = Instant.EPOCH,
        lastSyncedAt = Instant.EPOCH,
    )

    private suspend fun LibraryAccountStore.awaitSentBooking(of: AccountId, expected: (LibrarySentBooking?) -> Boolean) =
        withTimeout(10_000) { while (!expected(sentBooking(of))) delay(10) }

    private suspend fun LibraryViewModel.bookSeat() {
        bookingEmail.first { it != null }
        startBooking(library)
        selectZone(zone)
        selectStartTime(LocalTime.of(14, 0))
        goToSeats()
        selectSeat(seat)
        submit()
    }

    private suspend fun LibraryViewModel.awaitPage(expected: (LibraryPage) -> Boolean) =
        withTimeout(10_000) { backStack.first { expected(it.last()) }.last() }

    @Test
    fun `an answer is shown and kept although the app is killed while the list is loading`() = runBlocking<Unit> {
        val phone = Phone().apply { signIn(linked = true) }
        coEvery { api.account.getMyReservations(any()) } returns AffluencesMyReservations(results = emptyList())
        val vm = phone.start()
        val answered = CompletableDeferred<Unit>()
        val listAsked = CompletableDeferred<Unit>()
        coEvery { api.account.getMyReservations(any()) } coAnswers {
            // The app also asks for the list when it starts, which may still be under way.
            if (answered.isCompleted) listAsked.complete(Unit)
            awaitCancellation()
        }
        coEvery { api.reservations.createReservation(10, any(), any()) } coAnswers {
            answered.complete(Unit)
            AffluencesReservationResult(success = "reservation_confirmed_send")
        }

        vm.bookSeat()
        withTimeout(10_000) { listAsked.await() }
        val afterwards = phone.kill()

        // The list cannot be loaded after the restart either.
        coEvery { api.account.getMyReservations(any()) } throws IOException("offline")
        val restarted = afterwards.start()
        restarted.onSheetOpened()
        assertThat(restarted.awaitPage { it != LibraryPage.Home }).isEqualTo(LibraryPage.Done(booked))

        restarted.finishBooking()
        assertThat(restarted.backStack.value).containsExactly(LibraryPage.Home)
        afterwards.store.awaitSentBooking(account) { it == null }
        coVerify(exactly = 1) { api.reservations.createReservation(any(), any(), any()) }
    }

    @Test
    fun `an answer is on the page while the list is still loading`() = runBlocking<Unit> {
        val phone = Phone().apply { signIn(linked = true) }
        coEvery { api.account.getMyReservations(any()) } returns AffluencesMyReservations(results = emptyList())
        val vm = phone.start()
        coEvery { api.account.getMyReservations(any()) } coAnswers { awaitCancellation() }
        coEvery { api.reservations.createReservation(10, any(), any()) } returns
            AffluencesReservationResult(success = "reservation_confirmed_send")

        vm.bookSeat()

        assertThat(vm.awaitPage { it != LibraryPage.Confirm }).isEqualTo(LibraryPage.Done(booked))
        phone.kill()
    }

    @Test
    fun `a killed app tells nothing about a booking refused for the app version`() = runBlocking<Unit> {
        val phone = Phone().apply { signIn(linked = true) }
        coEvery { api.account.getMyReservations(any()) } returns AffluencesMyReservations(results = emptyList())
        val vm = phone.start()
        coEvery { api.reservations.createReservation(10, any(), any()) } throws
            AffluencesException(400, AffluencesException.INVALID_VERSION, "Invalid version")
        val renewing = CompletableDeferred<Unit>()
        coEvery { api.account.checkIn(any()) } coAnswers {
            renewing.complete(Unit)
            awaitCancellation()
        }

        vm.bookSeat()
        withTimeout(10_000) { renewing.await() }
        val afterwards = phone.kill()

        assertThat(afterwards.store.sentBooking(account)).isNull()
        coEvery { api.account.checkIn(any()) } returns AffluencesCheckin(apiKey = "key", latestBuild = "20260601")
        val listAsked = CompletableDeferred<Unit>()
        val restarted = afterwards.start()
        coEvery { api.account.getMyReservations(any()) } coAnswers {
            listAsked.complete(Unit)
            AffluencesMyReservations(results = emptyList())
        }
        restarted.onSheetOpened()
        withTimeout(10_000) { listAsked.await() }
        assertThat(restarted.backStack.value).containsExactly(LibraryPage.Home)
    }

    @Test
    fun `an unclear answer is told again after the app is killed on its page`() = runBlocking<Unit> {
        val phone = Phone().apply { signIn(linked = true) }
        coEvery { api.account.getMyReservations(any()) } returns AffluencesMyReservations(results = emptyList())
        val vm = phone.start()
        coEvery { api.reservations.createReservation(10, any(), any()) } returns
            AffluencesReservationResult(success = "something_new")

        vm.bookSeat()
        vm.awaitPage { it is LibraryPage.BookingUnclear }
        val restarted = phone.kill().start()
        restarted.onSheetOpened()

        assertThat(restarted.awaitPage { it != LibraryPage.Home })
            .isEqualTo(LibraryPage.BookingUnclear(booked.copy(answer = null)))
    }

    @Test
    fun `leaving the answer forgets the booking of the account that made it, whichever is active by then`() = runBlocking<Unit> {
        val phone = Phone().apply { signIn(linked = true) }
        phone.store.setSentBooking(otherAccount, othersBooking)
        coEvery { api.account.getMyReservations(any()) } returns AffluencesMyReservations(results = emptyList())
        coEvery { api.reservations.createReservation(10, any(), any()) } returns
            AffluencesReservationResult(success = "reservation_confirmed_send")
        val vm = phone.start()
        vm.bookSeat()
        vm.awaitPage { it is LibraryPage.Done }

        active.value = otherAccount
        vm.finishBooking()

        phone.store.awaitSentBooking(account) { it == null }
        assertThat(phone.store.sentBooking(otherAccount)).isEqualTo(othersBooking)
        phone.kill()
    }

    @Test
    fun `an answer that comes after a switch of accounts waits for the account that booked`() = runBlocking<Unit> {
        shown.value = student(account)
        val phone = Phone().apply { signIn(linked = true) }
        phone.store.setSentBooking(otherAccount, othersBooking)
        coEvery { api.account.getMyReservations(any()) } returns AffluencesMyReservations(results = emptyList())
        val out = CompletableDeferred<Unit>()
        val answer = CompletableDeferred<AffluencesReservationResult>()
        coEvery { api.reservations.createReservation(10, any(), any()) } coAnswers {
            out.complete(Unit)
            answer.await()
        }
        val vm = phone.start()
        vm.bookSeat()
        withTimeout(10_000) { out.await() }

        active.value = otherAccount
        shown.value = student(otherAccount)
        withTimeout(10_000) { vm.submitting.first { !it } }
        vm.onSheetOpened()
        assertThat(vm.awaitPage { it != LibraryPage.Home }).isEqualTo(LibraryPage.BookingUnclear(othersBooking))

        answer.complete(AffluencesReservationResult(success = "reservation_confirmed_send"))
        phone.store.awaitSentBooking(account) { it == booked }
        assertThat(vm.backStack.value).containsExactly(LibraryPage.Home, LibraryPage.BookingUnclear(othersBooking)).inOrder()
        vm.finishBooking()
        phone.store.awaitSentBooking(otherAccount) { it == null }
        assertThat(phone.store.sentBooking(account)).isEqualTo(booked)

        active.value = account
        shown.value = student(account)
        vm.onSheetOpened()
        assertThat(vm.awaitPage { it != LibraryPage.Home }).isEqualTo(LibraryPage.Done(booked))
        phone.kill()
    }

    @Test
    fun `an answer that comes while its booking is told as unclear is told next`() = runBlocking<Unit> {
        shown.value = student(account)
        val phone = Phone().apply { signIn(linked = false) }
        val out = CompletableDeferred<Unit>()
        val answer = CompletableDeferred<AffluencesReservationResult>()
        coEvery { api.reservations.createReservation(10, any(), any()) } coAnswers {
            out.complete(Unit)
            answer.await()
        }
        val vm = phone.start()
        vm.bookSeat()
        withTimeout(10_000) { out.await() }
        listOf(otherAccount, account).forEach {
            active.value = it
            shown.value = student(it)
        }
        withTimeout(10_000) { vm.submitting.first { !it } }
        vm.onSheetOpened()
        vm.awaitPage { it is LibraryPage.BookingUnclear }

        answer.complete(AffluencesReservationResult(success = "reservation_confirm_request_send"))
        phone.store.awaitSentBooking(account) { it?.answer == LibraryBookingAnswer.AwaitingEmailConfirmation }
        vm.finishBooking()
        vm.onSheetOpened()

        assertThat(vm.awaitPage { it != LibraryPage.Home }).isInstanceOf(LibraryPage.BookingEmailConfirm::class.java)
        phone.kill()
    }

    @Test
    fun `a lost answer is told after a kill whichever comes first, the sheet or the account`() = runBlocking<Unit> {
        shown.value = student(account)
        var phone = Phone().apply { signIn(linked = false) }
        coEvery { api.reservations.createReservation(10, any(), any()) } throws SocketTimeoutException("timeout")
        val vm = phone.start()
        vm.bookSeat()
        vm.awaitPage { it is LibraryPage.BookingUnclear }

        val sheet: (LibraryViewModel) -> Unit = { it.onSheetOpened() }
        val stored: (LibraryViewModel) -> Unit = { active.value = account }
        val told: (LibraryViewModel) -> Unit = { shown.value = student(account) }
        listOf(
            listOf(sheet, stored, told),
            listOf(sheet, told, stored),
            listOf(stored, sheet, told),
            listOf(told, sheet, stored),
            listOf(stored, told, sheet),
            listOf(told, stored, sheet),
        ).forEach { order ->
            phone = phone.kill()
            active.value = null
            shown.value = null
            val restarted = phone.start()

            order.forEach { it(restarted) }

            assertThat(restarted.awaitPage { it != LibraryPage.Home })
                .isEqualTo(LibraryPage.BookingUnclear(booked.copy(linked = false, answer = null)))
        }
        phone.kill()
    }
}
