package it.attendance100.mybicocca.data.coffeecapp

import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppBearerAuth
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppOAuthToken
import it.attendance100.mybicocca.data.remote.coffeecapp.exception.CoffeecAppException
import java.security.SecureRandom
import java.time.Instant
import java.time.OffsetDateTime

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

    fun toBearerAuth(): CoffeecAppBearerAuth = CoffeecAppBearerAuth(token = accessToken)
}

private const val VERIFIER_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"

/** Generates a 15-character alphanumeric PKCE `plain` verifier expected by BitX OAuth. */
internal fun newCoffeecAppPkceVerifier(): String {
    val random = SecureRandom()
    return buildString(15) {
        repeat(15) { append(VERIFIER_ALPHABET[random.nextInt(VERIFIER_ALPHABET.length)]) }
    }
}

internal fun CoffeecAppOAuthToken.toAuth(previous: CoffeecAppAuth? = null): CoffeecAppAuth {
    val token = accessToken?.takeIf { it.isNotBlank() }
        ?: throw CoffeecAppException(200, null, "Missing access token", serverMessage = "Missing access token")
    // A refresh response may omit the id and token type; keep what the session already has.
    val accountUid = uid?.takeIf { it.isNotBlank() }
        ?: previous?.uid
        ?: throw CoffeecAppException(200, null, "Missing user id", serverMessage = "Missing user id")
    return CoffeecAppAuth(
        accessToken = token,
        refreshToken = refreshToken ?: previous?.refreshToken,
        uid = accountUid,
        tokenType = tokenType ?: previous?.tokenType,
        expireEpochMillis = parseCoffeecAppExpire(expire, expiresIn),
    )
}

private fun parseCoffeecAppExpire(expire: String?, expiresIn: Long?): Long {
    val now = System.currentTimeMillis()
    if (!expire.isNullOrBlank()) {
        runCatching { return Instant.parse(expire).toEpochMilli() }
        runCatching { return OffsetDateTime.parse(expire).toInstant().toEpochMilli() }
        expire.toLongOrNull()?.let { value ->
            return if (value > 10_000_000_000L) value else now + value * 1000
        }
    }
    return now + (expiresIn ?: 3600L) * 1000
}
