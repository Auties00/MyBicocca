package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.repository.DeepLinkRepository
import kotlinx.coroutines.flow.Flow
import javax.inject.Inject

/**
 * Hands calendar files opened or shared with the app to the shell, which opens the import on them.
 * Invoked by the activity, where the intent lands.
 */
class SubmitCalendarImportUseCase @Inject constructor(
    private val repository: DeepLinkRepository,
) {
    operator fun invoke(uris: List<String>) {
        if (uris.isNotEmpty()) repository.submitCalendarImport(uris)
    }
}

/** The calendar files waiting to be imported, or null. */
class ObservePendingCalendarImportUseCase @Inject constructor(
    private val repository: DeepLinkRepository,
) {
    operator fun invoke(): Flow<List<String>?> = repository.observePendingCalendarImport()
}

/** Clears the pending files once the import has opened on them. */
class ConsumeCalendarImportUseCase @Inject constructor(
    private val repository: DeepLinkRepository,
) {
    operator fun invoke() = repository.consumeCalendarImport()
}
