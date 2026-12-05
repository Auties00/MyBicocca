package it.attendance100.mybicocca.data.remote.coffeecapp

import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.defaultRequest
import io.ktor.client.request.delete
import io.ktor.client.request.forms.submitForm
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.http.parameters
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.security.SecureRandom
import java.time.Instant
import kotlinx.serialization.json.JsonPrimitive
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSex

/**
 * Hand-written client for CoffeecApp (`com.yourvoice.ccApp`), the vending-machine service.
 *
 * The service has two hosts: the OAuth server issues and refreshes tokens, and the API server
 * carries the user snapshot, tags and dispenser transactions. The OAuth flow is the app's
 * API-driven PKCE variant with method `plain`, so there is no browser and no redirect handler:
 * the verifier is a 15-character random string sent first as `code_challenge`, then as
 * `code_verifier`.
 */
class CoffeecAppApi(
    engine: HttpClientEngine = OkHttp.create(),
    private val oauthBaseUrl: String = OAUTH_BASE_URL,
    private val apiBaseUrl: String = API_BASE_URL,
) : AutoCloseable {

    private val client = HttpClient(engine) {
        expectSuccess = false
        install(HttpTimeout) {
            connectTimeoutMillis = 20_000
            socketTimeoutMillis = 30_000
            requestTimeoutMillis = 30_000
        }
        install(ContentNegotiation) { json(json) }
        defaultRequest {
            header("Accept", "application/json")
            header("Cache-Control", "no-cache")
        }
    }

    suspend fun signIn(phone: String, password: String, verifier: String): String {
        val response = client.submitForm(
            url = "$oauthBaseUrl/oauth/authorize/signin",
            formParameters = parameters {
                append("client_id", CLIENT_ID)
                append("redirect_uri", REDIRECT_URI)
                append("response_type", "code")
                append("code_challenge", verifier)
                append("code_challenge_method", "plain")
                append("username", phone)
                append("password", password)
                append("scope", SCOPE)
            },
        )
        val body = response.readBody()
        response.requireSuccess(body)
        return json.decodeFromString<OauthCodeResponse>(body).code
            ?: throw CoffeecAppApiException(response.status.value, serverMessage = "Missing authorization code")
    }

    suspend fun exchangeCode(verifier: String, code: String): CoffeecAppAuth {
        val response = client.submitForm(
            url = "$oauthBaseUrl/oauth/token",
            formParameters = parameters {
                append("client_id", CLIENT_ID)
                append("redirect_uri", REDIRECT_URI)
                append("grant_type", "authorization_code")
                append("code_verifier", verifier)
                append("code", code)
            },
        )
        val body = response.readBody()
        response.requireSuccess(body)
        return json.decodeFromString<OauthTokenResponse>(body).toAuth()
    }

    suspend fun refresh(refreshToken: String, previous: CoffeecAppAuth? = null): CoffeecAppAuth {
        val response = client.submitForm(
            url = "$oauthBaseUrl/oauth/token",
            formParameters = parameters {
                append("client_id", CLIENT_ID)
                append("redirect_uri", REDIRECT_URI)
                append("grant_type", "refresh_token")
                append("refresh_token", refreshToken)
            },
        )
        val body = response.readBody()
        response.requireSuccess(body)
        return json.decodeFromString<OauthTokenResponse>(body).toAuth(previous)
    }

    suspend fun revoke(uid: String, accessToken: String) {
        runCatching {
            val response = client.post("$oauthBaseUrl/oauth/token/revoke/$uid") {
                header("Authorization", "Bearer $accessToken")
            }
            response.readBody()
        }
    }

    suspend fun userInfo(uid: String, accessToken: String, tokenType: String?): UserInfoDto {
        val response = client.get("$oauthBaseUrl/users/$uid/info") {
            header("Authorization", "${tokenType ?: "Bearer"} $accessToken")
        }
        val body = response.readBody()
        response.requireSuccess(body)
        return json.decodeFromString(body)
    }

    suspend fun tags(uid: String, accessToken: String, tokenType: String?): List<TagDto> {
        val response = client.get("$apiBaseUrl/tags/users/$uid") {
            header("Authorization", "${tokenType ?: "Bearer"} $accessToken")
        }
        val body = response.readBody()
        response.requireSuccess(body)
        val element = runCatching { json.parseToJsonElement(body) }.getOrElse {
            throw CoffeecAppApiException(response.status.value, serverMessage = "Unexpected tags response")
        }
        // The endpoint has been seen as an array, a wrapped list and a single bare tag. Only a
        // recognised shape may be treated as authoritative: an empty list clears the cached tag.
        return when (element) {
            is JsonArray -> json.decodeFromJsonElement<List<TagDto>>(element)
            is JsonObject -> {
                val tags = element["tags"]
                val data = element["data"]
                when {
                    tags is JsonArray -> json.decodeFromJsonElement<List<TagDto>>(tags)
                    data is JsonArray -> json.decodeFromJsonElement<List<TagDto>>(data)
                    "uid" in element || "sid" in element ->
                        listOf(json.decodeFromJsonElement<TagDto>(element))

                    else -> throw CoffeecAppApiException(
                        response.status.value,
                        serverMessage = "Unexpected tags response",
                    )
                }
            }

            else -> throw CoffeecAppApiException(
                response.status.value,
                serverMessage = "Unexpected tags response",
            )
        }
    }

    suspend fun addTag(uid: String, accessToken: String, tokenType: String?, tagUrl: String): TagDto {
        val response = client.post("$apiBaseUrl/tags/users/$uid") {
            header("Authorization", "${tokenType ?: "Bearer"} $accessToken")
            contentType(ContentType.Application.Json)
            setBody(AddTagRequest(uid = tagUrl))
        }
        val body = response.readBody()
        response.requireSuccess(body)
        return json.decodeFromString<TagDto>(body)
    }

    suspend fun removeTag(uid: String, accessToken: String, tokenType: String?, tagUid: String) {
        val response = client.delete("$apiBaseUrl/tags/$tagUid/users/$uid") {
            header("Authorization", "${tokenType ?: "Bearer"} $accessToken")
        }
        response.readBody().let { response.requireSuccess(it) }
    }

    suspend fun stickerInfo(
        uid: String,
        accessToken: String,
        tokenType: String?,
        sticker: String,
        latitude: Double? = null,
        longitude: Double? = null,
        accuracy: Double? = null,
    ): StickerInfoDto {
        val response = client.post("$apiBaseUrl/stickers/users/$uid/info") {
            header("Authorization", "${tokenType ?: "Bearer"} $accessToken")
            contentType(ContentType.Application.Json)
            setBody(
                StickerInfoRequest(
                    sticker = sticker,
                    selectionInfos = null,
                    extInfos = null,
                    lat = latitude,
                    lng = longitude,
                    accuracy = accuracy,
                ),
            )
        }
        val body = response.readBody()
        response.requireSuccess(body)
        return json.decodeFromString(body)
    }

    suspend fun openTransaction(
        uid: String,
        accessToken: String,
        tokenType: String?,
        sticker: String,
        opType: String = "wallet",
        uiAction: String = "scan",
    ): OpenTransactionDto {
        val response = client.post("$apiBaseUrl/payments/transactions/users/$uid/open") {
            header("Authorization", "${tokenType ?: "Bearer"} $accessToken")
            contentType(ContentType.Application.Json)
            setBody(
                OpenTransactionRequest(
                    sticker = sticker,
                    opType = opType,
                    selectBy = "none",
                    uiAction = uiAction,
                ),
            )
        }
        val body = response.readBody()
        response.requireSuccess(body)
        return json.decodeFromString(body)
    }

    suspend fun transactionStatus(
        uid: String,
        accessToken: String,
        tokenType: String?,
        transactionId: String,
    ): TransactionStatusDto {
        val response = client.get("$apiBaseUrl/payments/transactions/$transactionId/users/$uid/status") {
            header("Authorization", "${tokenType ?: "Bearer"} $accessToken")
        }
        val body = response.readBody()
        response.requireSuccess(body)
        return json.decodeFromString(body)
    }

    suspend fun closeTransaction(
        uid: String,
        accessToken: String,
        tokenType: String?,
        transactionId: String,
        opType: String = "wallet",
    ) {
        val response = client.post("$apiBaseUrl/payments/transactions/$transactionId/users/$uid/close") {
            header("Authorization", "${tokenType ?: "Bearer"} $accessToken")
            contentType(ContentType.Application.Json)
            setBody(CloseTransactionRequest(opType))
        }
        response.readBody().let { response.requireSuccess(it) }
    }

    suspend fun selectProducts(
        uid: String,
        accessToken: String,
        tokenType: String?,
        transactionId: String,
        code: String,
    ) {
        val response = client.post("$apiBaseUrl/payments/transactions/$transactionId/users/$uid/selections") {
            header("Authorization", "${tokenType ?: "Bearer"} $accessToken")
            contentType(ContentType.Application.Json)
            setBody(listOf(SelectionRequest(code = code)))
        }
        response.readBody().let { response.requireSuccess(it) }
    }

    suspend fun offlineTransaction(
        uid: String,
        accessToken: String,
        tokenType: String?,
        sticker: String,
        amountMilliEuros: Long,
        currency: String,
    ): OfflineTransactionDto {
        val response = client.post("$apiBaseUrl/payments/transactions/users/$uid/offline") {
            header("Authorization", "${tokenType ?: "Bearer"} $accessToken")
            contentType(ContentType.Application.Json)
            setBody(
                OfflineTransactionRequest(
                    sticker = sticker,
                    vends = listOf(VendRequest(amountMilliEuros, currency)),
                ),
            )
        }
        val body = response.readBody()
        response.requireSuccess(body)
        return runCatching { json.decodeFromString<OfflineTransactionDto>(body) }
            .getOrElse { OfflineTransactionDto() }
    }

    override fun close() {
        client.close()
    }

    private suspend fun HttpResponse.readBody(): String = runCatching { bodyAsText() }.getOrDefault("")

    private fun HttpResponse.requireSuccess(body: String) {
        if (status.value in 200..299) return
        throw parseError(status.value, body)
    }

    private fun parseError(httpStatus: Int, body: String): CoffeecAppApiException {
        val payload = runCatching { json.parseToJsonElement(body).jsonObject }.getOrNull()
        val data = payload?.get("data") as? JsonObject
        val message = data?.get("message")?.jsonPrimitive?.content
            ?: payload?.get("message")?.jsonPrimitive?.content
            ?: payload?.get("error_description")?.jsonPrimitive?.content
            ?: payload?.get("error")?.jsonPrimitive?.content
        val url = data?.get("url")?.jsonPrimitive?.content
        return CoffeecAppApiException(
            httpStatus = httpStatus,
            type = payload?.get("type")?.jsonPrimitive?.content,
            code = payload?.get("code")?.jsonPrimitive?.content,
            subCode = payload?.get("subCode")?.jsonPrimitive?.content,
            serverMessage = message,
            url = url,
        )
    }

    companion object {
        const val OAUTH_BASE_URL = "https://oauth.bitx.com/v1"
        const val API_BASE_URL = "https://api.bitx.com/v1"
        const val CLIENT_ID = "IjM6dEnKgGzuLaHeb7h6.oauth.venpay.eu"
        const val REDIRECT_URI = "eu.venpay.ui.app.coffecapp:/oauth2redirect"
        const val SCOPE =
            "users.read users.write payments.read payments.exec favourites.read favourites.write " +
                "issues.write notifications.read notifications.write merchants.read merchants.write"

        private const val VERIFIER_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"

        fun newVerifier(): String {
            val random = SecureRandom()
            return buildString(15) {
                repeat(15) { append(VERIFIER_ALPHABET[random.nextInt(VERIFIER_ALPHABET.length)]) }
            }
        }

        internal val json = Json {
            ignoreUnknownKeys = true
            isLenient = true
            explicitNulls = false
        }
    }
}

/** The OAuth tokens plus the account id every `/users/{uid}` path is built from. */
data class CoffeecAppAuth(
    val accessToken: String,
    val refreshToken: String?,
    val uid: String,
    val tokenType: String?,
    val expireEpochMillis: Long,
) {
    fun needsRefresh(now: Long = System.currentTimeMillis()): Boolean =
        refreshToken != null && now >= expireEpochMillis - 60_000L
}

class CoffeecAppApiException(
    val httpStatus: Int,
    val type: String? = null,
    val code: String? = null,
    val subCode: String? = null,
    val serverMessage: String? = null,
    val url: String? = null,
) : Exception(serverMessage ?: "CoffeecApp request failed (HTTP $httpStatus)") {

    val isUnauthorized: Boolean
        get() = httpStatus == 401 || type == "Unauthorized"

    val isInvalidCredentials: Boolean
        get() = httpStatus == 400 || httpStatus == 401
}

@Serializable
private data class OauthCodeResponse(val code: String? = null)

@Serializable
private data class OauthTokenResponse(
    @SerialName("access_token") val accessToken: String? = null,
    @SerialName("refresh_token") val refreshToken: String? = null,
    @SerialName("token_type") val tokenType: String? = null,
    val uid: String? = null,
    val expire: String? = null,
    @SerialName("expires_in") val expiresIn: Long? = null,
) {
    fun toAuth(previous: CoffeecAppAuth? = null): CoffeecAppAuth {
        val token = accessToken?.takeIf { it.isNotBlank() }
            ?: throw CoffeecAppApiException(200, serverMessage = "Missing access token")
        // A refresh response may omit the id and token type; keep what the session already has.
        val accountUid = uid?.takeIf { it.isNotBlank() }
            ?: previous?.uid
            ?: throw CoffeecAppApiException(200, serverMessage = "Missing user id")
        return CoffeecAppAuth(
            accessToken = token,
            refreshToken = refreshToken ?: previous?.refreshToken,
            uid = accountUid,
            tokenType = tokenType ?: previous?.tokenType,
            expireEpochMillis = parseExpire(expire, expiresIn),
        )
    }
}

private fun parseExpire(expire: String?, expiresIn: Long?): Long {
    val now = System.currentTimeMillis()
    if (!expire.isNullOrBlank()) {
        runCatching { return Instant.parse(expire).toEpochMilli() }
        runCatching { return java.time.OffsetDateTime.parse(expire).toInstant().toEpochMilli() }
        expire.toLongOrNull()?.let { value ->
            return if (value > 10_000_000_000L) value else now + value * 1000
        }
    }
    return now + (expiresIn ?: 3600L) * 1000
}

@Serializable
data class UserInfoDto(
    val wallet: WalletDto? = null,
    val ccards: List<JsonObject>? = null,
    val user: JsonObject? = null,
    val profile: JsonObject? = null,
) {
    // The snapshot's profile keys are not documented, so these accept the usual spellings and
    // give up quietly: the account page works with just the phone number.

    /** The account holder's name, when the snapshot has one. */
    val displayName: String?
        get() {
            for (source in listOfNotNull(profile, user)) {
                val first = source.text("firstName", "firstname", "first_name", "givenName", "name")
                val last = source.text("lastName", "lastname", "last_name", "familyName", "surname")
                if (first != null || last != null) return listOfNotNull(first, last).joinToString(" ")
                source.text("fullName", "displayName", "nickname", "username")?.let { return it }
            }
            return null
        }

    val email: String?
        get() = listOfNotNull(profile, user).firstNotNullOfOrNull { it.text("email", "mail") }

    val username: String?
        get() = listOfNotNull(user, profile).firstNotNullOfOrNull { it.text("username", "nickname") }

    /** ISO (`2004-05-19`, with or without a time) or Italian (`19/05/2004`) dates. */
    val birthDate: LocalDate?
        get() {
            val raw = listOfNotNull(profile, user).firstNotNullOfOrNull {
                it.text("birth_date", "birthDate", "birthdate", "dateOfBirth")
            } ?: return null
            return runCatching { LocalDate.parse(raw.take(10)) }.getOrNull()
                ?: runCatching { LocalDate.parse(raw, DateTimeFormatter.ofPattern("dd/MM/yyyy")) }.getOrNull()
        }

    val sex: CoffeecAppSex?
        get() {
            val raw = listOfNotNull(profile, user).firstNotNullOfOrNull { it.text("sex", "gender") } ?: return null
            return when (raw.lowercase()) {
                "m", "male", "maschio", "uomo" -> CoffeecAppSex.Male
                "f", "female", "femmina", "donna" -> CoffeecAppSex.Female
                "o", "other", "altro", "x" -> CoffeecAppSex.Other
                else -> null
            }
        }

    private fun JsonObject.text(vararg keys: String): String? = keys.firstNotNullOfOrNull { key ->
        (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() }
    }
}

@Serializable
data class WalletDto(
    val totalBalance: Long = 0,
    val subWallets: List<SubWalletDto>? = null,
)

@Serializable
data class SubWalletDto(
    val id: String? = null,
    val type: String? = null,
    val balance: Long = 0,
    val currency: String? = null,
    val displayName: String? = null,
    val isPrivate: Boolean = false,
    val merchantUId: String? = null,
)

@Serializable
data class TagDto(val uid: String? = null, val sid: String? = null)

@Serializable
private data class AddTagRequest(val uid: String)

@Serializable
private data class StickerInfoRequest(
    val sticker: String,
    val selectionInfos: List<JsonObject>? = null,
    val extInfos: List<JsonObject>? = null,
    val lat: Double? = null,
    val lng: Double? = null,
    val accuracy: Double? = null,
)

@Serializable
data class StickerInfoDto(
    val code: String? = null,
    val exists: Boolean = false,
    val disabled: Boolean = false,
    val currency: String? = null,
)

@Serializable
private data class OpenTransactionRequest(
    val sticker: String,
    val opType: String,
    val selectBy: String,
    val uiAction: String,
)

@Serializable
data class OpenTransactionDto(
    @SerialName("transactionId") val transactionId: String? = null,
    val subWalletId: String? = null,
    val maxCashInsertAmount: Long? = null,
)

@Serializable
data class TransactionStatusDto(val status: String? = null)

@Serializable
private data class CloseTransactionRequest(val opType: String)

@Serializable
private data class SelectionRequest(val code: String, val options: List<SelectionOption> = emptyList())

@Serializable
private data class SelectionOption(val id: String, val value: String = "")

@Serializable
private data class OfflineTransactionRequest(val sticker: String, val vends: List<VendRequest>)

@Serializable
private data class VendRequest(val amount: Long, val currency: String, val selection: String = "")

@Serializable
data class OfflineTransactionDto(
    @SerialName("transactionId") val transactionId: String? = null,
)
