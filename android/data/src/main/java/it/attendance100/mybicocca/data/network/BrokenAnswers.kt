package it.attendance100.mybicocca.data.network

import io.ktor.client.HttpClientConfig
import io.ktor.client.plugins.api.createClientPlugin
import io.ktor.client.statement.bodyAsText
import io.ktor.client.statement.request
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import it.attendance100.mybicocca.data.remote.runtime.ApiException
import it.attendance100.mybicocca.data.remote.runtime.HtmlParsingException
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import java.io.IOException

/**
 * Whether a read failed for a reason that says nothing about what was read before: the service was
 * in trouble, its answer couldn't be read, or it doesn't accept the account's sign-in for now. What
 * was saved is then still the best there is.
 */
fun Throwable.leavesSavedData(): Boolean = this !is CancellationException && (
    isOutage() ||
        this is SerializationException ||
        this is HtmlParsingException ||
        refusesSignIn()
    )

fun Throwable.refusesSignIn(): Boolean = (this as? ApiException)?.statusCode == 401

/**
 * Lets only pages that Moodle itself has made through to those who read them. Another page in their
 * place, such as a maintenance page, has neither a player nor a user, and would be taken for an
 * ended session: the one renewal allowed in six minutes would be spent on it.
 */
val MoodlePagesOnly = createClientPlugin("MoodlePagesOnly") {
    onResponse { response ->
        val isActivityPage = response.request.method == HttpMethod.Get && response.request.url.encodedPath.endsWith("/view.php")
        if (!isActivityPage || response.status != HttpStatusCode.OK) return@onResponse
        val page = response.bodyAsText()
        if (MOODLE_PAGE_CONFIG !in page || MOODLE_MAINTENANCE_PAGE in page) throw IOException("E-Learning doesn't show its own pages.")
    }
}

/** The bookings without their list are a broken answer, not an account without bookings. */
fun HttpClientConfig<*>.requireLibraryBookings() {
    install(
        createClientPlugin("LibraryBookings") {
            onResponse { response ->
                val isBookings = response.request.method == HttpMethod.Get && response.request.url.encodedPath.endsWith("/myreservations")
                if (isBookings && response.status == HttpStatusCode.OK && "\"results\"" !in response.bodyAsText()) {
                    throw IOException("Affluences sent the bookings without their list.")
                }
            }
        },
    )
}

/** The JavaScript settings that Moodle writes into every page it makes. */
private const val MOODLE_PAGE_CONFIG = "M.cfg"
private const val MOODLE_MAINTENANCE_PAGE = "page-maintenance-message"
