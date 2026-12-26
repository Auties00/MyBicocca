package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.domain.model.sync.SavedDataShown
import it.attendance100.mybicocca.domain.repository.SavedDataRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import javax.inject.Inject

/** The demo always answers. */
class DemoSavedDataRepository @Inject constructor() : SavedDataRepository {
    override fun observeShown(): Flow<Map<SavedData, SavedDataShown>> = flowOf(emptyMap())
}
