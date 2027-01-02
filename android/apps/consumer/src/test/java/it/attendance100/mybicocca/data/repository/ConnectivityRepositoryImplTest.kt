package it.attendance100.mybicocca.data.repository

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET
import android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import it.attendance100.mybicocca.data.network.OwnWay
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowNetwork
import org.robolectric.shadows.ShadowNetworkCapabilities

/** When the app counts as online, on networks that Android has confirmed and on others. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ConnectivityRepositoryImplTest {

    private val manager = ApplicationProvider.getApplicationContext<Context>()
        .getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val ownWay = mockk<OwnWay>()
    private val confirmed = capabilities(NET_CAPABILITY_INTERNET, NET_CAPABILITY_VALIDATED)
    private val unconfirmed = capabilities(NET_CAPABILITY_INTERNET)

    private fun capabilities(vararg all: Int) = ShadowNetworkCapabilities.newInstance().also { caps ->
        shadowOf(caps).run { all.forEach(::addCapability) }
    }

    private fun TestScope.repository(caps: NetworkCapabilities): ConnectivityRepositoryImpl {
        shadowOf(manager).setNetworkCapabilities(manager.activeNetwork, caps)
        return ConnectivityRepositoryImpl(ApplicationProvider.getApplicationContext(), backgroundScope, ownWay).also { runCurrent() }
    }

    private fun tell(tell: ConnectivityManager.NetworkCallback.() -> Unit) =
        shadowOf(manager).networkCallbacks.toList().forEach(tell)

    private suspend fun ConnectivityRepositoryImpl.isOnline() = observe().first()

    @Test
    fun `a network that Android has confirmed is believed without asking`() = runTest {
        assertThat(repository(confirmed).isOnline()).isTrue()

        coVerify(exactly = 0) { ownWay.isOpen() }
    }

    @Test
    fun `a network that Android could not confirm counts when the app gets through`() = runTest {
        coEvery { ownWay.isOpen() } returns true

        assertThat(repository(unconfirmed).isOnline()).isTrue()

        // Proven once, it isn't asked again.
        advanceTimeBy(600_000)
        coVerify(exactly = 1) { ownWay.isOpen() }
    }

    @Test
    fun `a captive portal is offline until the app gets through`() = runTest {
        var isPassed = false
        coEvery { ownWay.isOpen() } answers { isPassed }
        val repository = repository(unconfirmed)
        assertThat(repository.isOnline()).isFalse()

        advanceTimeBy(60_000)
        assertThat(repository.isOnline()).isFalse()

        isPassed = true
        advanceTimeBy(15_001)
        assertThat(repository.isOnline()).isTrue()
    }

    @Test
    fun `what Android says next counts at once, also while the app is still asking`() = runTest {
        var round = 0
        coEvery { ownWay.isOpen() } coAnswers { if (round++ == 0) false else awaitCancellation() }
        val repository = repository(unconfirmed)
        advanceTimeBy(5_000)
        assertThat(repository.isOnline()).isFalse()

        tell { onCapabilitiesChanged(NETWORK, confirmed) }
        runCurrent()
        assertThat(repository.isOnline()).isTrue()

        tell { onCapabilitiesChanged(NETWORK, unconfirmed) }
        runCurrent()
        assertThat(repository.isOnline()).isTrue()
        tell { onLost(NETWORK) }
        runCurrent()
        assertThat(repository.isOnline()).isFalse()
    }

    @Test
    fun `without a network the app is offline and asks nobody`() = runTest {
        val repository = repository(confirmed)

        tell { onLost(NETWORK) }
        advanceTimeBy(60_000)

        assertThat(repository.isOnline()).isFalse()
        coVerify(exactly = 0) { ownWay.isOpen() }
    }

    @Test
    fun `a network that was just joined counts once it is proven, not before`() = runTest {
        var isOpen = false
        coEvery { ownWay.isOpen() } answers { isOpen }
        val repository = repository(confirmed)
        tell { onLost(NETWORK) }
        runCurrent()

        tell { onCapabilitiesChanged(NETWORK, unconfirmed) }
        runCurrent()
        assertThat(repository.isOnline()).isFalse()

        isOpen = true
        tell { onCapabilitiesChanged(NETWORK, confirmed) }
        runCurrent()
        assertThat(repository.isOnline()).isTrue()
    }

    @Test
    fun `a working network that loses Android's word stays online`() = runTest {
        coEvery { ownWay.isOpen() } returns true
        val repository = repository(confirmed)

        tell { onCapabilitiesChanged(NETWORK, unconfirmed) }
        runCurrent()

        assertThat(repository.isOnline()).isTrue()
    }

    private companion object {
        val NETWORK: Network = ShadowNetwork.newInstance(7)
    }
}
