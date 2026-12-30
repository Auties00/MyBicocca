package it.attendance100.mybicocca.domain.usecase.library

import it.attendance100.mybicocca.domain.repository.LibraryRepository
import kotlinx.coroutines.flow.Flow
import javax.inject.Inject

/** Streams whether the linked e-mail has to be verified again before the bookings update. */
class ObserveLibraryLinkEndedUseCase @Inject constructor(
    private val repository: LibraryRepository,
) {
    operator fun invoke(): Flow<Boolean> = repository.observeLinkEnded()
}
