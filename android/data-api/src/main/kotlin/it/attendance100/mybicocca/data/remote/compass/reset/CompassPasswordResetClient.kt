package it.attendance100.mybicocca.data.remote.compass.reset

import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.cookies.AcceptAllCookiesStorage
import io.ktor.client.plugins.cookies.HttpCookies
import io.ktor.client.plugins.defaultRequest
import io.ktor.client.request.forms.submitForm
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText
import io.ktor.http.parameters
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.jsoup.Jsoup

/**
 * Requests a Fresh & Natural / RistoCloud password reset through Compass's `/auth` session flow.
 *
 * Compass rejects `POST /api/auth/v1/common/resetPassword` unless the cookie session was first
 * opened through `/api/apps/v1/mylunch/auth/getToken`, so each client keeps its own cookie jar
 * separate from any signed-in Bearer session.
 */
class CompassPasswordResetClient(
    engine: HttpClientEngine = OkHttp.create(),
    private val baseUrl: String = "https://unibicocca.compasscloud.it",
) : AutoCloseable {

    private val client = HttpClient(engine) {
        install(HttpCookies) { storage = AcceptAllCookiesStorage() }
        install(HttpTimeout) { requestTimeoutMillis = 30_000 }
        defaultRequest {
            header("User-Agent", USER_AGENT)
            header("Accept-Language", "it-IT,it;q=0.9")
        }
    }

    /**
     * Opens a fresh app session and submits a password-reset request for [email].
     *
     * Uses Compass's email-recovery mode (`username_dimenticato=1`) so email syntax is validated
     * server-side and accounts whose email was updated still match.
     *
     * TODO(live-test): Verify against a real Fresh & Natural account that `username_dimenticato=1`
     *   with `email` delivers the reset link email; switch to `username_dimenticato=0` with
     *   `username` if Compass only sends the reset link in that mode.
     */
    suspend fun requestPasswordReset(email: String): CompassPasswordResetReply {
        client.get("$baseUrl/api/apps/v1/mylunch/auth/getToken").bodyAsText()
        val response = client.submitForm(
            url = "$baseUrl/api/auth/v1/common/resetPassword",
            formParameters = parameters {
                append("username_dimenticato", "1")
                append("username", "")
                append("email", email.trim())
            },
        ) {
            header("X-Requested-With", "XMLHttpRequest")
        }
        return CompassPasswordResetParser.parseReply(response.status.value, response.bodyAsText())
    }

    override fun close() {
        client.close()
    }

    private companion object {
        const val USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/133.0 Mobile Safari/537.36"
    }
}

/** The parsed form from `/auth/passwordReset`, used for protocol regression checks. */
data class CompassPasswordResetForm(
    val action: String,
    val fields: Set<String>,
)

sealed interface CompassPasswordResetReply {
    /** Compass accepted the request (anti-enumeration: sent if the account exists). */
    data class Sent(val message: String?) : CompassPasswordResetReply

    /** Compass rejected the email address as missing or syntactically invalid. */
    data class InvalidEmail(val message: String) : CompassPasswordResetReply

    /** Compass reported that no account matches the email. */
    data class UnknownAccount(val message: String) : CompassPasswordResetReply

    /** Compass rejected a captcha check (not currently active, mapped defensively). */
    data class CaptchaInvalid(val message: String) : CompassPasswordResetReply

    /** Compass reported password recovery is disabled or the app session was missing. */
    data class Disabled(val message: String) : CompassPasswordResetReply

    /** Any other Compass error explanation. */
    data class ServerError(val message: String) : CompassPasswordResetReply
}

/** Raised when Compass's password-reset response no longer matches the expected format. */
class CompassPasswordResetUnavailable(message: String, cause: Throwable? = null) : Exception(message, cause)

private val lenientJson = Json { ignoreUnknownKeys = true; isLenient = true }

internal object CompassPasswordResetParser {

    private val RequiredFields = setOf("username_dimenticato", "username", "email")

    fun parseResetPage(html: String): CompassPasswordResetForm {
        val doc = Jsoup.parse(html)
        val form = doc.selectFirst("form.reset-password-form")
            ?: throw CompassPasswordResetUnavailable("No reset-password form on the page")
        val action = form.attr("action").takeIf { "/api/auth/v1/common/resetPassword" in it }
            ?: throw CompassPasswordResetUnavailable("Unexpected reset form action: ${form.attr("action")}")
        val fields = form.select("input[name]").map { it.attr("name") }.toSet()
        val missing = RequiredFields - fields
        if (missing.isNotEmpty()) {
            throw CompassPasswordResetUnavailable("Reset form is missing fields: $missing")
        }
        return CompassPasswordResetForm(action = action, fields = fields)
    }

    fun parseReply(statusCode: Int, body: String): CompassPasswordResetReply {
        val trimmed = body.trim()
        val json = runCatching { lenientJson.parseToJsonElement(trimmed).jsonObject }.getOrNull()
        if (json == null) {
            val htmlNotice = extractHtmlNotice(trimmed)
            if (htmlNotice != null) return classifyError(htmlNotice)
            throw CompassPasswordResetUnavailable("Unexpected non-JSON reply (HTTP $statusCode)")
        }

        val status = json["status"]?.jsonPrimitive?.content?.lowercase()
        val rawMessage = json["messaggio"]?.jsonPrimitive?.content
            ?: json["message"]?.jsonPrimitive?.content
        val cleanMessage = rawMessage?.let { Jsoup.parse(it).text().trim() }?.takeIf { it.isNotEmpty() }

        if (statusCode in 200..299 && status == "success") {
            return CompassPasswordResetReply.Sent(cleanMessage)
        }

        if (cleanMessage != null) {
            return classifyError(cleanMessage)
        }

        throw CompassPasswordResetUnavailable("Compass answered HTTP $statusCode without a status message")
    }

    private fun extractHtmlNotice(html: String): String? {
        if ('<' !in html) return null
        val notice = Jsoup.parse(html).selectFirst(".bs-callout.avvisi, .avvisi, .alert-danger")
            ?.text()
            ?.trim()
        return notice?.takeIf { it.isNotEmpty() }
    }

    private fun classifyError(message: String): CompassPasswordResetReply {
        val lower = message.lowercase()
        return when {
            "captcha" in lower -> CompassPasswordResetReply.CaptchaInvalid(message)
            "non abilitat" in lower || "disabled" in lower -> CompassPasswordResetReply.Disabled(message)
            "non trovat" in lower || "non esiste" in lower || "inesistent" in lower || "not found" in lower ->
                CompassPasswordResetReply.UnknownAccount(message)
            ("mail" in lower && ("non è valida" in lower || "non valida" in lower || "non è stato impostato" in lower || "invalid" in lower)) ||
                "tutti i campi sono obbligatori" in lower ->
                CompassPasswordResetReply.InvalidEmail(message)
            else -> CompassPasswordResetReply.ServerError(message)
        }
    }
}
