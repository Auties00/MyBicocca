package it.attendance100.mybicocca.data.observability

import android.util.Log
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.contentType
import it.attendance100.mybicocca.core.version.AppBuildInfo
import javax.inject.Inject
import javax.inject.Singleton

/** Posts a telemetry batch to the relay. */
fun interface TelemetryTransport {
    /**
     * Posts [body], a [TelemetryBatch] as JSON. True once the relay has answered for good, stored
     * or refused (sending a refused batch again won't change the answer); false when it should be
     * tried again later. Throws when the relay can't be reached.
     */
    suspend fun post(body: String): Boolean
}

/**
 * The [TelemetryTransport] to [AppBuildInfo.telemetryUrl], the relay of the web app. Debug and demo
 * builds have none, so what they would send only shows in Logcat.
 */
@Singleton
class RelayTelemetryTransport @Inject constructor() : TelemetryTransport {
    private val client by lazy {
        HttpClient(OkHttp) {
            expectSuccess = false
            install(HttpTimeout) {
                connectTimeoutMillis = TIMEOUT_MS
                socketTimeoutMillis = TIMEOUT_MS
                requestTimeoutMillis = TIMEOUT_MS
            }
        }
    }

    override suspend fun post(body: String): Boolean {
        val url = AppBuildInfo.telemetryUrl
        if (url.isEmpty()) {
            Log.d(TAG, "not sent: $body")
            return true
        }
        val response = client.post(url) {
            contentType(ContentType.Application.Json)
            setBody(body)
        }
        // A 4xx is a refusal (a malformed batch, too many of them) that a retry won't change.
        return response.status.value < 500
    }

    private companion object {
        const val TAG = "Telemetry"
        const val TIMEOUT_MS = 15_000L
    }
}
