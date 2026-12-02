package it.attendance100.mybicocca.data.elearning

import io.ktor.client.HttpClientConfig
import io.ktor.client.plugins.cookies.CookiesStorage
import io.ktor.client.plugins.cookies.HttpCookies
import io.ktor.http.Cookie
import io.ktor.http.CookieEncoding
import io.ktor.http.Url
import it.attendance100.mybicocca.data.remote.elearning.api.KalturaApi
import it.attendance100.mybicocca.data.remote.elearning.api.MoodleApi
import it.attendance100.mybicocca.data.remote.elearning.api.MoodleWebApi
import it.attendance100.mybicocca.data.remote.elearning.api.MoodleWebCatalogApi
import java.util.concurrent.atomic.AtomicReference

/**
 * The clients of the university's e-learning site for one account: Moodle's web service
 * functions, its pages and Kaltura's CDN, which serves the lecture recordings.
 *
 * Logging in is not part of it: callers pass the web service token to each WS call, and seed or
 * rotate the `MoodleSession` cookie via [updateMoodleSessionCookie] as Moodle's mobile autologin
 * mints or renews it. Swapping the cookie in place avoids closing the shared client while
 * concurrent WS or CDN requests are in flight; an account switch still builds a fresh instance.
 *
 * @param moodleSessionCookie The initial `MoodleSession` cookie ([MOODLE_SESSION_COOKIE_NAME]),
 *   or null until the first web-session feature mints one via autologin.
 * @param language The Moodle langpack (`it`, `en`) web service calls format strings in; see
 *   [language].
 * @param httpClientConfig Additional configuration of every HTTP client.
 */
class ElearningApi(
    moodleSessionCookie: String? = null,
    language: String = DEFAULT_LANGUAGE,
    httpClientConfig: HttpClientConfig<*>.() -> Unit = {},
) : AutoCloseable {
    /** The web service functions, which need no cookies. */
    val moodle: MoodleApi = MoodleApi(httpClientConfig)

    /**
     * The langpack web service calls format strings in, which server-side filters (multilang)
     * also pick the language of. A new value affects every later call, so callers can follow
     * locale changes without rebuilding the clients.
     */
    var language: String
        get() = moodle.language
        set(value) {
            moodle.language = value
        }

    private val sessionCookieStorage = MoodleSessionCookieStorage(moodleSessionCookie)

    /** The current `MoodleSession` cookie value sent with authenticated Moodle web requests. */
    val moodleSessionCookie: String?
        get() = sessionCookieStorage.currentValue()

    /**
     * Atomically replaces the `MoodleSession` cookie used by [sessionPages] without tearing down
     * the underlying HTTP engines or aborting concurrent requests.
     */
    fun updateMoodleSessionCookie(cookie: String?) {
        sessionCookieStorage.update(cookie)
    }

    /** The pages sent with the user's browser session. */
    private val sessionPages = MoodleWebApi {
        httpClientConfig()
        install(HttpCookies) {
            storage = sessionCookieStorage
        }
    }

    /** The public pages, read without the session, as their anonymous view. */
    private val publicPages = MoodleWebApi(httpClientConfig)

    private val kalturaCdn = KalturaApi(httpClientConfig)

    /** The public course catalog and course pages. */
    val catalog: MoodleWebCatalogApi get() = publicPages.catalog

    /** Attendance (mod_attendance): reading activities and marking presences. */
    val attendance = ElearningAttendance(moodle, sessionPages.attendance)

    /** Playback of Kaltura video resources (mod/kalvidres). */
    val kaltura = ElearningKaltura(sessionPages.media, kalturaCdn.playback)

    /** Downloads of the files course contents link to, and uploads to draft areas. */
    val files = ElearningFiles(moodle.files)

    init {
        this.language = language
    }

    override fun close() {
        sessionCookieStorage.close()
        moodle.close()
        sessionPages.close()
        publicPages.close()
        kalturaCdn.close()
    }

    /**
     * Thread-safe, single-cookie storage for `MoodleSession` scoped strictly to [MOODLE_HOST].
     *
     * Server `Set-Cookie` headers are intentionally ignored: when an expired session redirects to
     * Moodle's login/guest page, Moodle emits a guest `MoodleSession` cookie, which must never
     * silently overwrite a concurrently renewed session cookie. Only explicit calls to [update]
     * mutate the stored cookie.
     */
    private class MoodleSessionCookieStorage(initialValue: String?) : CookiesStorage {
        private val cookieRef = AtomicReference(initialValue?.let(::toCookie))

        fun currentValue(): String? = cookieRef.get()?.value

        fun update(value: String?) {
            cookieRef.set(value?.takeIf { it.isNotBlank() }?.let(::toCookie))
        }

        override suspend fun get(requestUrl: Url): List<Cookie> {
            if (!requestUrl.host.equals(MOODLE_HOST, ignoreCase = true)) return emptyList()
            return listOfNotNull(cookieRef.get())
        }

        override suspend fun addCookie(requestUrl: Url, cookie: Cookie) = Unit

        override fun close() {
            cookieRef.set(null)
        }

        private companion object {
            fun toCookie(value: String): Cookie = Cookie(
                name = MOODLE_SESSION_COOKIE_NAME,
                value = value,
                encoding = CookieEncoding.RAW,
                domain = MOODLE_HOST,
                path = "/",
                secure = true,
            )
        }
    }

    companion object {
        /** Name of Moodle's browser-session cookie, minted via mobile autologin. */
        const val MOODLE_SESSION_COOKIE_NAME = "MoodleSession"

        /** The langpack until the caller sets another one. */
        const val DEFAULT_LANGUAGE = "en"

        private val MOODLE_HOST = Url("https://elearning.unimib.it/").host
    }
}
