package it.attendance100.mybicocca.data.network

import io.ktor.client.HttpClientConfig
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.engine.okhttp.OkHttpConfig
import it.attendance100.mybicocca.data.remote.runtime.ApiException
import okhttp3.ConnectionPool
import okhttp3.Interceptor
import okhttp3.MediaType
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.Response
import okio.BufferedSink
import java.io.IOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.ProtocolException
import java.net.UnknownHostException
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException

/**
 * Sends every request that changes something at most once. When a connection breaks after the
 * request went out, or the answer is a 408 or a 503 with `Retry-After: 0`, OkHttp sends it again by
 * itself: the service may have acted on the first one already, and would order, charge or book
 * twice. Reads keep that recovery.
 *
 * @param isRead Tells the reads among the requests that aren't a GET, for services that read with a POST.
 * @param isSignIn Tells the sign-ins among the GETs, for services that take a password with one.
 *   They go out once as well: a refused password that is sent again counts as another try.
 * @param onSignInSent Called when a sign-in has a connection and goes out on it.
 */
fun HttpClientConfig<*>.sendChangesOnce(
    isRead: (Request) -> Boolean = { false },
    isSignIn: ((Request) -> Boolean)? = null,
    onSignInSent: () -> Unit = {},
) {
    @Suppress("UNCHECKED_CAST")
    (this as HttpClientConfig<OkHttpConfig>).engine {
        addInterceptor(ChangesOnceInterceptor(isRead))
        if (isSignIn != null) sendSignInsOnce(isSignIn, onSignInSent)
    }
}

private fun OkHttpConfig.sendSignInsOnce(isSignIn: (Request) -> Boolean, onSent: () -> Unit) {
    val connections = ConnectionPool()
    config { connectionPool(connections) }
    addInterceptor { chain ->
        val request = chain.request()
        if (!isSignIn(request)) return@addInterceptor chain.proceed(request)
        // The service may have closed a waiting connection without a word. Only sending on it would
        // tell, and that would use up the one time: a sign-in gets a connection of its own.
        connections.evictAll()
        val once = Once()
        val response = try {
            chain.proceed(request.newBuilder().tag(Once::class.java, once).build())
        } catch (cause: IOException) {
            throw if (once.isSent || cause.neverReachedServer()) cause else NotSentException(cause)
        }
        if (response.isRedirect) {
            response.close()
            // Ktor would follow it with the password, up to twenty times.
            throw ProtocolException("The sign-in was sent elsewhere")
        }
        response
    }
    addNetworkInterceptor { chain ->
        // Without a body OkHttp can't be told to send a GET once, but it gives up at this exception.
        chain.request().tag(Once::class.java)?.let { once ->
            if (once.goesOutAgain()) throw ProtocolException("No answer to the sign-in")
            onSent()
        }
        chain.proceed(chain.request())
    }
}

/** Marks a request that OkHttp must not send again by itself. */
private class Once {
    private val sent = AtomicBoolean()
    val isSent get() = sent.get()
    fun goesOutAgain() = sent.getAndSet(true)
}

/** A sign-in that failed before there was a connection to send it on. */
private class NotSentException(cause: IOException) : ConnectException(cause.message) {
    init {
        initCause(cause)
    }
}

/** The engine for clients that take one instead of a configuration; see [sendChangesOnce]. */
fun changesOnceEngine(): HttpClientEngine = OkHttp.create { addInterceptor(ChangesOnceInterceptor { false }) }

/**
 * Moodle's web service is asked with a POST for everything; its reads carry `_get_` in their name.
 * `tool_mobile_get_content` does too, but rendering a plugin's view can record a presence.
 */
fun isMoodleRead(request: Request): Boolean = when (val function = request.url.queryParameter("wsfunction")) {
    null, "tool_mobile_get_content" -> false
    "core_course_search_courses" -> true
    else -> "_get_" in function
}

/** EasyStaff's timetables are read with a POST; only a presence is recorded with one. */
fun isEasyStaffRead(request: Request): Boolean = !request.url.encodedPath.endsWith("/TimbratureApi.php")

/** The canteen works out prices, and whether an account can be deleted, with a POST. */
fun isCompassRead(request: Request): Boolean =
    COMPASS_READS.any { request.url.encodedPath.endsWith(it) }

private val COMPASS_READS = listOf("/takeaway/temporaryCost", "/cfp/total/sumCalculated", "/account/canDelete")

/** CoffeecApp describes a machine's sticker with a POST. */
fun isCoffeecAppRead(request: Request): Boolean =
    request.url.encodedPath.let { "/stickers/users/" in it && it.endsWith("/info") }

/** No connection was ever made, so the request cannot have been acted on. */
internal fun Throwable.neverReachedServer(): Boolean =
    this is UnknownHostException ||
        this is ConnectException ||
        this is NoRouteToHostException ||
        this is SSLHandshakeException ||
        this is SSLPeerUnverifiedException

/** The service read the request and turned it down; a 408 or a 5xx leaves open what it did. */
internal fun ApiException.isRefusal(): Boolean = statusCode in 400..499 && statusCode != 408

/** The connection or the service was in trouble: the same request may well work later on. */
internal fun Throwable.isOutage(): Boolean = generateSequence(this) { it.cause }.take(MAX_CAUSES).any {
    it is IOException || (it is ApiException && (it.statusCode >= 500 || it.statusCode == 408 || it.statusCode == 429))
}

private const val MAX_CAUSES = 8

/**
 * Whether a request that failed like this may still have been carried out: it went out, and no
 * answer told what became of it.
 */
internal fun Throwable.leavesOutcomeOpen(): Boolean =
    !neverReachedServer() && (this as? ApiException)?.let { it.isRefusal() || it.errorCode == NOT_SENT } != true

/** The error code of a request that the app itself held back: it never went out. */
internal const val NOT_SENT = "mybicocca_not_sent"

private class ChangesOnceInterceptor(private val isRead: (Request) -> Boolean) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        if (request.method == "GET" || request.method == "HEAD" || isRead(request)) return chain.proceed(request)
        return chain.proceed(request.newBuilder().method(request.method, OneShotBody(request.body)).build())
    }
}

private class OneShotBody(private val body: RequestBody?) : RequestBody() {
    override fun contentType(): MediaType? = body?.contentType()
    override fun contentLength(): Long = body?.contentLength() ?: 0
    override fun writeTo(sink: BufferedSink) {
        body?.writeTo(sink)
    }
    override fun isOneShot(): Boolean = true
}
