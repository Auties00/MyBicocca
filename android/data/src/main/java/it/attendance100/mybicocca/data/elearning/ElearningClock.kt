package it.attendance100.mybicocca.data.elearning

import io.ktor.client.plugins.api.createClientPlugin
import io.ktor.http.date
import it.attendance100.mybicocca.core.time.AppClock
import java.time.Duration
import java.time.Instant
import javax.inject.Inject
import javax.inject.Singleton

/** E-Learning's clock, by the date in its answers: the end of a quiz counts by that one. */
@Singleton
class ElearningClock @Inject constructor() {
    @Volatile
    private var ahead = Duration.ZERO

    fun now(): Instant = Instant.now(AppClock.clock).plus(ahead)

    /** Reads the date of every answer of a client. */
    val reader = createClientPlugin("ElearningClock") {
        onResponse { response ->
            val there = runCatching { response.date() }.getOrNull()?.toInstant() ?: return@onResponse
            // An answer that lay about, as on a phone asleep, tells the time of back then.
            if (response.responseTime.timestamp - response.requestTime.timestamp !in 0..TOO_OLD_MS) return@onResponse
            val off = Duration.between(Instant.now(AppClock.clock), there)
            // The date has whole seconds and the answer took its time: that is no difference.
            ahead = if (off.abs() > WITHIN) off else Duration.ZERO
        }
    }

    private companion object {
        val WITHIN: Duration = Duration.ofSeconds(5)
        const val TOO_OLD_MS = 5_000L
    }
}
