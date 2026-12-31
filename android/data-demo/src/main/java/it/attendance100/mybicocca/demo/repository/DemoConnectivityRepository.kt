package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.domain.repository.ConnectivityRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import javax.inject.Inject
import javax.inject.Singleton

/** Always online: the demo has everything with it, and the real one asks a server to find out. */
@Singleton
class DemoConnectivityRepository @Inject constructor() : ConnectivityRepository {
    override fun observe(): Flow<Boolean> = flowOf(true)
}
