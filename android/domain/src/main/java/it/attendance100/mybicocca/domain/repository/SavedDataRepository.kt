package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.domain.model.sync.SavedDataShown
import kotlinx.coroutines.flow.Flow

interface SavedDataRepository {
    /** The kinds that now come from the phone because their last read failed. */
    fun observeShown(): Flow<Map<SavedData, SavedDataShown>>
}
