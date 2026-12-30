package it.attendance100.mybicocca.data.elearning

import android.util.Log
import io.ktor.client.plugins.HttpRequestTimeoutException
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import kotlinx.coroutines.delay
import java.io.IOException
import java.io.InterruptedIOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.UnknownHostException

private const val TAG = "MoodleRetry"
private val OUTAGE_DELAYS_MS = listOf(1_000L, 2_000L)
private val REFUSAL_DELAYS_MS = listOf(2_000L)

/**
 * Runs a Moodle read again when its failure may pass by itself: twice for a dropped connection or a
 * server error, once for a refused call. An expired login, an unreachable server and a timeout fail
 * at once. [request] names the call in the log, since Moodle's own error does not.
 */
suspend fun <T> retryingMoodleRead(request: String, call: suspend () -> T): T {
    var retries = 0
    while (true) {
        try {
            val result = call()
            if (retries > 0) Log.i(TAG, "Moodle $request request worked on retry $retries")
            return result
        } catch (e: Exception) {
            if (e !is MoodleException && e !is IOException) throw e
            val wait = retryDelaysMs(e).getOrNull(retries)
            val outcome = if (wait == null) "giving up after $retries retries" else "retrying in $wait ms"
            Log.w(TAG, "Moodle $request request failed (${reason(e)}), $outcome")
            if (wait == null) throw e
            retries++
            delay(wait)
        }
    }
}

private fun retryDelaysMs(error: Exception): List<Long> = when (error) {
    is MoodleException -> when {
        error.statusCode >= 500 -> OUTAGE_DELAYS_MS
        error.statusCode != 401 && error.errorCode == MoodleException.ACCESS_EXCEPTION -> REFUSAL_DELAYS_MS
        else -> emptyList()
    }
    // ConnectException also covers Ktor's connect timeout, InterruptedIOException the socket timeout.
    is HttpRequestTimeoutException, is InterruptedIOException, is ConnectException,
    is UnknownHostException, is NoRouteToHostException -> emptyList()
    else -> OUTAGE_DELAYS_MS
}

private fun reason(error: Exception): String =
    if (error is MoodleException) error.errorCode ?: "HTTP ${error.statusCode}" else error.javaClass.simpleName
