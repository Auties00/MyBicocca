package it.attendance100.mybicocca.domain.usecase.sync

import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.domain.model.sync.SavedDataShown
import it.attendance100.mybicocca.domain.repository.SavedDataRepository
import kotlinx.coroutines.flow.Flow
import javax.inject.Inject

/** Streams how old the saved data on screen is, for the kinds whose last read failed. */
class ObserveSavedDataShownUseCase @Inject constructor(
    private val repository: SavedDataRepository,
) {
    operator fun invoke(): Flow<Map<SavedData, SavedDataShown>> = repository.observeShown()
}
