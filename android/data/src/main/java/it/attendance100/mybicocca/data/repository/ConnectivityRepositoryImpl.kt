package it.attendance100.mybicocca.data.repository

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.data.network.OwnWay
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.repository.ConnectivityRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Tracks online state through a default-network callback (not a per-NetworkRequest one) so
 * onLost fires only when the network the app actually routes through is gone with no
 * replacement: losing Wi-Fi while cellular is still up switches the default without ever
 * reporting offline.
 *
 * A default network that isn't VALIDATED may work all the same, so Android's word alone doesn't
 * make the app offline: it asks its [OwnWay], and again while that fails. A captive portal that
 * hasn't been passed fails it and reads as offline.
 */
@Singleton
class ConnectivityRepositoryImpl @Inject constructor(
    @ApplicationContext context: Context,
    @ApplicationScope scope: CoroutineScope,
    private val ownWay: OwnWay,
) : ConnectivityRepository {
    private val connectivityManager =
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val defaultNetwork = MutableStateFlow(currentNetwork())

    /** Changes only once something is known: a network that was just joined isn't proven at first. */
    private val _isOnline = MutableStateFlow(defaultNetwork.value != null)

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
            defaultNetwork.value = DefaultNetwork(network, caps.hasValidatedInternet())
        }

        override fun onLost(network: Network) {
            defaultNetwork.value = null
        }

        override fun onUnavailable() {
            defaultNetwork.value = null
        }
    }

    init {
        connectivityManager.registerDefaultNetworkCallback(callback)
        scope.launch {
            defaultNetwork.collectLatest { network ->
                if (network?.isProven == false) awaitOwnWay()
                _isOnline.value = network != null
            }
        }
    }

    override fun observe(): Flow<Boolean> = _isOnline.asStateFlow()

    /** Returns once the app gets through. */
    private suspend fun awaitOwnWay() {
        var pause = PAUSE_MS
        while (!ownWay.isOpen()) {
            _isOnline.value = false
            delay(pause)
            pause = minOf(pause * 2, LONGEST_PAUSE_MS)
        }
    }

    private fun currentNetwork(): DefaultNetwork? {
        val network = connectivityManager.activeNetwork ?: return null
        val caps = connectivityManager.getNetworkCapabilities(network) ?: return null
        return DefaultNetwork(network, caps.hasValidatedInternet())
    }

    private fun NetworkCapabilities.hasValidatedInternet(): Boolean =
        hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)

    private data class DefaultNetwork(val network: Network, val isProven: Boolean)

    private companion object {
        const val PAUSE_MS = 3_000L
        const val LONGEST_PAUSE_MS = 15_000L
    }
}
