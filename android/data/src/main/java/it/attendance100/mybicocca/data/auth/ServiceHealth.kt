package it.attendance100.mybicocca.data.auth

import io.ktor.client.HttpClient
import io.ktor.client.HttpClientConfig
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Whether Esse3 and E-Learning answer properly at all, asked of public addresses and without any
 * sign-in. It tells a refused password or token from an outage: a service that is down may answer
 * anything, also a 401.
 *
 * One answer serves everyone who asks for a while, so a page full of failing requests sends one
 * check, and a service in trouble isn't asked over and over.
 */
@Singleton
class ServiceHealth(
    configure: HttpClientConfig<*>.() -> Unit,
    private val now: () -> Long,
) {
    @Inject
    constructor() : this({}, System::currentTimeMillis)

    private val client by lazy {
        HttpClient(OkHttp) {
            install(HttpTimeout) {
                connectTimeoutMillis = TIMEOUT_MS
                socketTimeoutMillis = TIMEOUT_MS
                requestTimeoutMillis = TIMEOUT_MS
            }
            configure()
        }
    }

    private val esse3 = Check {
        val response = client.get(ESSE3_URL) { header(HttpHeaders.CacheControl, "no-cache") }
        response.json() is JsonArray
    }

    private val elearning = Check {
        val response = client.post(ELEARNING_URL) {
            contentType(ContentType.Application.Json)
            setBody("""[{"index":0,"methodname":"$ELEARNING_FUNCTION","args":{}}]""")
        }
        val config = ((response.json() as? JsonArray)?.firstOrNull() as? JsonObject)?.get("data") as? JsonObject
        config != null &&
            config.flag("maintenanceenabled") == false &&
            config.flag("enablewebservices") == true &&
            config.flag("enablemobilewebservice") == true
    }

    suspend fun esse3Answers(): Boolean = esse3.ask()

    suspend fun elearningAnswers(): Boolean = elearning.ask()

    private suspend fun HttpResponse.json() =
        if (status == HttpStatusCode.OK) Json.parseToJsonElement(bodyAsText()) else null

    /** Moodle writes its settings as 0 and 1, as text or as booleans, by version. */
    private fun JsonObject.flag(name: String): Boolean? = when ((get(name) as? JsonPrimitive)?.content) {
        "1", "true" -> true
        "0", "false" -> false
        else -> null
    }

    private inner class Check(private val probe: suspend () -> Boolean) {
        private val mutex = Mutex()
        private var answer: Boolean? = null
        private var askedAt = 0L

        suspend fun ask(): Boolean = mutex.withLock {
            answer?.takeIf { now() - askedAt in 0 until (if (it) HEALTHY_FOR_MS else DOWN_FOR_MS) }?.let { return@withLock it }
            val healthy = runCatching { probe() }.also { currentCoroutineContext().ensureActive() }.getOrDefault(false)
            answer = healthy
            askedAt = now()
            healthy
        }
    }

    private companion object {
        const val TIMEOUT_MS = 8_000L
        const val HEALTHY_FOR_MS = 60_000L
        const val DOWN_FOR_MS = 5 * 60_000L
        const val ESSE3_URL = "https://s3w.si.unimib.it/e3rest/api/offerta-service-v1/offerte?start=0&limit=1"
        const val ELEARNING_FUNCTION = "tool_mobile_get_public_config"
        const val ELEARNING_URL = "https://elearning.unimib.it/lib/ajax/service-nologin.php?info=$ELEARNING_FUNCTION"
    }
}
