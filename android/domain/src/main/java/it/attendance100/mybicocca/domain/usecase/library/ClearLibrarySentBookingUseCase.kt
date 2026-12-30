package it.attendance100.mybicocca.domain.usecase.library

import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import javax.inject.Inject

/** Forgets a booking once the student has been told what became of it. */
class ClearLibrarySentBookingUseCase @Inject constructor(
    private val repository: LibraryRepository,
) {
    suspend operator fun invoke(booking: LibrarySentBooking) = repository.clearSentBooking(booking)
}
