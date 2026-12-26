package it.attendance100.mybicocca.data.auth

import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.UserAgent
import io.ktor.client.plugins.cookies.AcceptAllCookiesStorage
import io.ktor.client.plugins.cookies.HttpCookies
import io.ktor.client.request.get
import io.ktor.client.statement.request
import io.ktor.http.URLBuilder
import io.ktor.http.Url
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.data.elearning.ElearningApi
import it.attendance100.mybicocca.data.network.sendChangesOnce
import it.attendance100.mybicocca.data.observability.HttpMetrics
import it.attendance100.mybicocca.data.remote.elearning.api.MoodleApi
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleTokenAuth
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import java.security.SecureRandom
import java.time.Duration
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.io.encoding.Base64

@Singleton
class ElearningAuthenticator @Inject constructor() {

    fun createBrowserLoginUrl(
        passport: String = generatePassport(),
        urlScheme: String = CALLBACK_SCHEME,
    ): String = URLBuilder(MOBILE_LAUNCH_URL).apply {
        parameters.append("service", MOBILE_SERVICE)
        parameters.append("passport", passport)
        parameters.append("urlscheme", urlScheme)
    }.buildString()

    fun parseCallbackUri(callbackUri: String): ElearningLogin? {
        val encoded = callbackUri.substringAfter("token=", missingDelimiterValue = "")
            .substringBefore('&')
            .takeIf { it.isNotBlank() }
            ?: return null
        val decoded = runCatching { Base64.decode(encoded).decodeToString() }.getOrNull() ?: return null
        val parts = decoded.split(":::")
        val wsToken = parts.getOrNull(1)?.takeIf { it.isNotBlank() } ?: return null
        val privateToken = parts.getOrNull(2)?.takeIf { it.isNotBlank() }
        return ElearningLogin(wsToken = wsToken, privateToken = privateToken)
    }

    suspend fun renewSession(wsToken: String, privateToken: String, userId: Int): String {
        val cookies = AcceptAllCookiesStorage()
        return buildClient(cookies).use { client ->
            val autologin = MoodleApi(
                httpClientConfig = {
                    install(UserAgent) { agent = MOODLE_MOBILE_USER_AGENT }
                    install(HttpTimeout) {
                        connectTimeoutMillis = TIMEOUT_MS
                        socketTimeoutMillis = TIMEOUT_MS
                        requestTimeoutMillis = TIMEOUT_MS
                    }
                    install(HttpMetrics) { service = Service.MOODLE }
                    sendChangesOnce()
                },
            ).use { moodle ->
                try {
                    moodle.mobile.getAutologinKey(privateToken, auth = MoodleTokenAuth(wsToken))
                } catch (e: MoodleException) {
                    throw classifyAutologinError(e)
                }
            }
            if (autologin.key.isEmpty() || autologin.autologinUrl.isEmpty()) {
                throw ElearningSessionRenewalException.Failed("Cannot renew session: no autologin key")
            }

            val landing = client.get(URLBuilder(autologin.autologinUrl).apply {
                parameters.append("userid", userId.toString())
                parameters.append("key", autologin.key)
                parameters.append("urltogo", AUTOLOGIN_LANDING_URL)
            }.buildString())
            val expectedLanding = Url(AUTOLOGIN_LANDING_URL)
            val actualLanding = landing.request.url
            if (!actualLanding.host.equals(expectedLanding.host, ignoreCase = true) ||
                actualLanding.encodedPath != expectedLanding.encodedPath
            ) {
                throw ElearningSessionRenewalException.Failed(
                    "Cannot renew session: autologin ended at ${actualLanding.host}${actualLanding.encodedPath}",
                )
            }
            cookies.moodleSession()?.takeIf { it.isNotBlank() }
                ?: throw ElearningSessionRenewalException.Failed("Cannot renew session: Moodle set no session cookie")
        }
    }

    private suspend fun AcceptAllCookiesStorage.moodleSession(): String? =
        get(Url(MOODLE_URL))
            .firstOrNull { it.name == ElearningApi.MOODLE_SESSION_COOKIE_NAME }
            ?.value

    private fun buildClient(cookies: AcceptAllCookiesStorage): HttpClient = HttpClient(OkHttp) {
        install(HttpCookies) {
            storage = cookies
        }
        install(HttpTimeout) {
            connectTimeoutMillis = TIMEOUT_MS
            socketTimeoutMillis = TIMEOUT_MS
            requestTimeoutMillis = TIMEOUT_MS
        }
        install(HttpMetrics) { service = Service.MOODLE_WEB }
        followRedirects = true
    }

    companion object {
        const val CALLBACK_SCHEME = "mybicocca"

        val AUTOLOGIN_COOLDOWN: Duration = Duration.ofMinutes(6)

        private const val TIMEOUT_MS = 30_000L
        private const val MOODLE_URL = "https://elearning.unimib.it/"
        private const val MOBILE_LAUNCH_URL = "https://elearning.unimib.it/admin/tool/mobile/launch.php"
        private const val MOBILE_SERVICE = "moodle_mobile_app"
        private const val AUTOLOGIN_LANDING_URL = "https://elearning.unimib.it/user/profile.php"

        // Moodle only hands out autologin keys to clients identifying as its mobile app.
        private const val MOODLE_MOBILE_USER_AGENT = "MoodleMobile 4.5.0"

        const val INVALID_PRIVATE_TOKEN = "invalidprivatetoken"
        private const val AUTOLOGIN_LOCKOUT_ERROR_CODE = "autologinkeygenerationlockout"
        private val INVALID_TOKEN_ERROR_CODES = setOf(
            MoodleException.INVALID_TOKEN,
            INVALID_PRIVATE_TOKEN,
            MoodleException.ACCESS_EXCEPTION,
        )

        private val secureRandom = SecureRandom()

        fun generatePassport(): String {
            val bytes = ByteArray(16)
            secureRandom.nextBytes(bytes)
            return bytes.joinToString("") { "%02x".format(it) }
        }

        fun classifyAutologinError(e: MoodleException): ElearningSessionRenewalException {
            val detail = e.errorCode ?: e.errorMessage
            return when (e.errorCode) {
                AUTOLOGIN_LOCKOUT_ERROR_CODE -> ElearningSessionRenewalException.RateLimited(
                    message = "Cannot renew session: $detail",
                    retryAfter = AUTOLOGIN_COOLDOWN,
                    cause = e,
                )
                in INVALID_TOKEN_ERROR_CODES -> ElearningSessionRenewalException.InvalidToken(
                    message = "Cannot renew session: $detail",
                    cause = e,
                )
                else -> ElearningSessionRenewalException.Failed(
                    message = "Cannot renew session: $detail",
                    cause = e,
                )
            }
        }
    }
}

data class ElearningLogin(
    val wsToken: String,
    val privateToken: String?,
)

sealed class ElearningSessionRenewalException(
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause) {

    class MissingPrivateToken(
        message: String,
    ) : ElearningSessionRenewalException(message)

    class RateLimited(
        message: String,
        val retryAfter: Duration,
        cause: Throwable? = null,
    ) : ElearningSessionRenewalException(message, cause)

    class InvalidToken(
        message: String,
        cause: Throwable? = null,
    ) : ElearningSessionRenewalException(message, cause)

    class Failed(
        message: String,
        cause: Throwable? = null,
    ) : ElearningSessionRenewalException(message, cause)
}
