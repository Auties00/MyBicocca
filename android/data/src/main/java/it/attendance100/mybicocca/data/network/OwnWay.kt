package it.attendance100.mybicocca.data.network

import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ProcessLifecycleOwner
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import javax.inject.Inject
import kotlin.coroutines.resume

/**
 * Asks whether the app gets through on a network that Android hasn't proven. A firewall, a filtering
 * DNS or a VPN may keep Android's own check from its answer and still let the app through. Any
 * answer over TLS will do: the login page of a captive portal can't give one.
 */
class OwnWay @Inject constructor() {
    private val client by lazy { OkHttpClient.Builder().followRedirects(false).build() }

    /** Asks once the app is in front, so that nothing goes on while nobody looks. */
    suspend fun isOpen(): Boolean {
        ProcessLifecycleOwner.get().lifecycle.currentStateFlow.first { it.isAtLeast(Lifecycle.State.STARTED) }
        // A connection kept from another network says nothing about this one.
        client.connectionPool.evictAll()
        // The app's own server first; E-Learning is asked only when that doesn't answer, which may be down.
        return answers("https://web.mybicocca.it/_app/version.json") || answers("https://elearning.unimib.it/robots.txt")
    }

    /**
     * Whether [url] answers anything at all, an error or a redirect included. Neither the limit nor
     * giving up waits for the request's thread, which a name lookup can hold for longer.
     */
    suspend fun answers(url: String): Boolean = withTimeoutOrNull(LIMIT_MS) {
        suspendCancellableCoroutine { waiting ->
            val call = client.newCall(Request.Builder().url(url).head().build())
            waiting.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onResponse(call: Call, response: Response) {
                    response.close()
                    waiting.resume(true)
                }

                override fun onFailure(call: Call, e: IOException) = waiting.resume(false)
            })
        }
    } ?: false

    private companion object {
        const val LIMIT_MS = 6_000L
    }
}
