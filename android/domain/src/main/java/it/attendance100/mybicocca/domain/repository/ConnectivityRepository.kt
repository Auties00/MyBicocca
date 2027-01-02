package it.attendance100.mybicocca.domain.repository

import kotlinx.coroutines.flow.Flow

/**
 * Hot stream of whether the app currently has a connection: a default network that the system has
 * confirmed to reach the internet, or on which the app got through itself, so a captive portal
 * reads as offline. Backed by an app-scoped default-network callback.
 */
interface ConnectivityRepository {
    fun observe(): Flow<Boolean>
}
