package it.attendance100.mybicocca.domain.usecase.library

import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.domain.model.library.Library
import it.attendance100.mybicocca.domain.model.library.LibraryBookingOutcome
import it.attendance100.mybicocca.domain.model.library.LibrarySeat
import it.attendance100.mybicocca.domain.model.library.LibraryZone
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import java.time.LocalDate
import java.time.LocalTime
import javax.inject.Inject

/**
 * Submits the Biblioteca booking wizard: books the chosen seat slot (authenticated when linked,
 * or anonymously on first booking) and returns whether the booking is already confirmed, awaits
 * email confirmation, or is unclear. An unclear one is not timed as a success.
 */
class BookLibrarySeatUseCase @Inject constructor(
    private val repository: LibraryRepository,
) {
    suspend operator fun invoke(
        library: Library,
        zone: LibraryZone,
        seat: LibrarySeat,
        date: LocalDate,
        startTime: LocalTime,
        durationMinutes: Int,
        email: String,
        note: String?,
        phone: String? = null,
    ): LibraryBookingOutcome {
        val span = Telemetry.start(Journey.LIBRARY_BOOK)
        return try {
            repository.bookSeat(library, zone, seat, date, startTime, durationMinutes, email, note, phone).also {
                span.stop(it.telemetryOutcome())
            }
        } catch (cause: Throwable) {
            span.fail(cause)
            throw cause
        }
    }

    private fun LibraryBookingOutcome.telemetryOutcome(): Outcome = when (this) {
        is LibraryBookingOutcome.Unclear -> cause?.let(Telemetry::outcomeOf) ?: Outcome.UNKNOWN
        else -> Outcome.OK
    }
}
