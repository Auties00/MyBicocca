package it.attendance100.mybicocca.domain.usecase.library

import it.attendance100.mybicocca.core.observability.Journey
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
 * or anonymously on first booking) and returns whether the booking is already confirmed or awaits
 * email confirmation.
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
    ): LibraryBookingOutcome = Telemetry.trace(Journey.LIBRARY_BOOK) {
        repository.bookSeat(library, zone, seat, date, startTime, durationMinutes, email, note, phone)
    }
}
