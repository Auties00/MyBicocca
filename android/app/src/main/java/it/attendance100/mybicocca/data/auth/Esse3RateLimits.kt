package it.attendance100.mybicocca.data.auth

import io.ktor.client.HttpClientConfig
import io.ktor.client.plugins.api.createClientPlugin
import it.attendance100.mybicocca.data.remote.esse3.api.Esse3Api
import kotlinx.coroutines.delay
import java.util.WeakHashMap
import javax.inject.Inject
import javax.inject.Singleton

/**
 * What Esse3 still allows a credential in the current minute. Esse3 answers at most 60 requests
 * it has to compute per credential every 60 seconds and says how many are left on each answer
 * (`xratelimitremaining`, and `xratelimitreset` seconds until the count starts over). Callers
 * that send bursts take a turn here first, so they wait for the next minute instead of being
 * answered 429.
 */
class Esse3Budget(private val now: () -> Long = System::currentTimeMillis) {
    private var remaining: Int? = null
    private var resetAtMs = 0L
    private var inFlight = 0

    /**
     * Takes a turn when one is left, counting the call as started; otherwise says how many
     * milliseconds to wait before asking again. Zero means the call may go.
     */
    @Synchronized
    fun tryStart(): Long {
        val time = now()
        if (time >= resetAtMs) remaining = null
        val left = remaining
        // Calls still in flight have not been counted by an answer yet.
        if (left != null && left - inFlight <= RESERVE) return resetAtMs - time + MARGIN_MS
        inFlight++
        return 0L
    }

    @Synchronized
    fun finished() {
        if (inFlight > 0) inFlight--
    }

    /** Reads the count an answer carried. Answers may arrive out of order, so the count only goes down within a minute. */
    @Synchronized
    fun observe(remaining: Int, resetSeconds: Long) {
        val time = now()
        val resetAt = time + resetSeconds * 1000L
        val known = this.remaining
        if (known != null && time < resetAtMs && resetAt <= resetAtMs + WINDOW_SLACK_MS) {
            this.remaining = minOf(known, remaining)
        } else {
            this.remaining = remaining
            resetAtMs = resetAt
        }
    }

    /** Notes a 429. False when no answer said when the count starts over, so the caller has to guess a wait. */
    @Synchronized
    fun exhausted(): Boolean {
        if (remaining == null || now() >= resetAtMs) return false
        remaining = 0
        return true
    }

    /** Suspends until a turn is left, then takes it. Pair with [finished]. */
    suspend fun awaitTurn() {
        while (true) {
            val wait = tryStart()
            if (wait <= 0L) return
            delay(wait)
        }
    }

    private companion object {
        /** Turns left for the rest of the app, which does not queue here. */
        const val RESERVE = 2
        const val MARGIN_MS = 250L
        const val WINDOW_SLACK_MS = 2_000L
    }
}

/**
 * The [Esse3Budget] of each credential. Clients of the same credential share one, since Esse3
 * counts their requests together.
 */
@Singleton
class Esse3RateLimits @Inject constructor() {
    private val byCredential = HashMap<String, Esse3Budget>()
    private val byApi = WeakHashMap<Esse3Api, Esse3Budget>()

    @Synchronized
    fun budget(username: String): Esse3Budget = byCredential.getOrPut(username.lowercase()) { Esse3Budget() }

    @Synchronized
    fun bind(api: Esse3Api, budget: Esse3Budget) {
        byApi[api] = budget
    }

    /** The budget of the credential [api] signs in with; one of its own for a client never bound. */
    @Synchronized
    fun of(api: Esse3Api): Esse3Budget = byApi.getOrPut(api) { Esse3Budget() }
}

/** Feeds [budget] with the count every answer of the client carries. */
fun HttpClientConfig<*>.observeRateLimit(budget: Esse3Budget) {
    install(
        createClientPlugin("Esse3RateLimit") {
            onResponse { response ->
                val remaining = response.headers[REMAINING_HEADER]?.toIntOrNull() ?: return@onResponse
                val reset = response.headers[RESET_HEADER]?.toLongOrNull() ?: return@onResponse
                budget.observe(remaining, reset)
            }
        },
    )
}

private const val REMAINING_HEADER = "xratelimitremaining"
private const val RESET_HEADER = "xratelimitreset"
