package it.attendance100.mybicocca.data.auth

import io.ktor.client.HttpClientConfig
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.api.createClientPlugin
import io.ktor.client.statement.bodyAsText
import io.ktor.client.statement.request
import io.ktor.http.ContentType
import io.ktor.http.contentType
import it.attendance100.mybicocca.data.elearning.ElearningClock
import it.attendance100.mybicocca.data.network.isMoodleRead
import it.attendance100.mybicocca.data.network.sendChangesOnce
import it.attendance100.mybicocca.data.observability.HttpMetrics
import it.attendance100.mybicocca.data.elearning.ElearningApi
import it.attendance100.mybicocca.data.network.MoodlePagesOnly
import it.attendance100.mybicocca.data.observability.elearningService
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Builds Moodle clients, optionally seeded with a `MoodleSession` cookie for the browser-session
 * surfaces (Kaltura video resolution and attendance `view.php`). The cookie can also be rotated
 * in place later through [ElearningApi.updateMoodleSessionCookie].
 */
@Singleton
class ElearningApiFactory(
    private val configure: HttpClientConfig<*>.() -> Unit,
    private val clock: ElearningClock = ElearningClock(),
) {
    @Inject
    constructor(clock: ElearningClock) : this({}, clock)

    /** @param onTokenRefused Told whenever Moodle no longer knows the web service token of a request. */
    fun create(moodleSessionCookie: String? = null, onTokenRefused: (() -> Unit)? = null): ElearningApi =
        ElearningApi(
            moodleSessionCookie = moodleSessionCookie,
            language = moodleLanguage(),
        ) {
            install(HttpTimeout) {
                connectTimeoutMillis = HTTP_TIMEOUT_MS
                socketTimeoutMillis = HTTP_TIMEOUT_MS
                requestTimeoutMillis = HTTP_TIMEOUT_MS
            }
            install(HttpMetrics) { serviceOf = ::elearningService }
            install(MoodlePagesOnly)
            if (onTokenRefused != null) install(RefusedMoodleToken) { this.onTokenRefused = onTokenRefused }
            sendChangesOnce(isRead = ::isMoodleRead)
            install(clock.reader)
            configure()
        }

    /**
     * Maps the device locale onto the langpacks elearning.unimib.it actually ships: Italian
     * when the device is Italian, English for everything else.
     */
    private fun moodleLanguage(): String =
        if (Locale.getDefault().language == "it") "it" else "en"

    private companion object {
        const val HTTP_TIMEOUT_MS = 30_000L
    }
}

class RefusedMoodleTokenConfig {
    var onTokenRefused: () -> Unit = {}
}

/** Moodle turns an ended web service token down with status 200 and an error of its own. */
private val RefusedMoodleToken = createClientPlugin("RefusedMoodleToken", ::RefusedMoodleTokenConfig) {
    val onTokenRefused = pluginConfig.onTokenRefused
    onResponse { response ->
        if (!response.request.url.encodedPath.endsWith("/webservice/rest/server.php")) return@onResponse
        if (response.contentType()?.match(ContentType.Application.Json) != true) return@onResponse
        // An error is short; a course's contents aren't worth searching.
        val body = response.bodyAsText().takeIf { it.length < MAX_ERROR_LENGTH } ?: return@onResponse
        if (TOKEN_REFUSED.containsMatchIn(body)) onTokenRefused()
    }
}

private val TOKEN_REFUSED = Regex(""""errorcode"\s*:\s*"${MoodleException.INVALID_TOKEN}"""")
private const val MAX_ERROR_LENGTH = 8_192
