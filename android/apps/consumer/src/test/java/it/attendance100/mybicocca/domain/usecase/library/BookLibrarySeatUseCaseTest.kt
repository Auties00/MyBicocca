package it.attendance100.mybicocca.domain.usecase.library

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.mockk
import it.attendance100.mybicocca.core.observability.Attr
import it.attendance100.mybicocca.core.observability.ErrorInfo
import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.domain.model.library.LibraryBookingOutcome
import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import it.attendance100.mybicocca.testing.RecordingTelemetrySink
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.time.LocalDate
import java.time.LocalTime

/** Coverage for how [BookLibrarySeatUseCase] reports the end of a booking. */
class BookLibrarySeatUseCaseTest {

    private val repository: LibraryRepository = mockk()
    private val sink = RecordingTelemetrySink(ErrorInfo(Outcome.TIMEOUT, Service.AFFLUENCES))

    @Before
    fun setUp() {
        Telemetry.resetForTest()
        Telemetry.clock = { 0L }
        Telemetry.sink = sink
    }

    @After
    fun tearDown() {
        Telemetry.resetForTest()
    }

    private suspend fun book() = BookLibrarySeatUseCase(repository)(
        library = mockk(),
        zone = mockk(),
        seat = mockk(),
        date = LocalDate.of(2026, 6, 18),
        startTime = LocalTime.of(14, 0),
        durationMinutes = 120,
        email = "mario.rossi@campus.unimib.it",
        note = null,
    )

    private val booking = LibrarySentBooking(
        libraryName = "Biblioteca Centrale",
        zoneName = "Sala lettura",
        seatName = "10",
        date = LocalDate.of(2026, 6, 18),
        startTime = LocalTime.of(14, 0),
        durationMinutes = 120,
        email = "mario.rossi@campus.unimib.it",
        linked = true,
    )

    private fun lastOutcome() = sink.journeys(Journey.LIBRARY_BOOK.id).last().attributes[Attr.OUTCOME]

    @Test
    fun `an unclear booking is not timed as a success`() = runTest {
        coEvery { repository.bookSeat(any(), any(), any(), any(), any(), any(), any(), any(), any()) } returnsMany listOf(
            LibraryBookingOutcome.Confirmed(booking, "1"),
            LibraryBookingOutcome.Unclear(booking, cause = IOException("timeout")),
            LibraryBookingOutcome.Unclear(booking),
        )

        book()
        assertThat(lastOutcome()).isEqualTo(Outcome.OK.id)
        book()
        assertThat(lastOutcome()).isEqualTo(Outcome.TIMEOUT.id)
        book()
        assertThat(lastOutcome()).isEqualTo(Outcome.UNKNOWN.id)
    }
}
