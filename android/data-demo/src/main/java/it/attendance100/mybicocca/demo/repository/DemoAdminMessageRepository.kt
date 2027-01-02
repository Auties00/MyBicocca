package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.domain.model.admin.AdminMessage
import it.attendance100.mybicocca.domain.repository.admin.AdminMessageRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import javax.inject.Inject
import javax.inject.Singleton

/** No announcement: the real ones come from a server. */
@Singleton
class DemoAdminMessageRepository @Inject constructor() : AdminMessageRepository {
    override fun observeMessage(): Flow<AdminMessage?> = flowOf(null)
    override suspend fun dismissMessage(id: String) = Unit
    override suspend fun fetch() = Unit
}
