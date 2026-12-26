package it.attendance100.mybicocca.data.auth

import io.ktor.client.HttpClientConfig
import io.ktor.client.plugins.HttpTimeout
import it.attendance100.mybicocca.data.network.isMoodleRead
import it.attendance100.mybicocca.data.network.sendChangesOnce
import it.attendance100.mybicocca.data.observability.HttpMetrics
import it.attendance100.mybicocca.data.elearning.ElearningApi
import it.attendance100.mybicocca.data.observability.elearningService
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Builds Moodle clients, optionally seeded with a `MoodleSession` cookie for the browser-session
 * surfaces (Kaltura video resolution and attendance `view.php`). The cookie can also be rotated
 * in place later through [ElearningApi.updateMoodleSessionCookie].
 */
@Singleton
class ElearningApiFactory(private val configure: HttpClientConfig<*>.() -> Unit) {
    @Inject
    constructor() : this({})

    fun create(moodleSessionCookie: String? = null): ElearningApi =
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
            sendChangesOnce(isRead = ::isMoodleRead)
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
