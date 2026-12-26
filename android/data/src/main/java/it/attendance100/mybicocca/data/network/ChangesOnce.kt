package it.attendance100.mybicocca.data.network

import io.ktor.client.HttpClientConfig
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.engine.okhttp.OkHttpConfig
import it.attendance100.mybicocca.data.remote.runtime.ApiException
import okhttp3.Interceptor
import okhttp3.MediaType
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.Response
import okio.BufferedSink
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.UnknownHostException
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException

/**
 * Sends every request that changes something at most once. When a connection breaks after the
 * request went out, or the answer is a 408 or a 503 with `Retry-After: 0`, OkHttp sends it again by
 * itself: the service may have acted on the first one already, and would order, charge or book
 * twice. Reads keep that recovery.
 *
 * @param isRead Tells the reads among the requests that aren't a GET, for services that read with a POST.
 */
fun HttpClientConfig<*>.sendChangesOnce(isRead: (Request) -> Boolean = { false }) {
    @Suppress("UNCHECKED_CAST")
    (this as HttpClientConfig<OkHttpConfig>).engine {
        addInterceptor(ChangesOnceInterceptor(isRead))
    }
}

/** The engine for clients that take one instead of a configuration; see [sendChangesOnce]. */
fun changesOnceEngine(): HttpClientEngine = OkHttp.create { addInterceptor(ChangesOnceInterceptor { false }) }

/** Moodle's web service is asked with a POST for everything; its reads carry `_get_` in their name. */
fun isMoodleRead(request: Request): Boolean =
    request.url.queryParameter("wsfunction")?.contains("_get_") == true

/** No connection was ever made, so the request cannot have been acted on. */
internal fun Throwable.neverReachedServer(): Boolean =
    this is UnknownHostException ||
        this is ConnectException ||
        this is NoRouteToHostException ||
        this is SSLHandshakeException ||
        this is SSLPeerUnverifiedException

/** The service read the request and turned it down; a 408 or a 5xx leaves open what it did. */
internal fun ApiException.isRefusal(): Boolean = statusCode in 400..499 && statusCode != 408

/**
 * Whether a request that failed like this may still have been carried out: it went out, and no
 * answer told what became of it.
 */
internal fun Throwable.leavesOutcomeOpen(): Boolean =
    !neverReachedServer() && (this as? ApiException)?.isRefusal() != true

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
