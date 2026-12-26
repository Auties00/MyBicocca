package it.attendance100.mybicocca.domain.usecase.library

import it.attendance100.mybicocca.domain.repository.LibraryRepository
import javax.inject.Inject

/** Forgets the booking whose answer never came, once the student has been told about it. */
class ClearLibrarySentBookingUseCase @Inject constructor(
    private val repository: LibraryRepository,
) {
    suspend operator fun invoke() = repository.clearSentBooking()
}
