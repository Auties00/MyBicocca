package it.unimib.indoornav.lab.sync

import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** The server answered, but not with what was asked for. */
class ServerRefused(val status: Int, message: String) : IOException(message)

/** The Lab server as one paired phone sees it. */
class LabServer(address: String, private val token: String?, private val building: String) {
    private val base = checkNotNull(baseOf(address)) { "Not a web address" }

    suspend fun pair(code: String, name: String): Paired =
        call("pair", "POST", SyncJson.encodeToString(PairRequest(code, name)).toRequestBody(JSON))

    suspend fun snapshot(since: Long?): Snapshot =
        call("$building/snapshot" + if (since == null) "" else "?since=$since")

    suspend fun send(batch: Batch): BatchResult =
        call("$building/changes", "POST", SyncJson.encodeToString(batch).toRequestBody(JSON))

    suspend fun grids(): List<Grid> = call("$building/grids")

    suspend fun sendReadings(readings: List<Reading>) =
        call("$building/readings", "POST", SyncJson.encodeToString(readings).toRequestBody(JSON)) {}

    suspend fun sendPhoto(sha: String, file: File) =
        call("$building/photos/$sha", "PUT", file.asRequestBody("image/jpeg".toMediaType())) {}

    /** Saves a photo to [into]. */
    suspend fun photo(sha: String, into: File) = call("$building/photos/$sha") { response ->
        into.parentFile?.mkdirs()
        val part = File(into.parentFile, "${into.name}.part")
        part.outputStream().use { out -> response.body.byteStream().copyTo(out) }
        if (!part.renameTo(into)) throw IOException("could not save the photo")
    }

    suspend fun sendRecording(id: String, zip: File, sha: String) =
        call("$building/recordings/$id/zip", "PUT", zip.asRequestBody("application/zip".toMediaType()), mapOf("X-Lab-Sha256" to sha)) {}

    suspend fun sendRecordingInfo(id: String, info: RecordingInfo) =
        call("$building/recordings/$id/info", "PUT", SyncJson.encodeToString(info).toRequestBody(JSON)) {}

    /** What changes while connected. It ends with an error when the connection does. */
    fun live(): Flow<LiveMessage> = callbackFlow {
        val socket = client.newWebSocket(
            request("$building/live").build(),
            object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, text: String) {
                    trySend(SyncJson.decodeFromString<LiveMessage>(text))
                }

                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    webSocket.close(NORMAL, null)
                    close(if (code == ACCESS_REMOVED) ServerRefused(401, reason) else IOException("The server closed the connection"))
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    val status = response?.code
                    close(if (status != null && status != 101) ServerRefused(status, "Connection refused ($status)") else t)
                }
            },
        )
        awaitClose { socket.cancel() }
    }

    private fun request(path: String) = Request.Builder().url("${base}lab/api/$path").apply {
        header("X-Lab-Model", MODEL)
        token?.let { header("Authorization", "Bearer $it") }
    }

    private suspend inline fun <reified T> call(path: String, method: String = "GET", body: RequestBody? = null): T =
        call(path, method, body) { SyncJson.decodeFromString<T>(it.body.string()) }

    private suspend fun <T> call(
        path: String,
        method: String = "GET",
        body: RequestBody? = null,
        headers: Map<String, String> = emptyMap(),
        read: (Response) -> T,
    ): T =
        withContext(Dispatchers.IO) {
            val request = request(path).method(method, body).apply { headers.forEach(::header) }.build()
            client.newCall(request).await().use { response ->
                if (!response.isSuccessful) {
                    val said = runCatching { SyncJson.decodeFromString<ErrorBody>(response.body.string()).error }.getOrNull()
                    throw ServerRefused(response.code, said ?: "The server answered ${response.code}")
                }
                read(response)
            }
        }

    companion object {
        const val DEFAULT_ADDRESS = "https://lab-api.mybicocca.it"
        const val MAX_RECORDING_BYTES = 95L * 1024 * 1024
        private const val NORMAL = 1000
        private const val ACCESS_REMOVED = 4401
        private val JSON = "application/json".toMediaType()

        /** What the web Lab shows this phone as. A header may only hold plain ASCII. */
        private val MODEL = Build.MODEL.orEmpty().filter { it in ' '..'~' }.trim()

        private val client by lazy {
            OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(60, TimeUnit.SECONDS)
                .writeTimeout(60, TimeUnit.SECONDS)
                // Notices a connection that died without saying so, as when leaving the Wi-Fi.
                .pingInterval(25, TimeUnit.SECONDS)
                .build()
        }

        /** The address with only its host, or null if it isn't one. */
        fun baseOf(address: String): String? {
            val typed = address.trim()
            val url = (if ("://" in typed) typed else "https://$typed").toHttpUrlOrNull() ?: return null
            return url.newBuilder().encodedPath("/").query(null).fragment(null).build().toString()
        }
    }
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { waiting ->
    waiting.invokeOnCancellation { cancel() }
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) = waiting.resume(response) { _, value, _ -> value.close() }

        override fun onFailure(call: Call, e: IOException) = waiting.resumeWithException(e)
    })
}
