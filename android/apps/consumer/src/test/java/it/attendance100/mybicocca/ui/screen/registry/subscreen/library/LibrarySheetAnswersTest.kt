package it.attendance100.mybicocca.ui.screen.registry.subscreen.library

import android.content.Context
import android.provider.Settings
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.LocalHapticManager
import it.attendance100.mybicocca.core.os.LocalIsTestEnvironment
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.library.Library
import it.attendance100.mybicocca.domain.model.library.LibraryBookingAnswer
import it.attendance100.mybicocca.domain.model.library.LibraryBookingConstraints
import it.attendance100.mybicocca.domain.model.library.LibraryBookingOutcome
import it.attendance100.mybicocca.domain.model.library.LibraryCatalog
import it.attendance100.mybicocca.domain.model.library.LibraryLiveStatus
import it.attendance100.mybicocca.domain.model.library.LibrarySeat
import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import it.attendance100.mybicocca.domain.model.library.LibrarySlot
import it.attendance100.mybicocca.domain.model.library.LibraryZone
import it.attendance100.mybicocca.domain.model.library.LibraryZoneColor
import it.attendance100.mybicocca.domain.model.library.LibraryZoneId
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.library.BookLibrarySeatUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetAvailableSeatsUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibrariesUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryAgreementsUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryBookingConstraintsUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryLiveStatusUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryPendingStateUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryZonesUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetPreferredLibraryCampusUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryCrowdingHistoryUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryLinkEndedUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryLinkedEmailUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObserveLibraryReservationsUseCase
import it.attendance100.mybicocca.domain.usecase.library.ObservePendingLibraryActionUseCase
import it.attendance100.mybicocca.domain.usecase.library.RefreshLibraryReservationsUseCase
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.rememberAppSnackbarController
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryPage
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import kotlinx.coroutines.flow.flowOf
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.IOException
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/** What the Biblioteca sheet shows when Affluences leaves something open: a booking or its hours. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class LibrarySheetAnswersTest {

    @get:Rule
    val compose = createComposeRule()

    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val today = LocalDate.of(2026, 6, 18)
    private val email = "mario.rossi@campus.unimib.it"

    private val getLibraries: GetLibrariesUseCase = mockk()
    private val getLiveStatus: GetLibraryLiveStatusUseCase = mockk()
    private val getZones: GetLibraryZonesUseCase = mockk()
    private val getAgreements: GetLibraryAgreementsUseCase = mockk()
    private val getConstraints: GetLibraryBookingConstraintsUseCase = mockk()
    private val getAvailableSeats: GetAvailableSeatsUseCase = mockk()
    private val bookSeat: BookLibrarySeatUseCase = mockk()
    private val refreshReservations: RefreshLibraryReservationsUseCase = mockk(relaxed = true)

    private val seat = LibrarySeat(
        resourceId = 10,
        name = "Posto 10",
        shortName = "10",
        hasPowerOutlet = false,
        description = null,
        noteRequired = false,
        noteLabel = null,
        slots = SEAT_SLOTS,
    )
    private val zone = LibraryZone(1, "Sala lettura", null, null, LibraryZoneColor.Verde)

    @Before
    fun setUp() {
        // The looping pictures of the sheet would never let the test settle.
        Settings.Global.putFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        setClock(today.atTime(21, 30))
    }

    @After
    fun tearDown() {
        AppClock.clock = Clock.systemDefaultZone()
    }

    private fun setClock(now: LocalDateTime) {
        AppClock.clock = Clock.fixed(now.atZone(LibraryZoneId).toInstant(), LibraryZoneId)
    }

    private fun library() = Library(
        id = LibraryCatalog.CENTRALE_ID,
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
        liveStatus = LibraryLiveStatus(
            isOpen = true,
            statusText = "Aperta fino alle 22:00",
            occupancyPercentage = 55,
            crowdLevel = null,
            todayForecast = emptyList(),
            answeredAt = today.atTime(21, 30),
            closesAt = today.atTime(22, 0),
        ),
    )

    @Test
    fun an_ended_link_says_so_and_leads_to_verifying_the_email_again() {
        val vm = viewModel(linkedEmail = email, linkEnded = true)
        show(vm)
        compose.waitForIdle()

        compose.onNodeWithText(context.getString(R.string.library_link_ended)).assertIsDisplayed()
        compose.onNodeWithText(context.getString(R.string.link_again_action)).performClick()
        compose.waitForIdle()
        assertThat(vm.backStack.value.last()).isInstanceOf(LibraryPage.Login::class.java)
    }

    private fun sentBooking(linked: Boolean) = LibrarySentBooking(
        libraryName = "Biblioteca Centrale",
        zoneName = "Sala lettura",
        seatName = "10",
        date = today.plusDays(1),
        startTime = LocalTime.of(14, 0),
        durationMinutes = 120,
        email = email,
        linked = linked,
    )

    private fun viewModel(
        linkedEmail: String?,
        stored: LibrarySentBooking? = null,
        linkEnded: Boolean = false,
    ): LibraryViewModel {
        coEvery { getLibraries() } returns listOf(library())
        coEvery { getLiveStatus(any()) } throws IOException("offline")
        val observeReservations: ObserveLibraryReservationsUseCase = mockk { every { this@mockk() } returns flowOf(emptyList()) }
        val observeLinkedEmail: ObserveLibraryLinkedEmailUseCase = mockk { every { this@mockk() } returns flowOf(linkedEmail) }
        val observeLinkEnded: ObserveLibraryLinkEndedUseCase = mockk { every { this@mockk() } returns flowOf(linkEnded) }
        val observeAccount: ObserveActiveAccountUseCase = mockk { every { this@mockk() } returns flowOf(null) }
        val observeAction: ObservePendingLibraryActionUseCase = mockk { every { this@mockk() } returns flowOf(null) }
        val pendingState: GetLibraryPendingStateUseCase = mockk {
            coEvery { pendingValidation() } returns null
            coEvery { bookingDraft() } returns null
            coEvery { sentBooking() } returns stored
        }
        val preferredCampus: GetPreferredLibraryCampusUseCase = mockk { coEvery { this@mockk() } returns null }
        val history: ObserveLibraryCrowdingHistoryUseCase = mockk { every { this@mockk(any()) } returns flowOf(emptyMap()) }
        return LibraryViewModel(
            getLibraries, mockk(relaxed = true), mockk(relaxed = true), getLiveStatus, mockk(relaxed = true), getZones,
            getAgreements, getConstraints, getAvailableSeats, bookSeat, observeReservations,
            refreshReservations, mockk(relaxed = true), mockk(relaxed = true), observeLinkedEmail, observeLinkEnded,
            mockk(relaxed = true), mockk(relaxed = true), mockk(relaxed = true), mockk(relaxed = true),
            observeAccount, observeAction, mockk(relaxed = true),
            pendingState, mockk(relaxed = true), mockk(relaxed = true), preferredCampus,
            mockk(relaxed = true), history, mockk(relaxed = true),
        )
    }

    private fun show(vm: LibraryViewModel) {
        compose.setContent {
            CompositionLocalProvider(
                LocalHapticManager provides mockk(relaxed = true),
                LocalAppSnackbarController provides rememberAppSnackbarController(),
                LocalDeviceType provides DeviceType.Phone,
                LocalIsTestEnvironment provides true,
            ) {
                BicoccaTheme(dark = false) { LibraryPage(viewModel = vm) }
            }
        }
        compose.waitForIdle()
    }

    private fun bookUnclear(linked: Boolean): LibraryViewModel {
        val tomorrow = today.plusDays(1)
        coEvery { getZones(any()) } returns listOf(zone)
        coEvery { getAgreements(any()) } returns emptyList()
        coEvery { getConstraints(any(), any(), any()) } returns
            LibraryBookingConstraints(listOf(tomorrow), listOf(LocalTime.of(14, 0)), listOf(120))
        coEvery { getAvailableSeats(any(), any(), any(), any(), any()) } returns listOf(seat)
        coEvery { bookSeat(any(), any(), any(), any(), any(), any(), any(), any(), any()) } returns
            LibraryBookingOutcome.Unclear(sentBooking(linked))
        val vm = viewModel(linkedEmail = email)
        show(vm)
        compose.runOnUiThread {
            vm.startBooking(library())
            vm.selectZone(zone)
            vm.selectStartTime(LocalTime.of(14, 0))
            vm.goToSeats()
            vm.selectSeat(seat)
        }
        compose.waitForIdle()
        compose.runOnUiThread { vm.submit() }
        compose.waitForIdle()
        return vm
    }

    @Test
    fun a_linked_student_is_sent_to_the_bookings_after_an_unclear_booking() {
        val vm = bookUnclear(linked = true)

        compose.onNodeWithTag(LibraryTestTags.BOOKING_UNCLEAR_PAGE).assertIsDisplayed()
        compose.onNodeWithText("Il posto potrebbe non essere prenotato").assertIsDisplayed()
        compose.onNodeWithText(context.getString(R.string.library_booking_unclear_linked_body)).assertIsDisplayed()
        compose.onNodeWithText("Posto prenotato").assertDoesNotExist()
        compose.onNodeWithTag(LibraryTestTags.BOOKING_EMAIL_CONFIRM_OPEN_MAIL).assertDoesNotExist()

        compose.onNodeWithTag(LibraryTestTags.BOOKING_UNCLEAR_BOOKINGS).performClick()
        compose.waitForIdle()

        assertThat(vm.backStack.value).containsExactly(LibraryPage.Home, LibraryPage.Bookings).inOrder()
        coVerify(exactly = 1) { bookSeat(any(), any(), any(), any(), any(), any(), any(), any(), any()) }
    }

    @Test
    fun a_student_without_a_linked_email_is_sent_to_the_inbox() {
        bookUnclear(linked = false)

        compose.onNodeWithText("Il posto potrebbe non essere prenotato").assertIsDisplayed()
        compose.onNodeWithText(context.getString(R.string.library_booking_unclear_body, email)).assertIsDisplayed()
        compose.onNodeWithTag(LibraryTestTags.BOOKING_EMAIL_CONFIRM_OPEN_MAIL).assertExists()
    }

    @Test
    fun a_booking_cut_short_by_the_app_being_closed_is_told_when_the_sheet_opens() {
        show(viewModel(linkedEmail = email, stored = sentBooking(linked = true)))

        compose.onNodeWithText("Il posto potrebbe non essere prenotato").assertIsDisplayed()
        compose.onNodeWithText("Biblioteca Centrale · Sala lettura · 10").assertIsDisplayed()
    }

    @Test
    fun a_booking_answered_just_before_the_app_was_closed_is_shown_although_the_list_cannot_be_loaded() {
        coEvery { refreshReservations() } throws IOException("offline")
        show(viewModel(linkedEmail = email, stored = sentBooking(linked = true).copy(answer = LibraryBookingAnswer.Confirmed)))

        compose.onNodeWithText("Posto prenotato").assertIsDisplayed()
        compose.onNodeWithText("Biblioteca Centrale · Sala lettura · 10").assertIsDisplayed()
    }

    @Test
    fun a_library_card_stops_saying_open_at_closing_time() {
        val vm = viewModel(linkedEmail = email)
        show(vm)
        compose.onNodeWithTag(LibraryTestTags.HOME_LIBRARIES_CARD).performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Aperta fino alle 22:00").assertIsDisplayed()

        coEvery { getLibraries() } throws IOException("offline")
        setClock(today.atTime(22, 0))
        compose.runOnUiThread { vm.refreshLibraries() }
        // The card reads the time again after a delay, which runs on Compose's test clock.
        compose.mainClock.advanceTimeBy(60_000)
        compose.waitForIdle()

        compose.onNodeWithTag(LibraryTestTags.library(LibraryCatalog.CENTRALE_ID)).assertIsDisplayed()
        compose.onNodeWithText("Aperta fino alle 22:00").assertDoesNotExist()
    }

    private companion object {
        val SEAT_SLOTS = listOf(LibrarySlot(LocalTime.of(14, 0), 120, 1))
    }
}
