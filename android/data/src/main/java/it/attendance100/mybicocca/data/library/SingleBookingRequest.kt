package it.attendance100.mybicocca.data.library

import io.ktor.client.HttpClientConfig
import io.ktor.client.engine.okhttp.OkHttpConfig
import okhttp3.Interceptor
import okhttp3.MediaType
import okhttp3.RequestBody
import okhttp3.Response
import okio.BufferedSink

/**
 * Sends each seat booking at most once. When a connection breaks after the request went out, OkHttp
 * sends it again by itself: Affluences may have kept the seat already, and could keep a second one.
 * Every other request keeps that recovery.
 */
fun HttpClientConfig<*>.sendBookingsOnce() {
    @Suppress("UNCHECKED_CAST")
    (this as HttpClientConfig<OkHttpConfig>).engine {
        addInterceptor(SingleBookingInterceptor)
    }
}

private object SingleBookingInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val body = request.body
        if (body == null || BOOKING_SEGMENT !in request.url.pathSegments) return chain.proceed(request)
        return chain.proceed(request.newBuilder().method(request.method, OneShotBody(body)).build())
    }
}

private class OneShotBody(private val body: RequestBody) : RequestBody() {
    override fun contentType(): MediaType? = body.contentType()
    override fun contentLength(): Long = body.contentLength()
    override fun writeTo(sink: BufferedSink) = body.writeTo(sink)
    override fun isOneShot(): Boolean = true
}

private const val BOOKING_SEGMENT = "reserve"
