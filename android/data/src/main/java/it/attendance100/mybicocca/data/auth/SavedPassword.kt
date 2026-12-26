package it.attendance100.mybicocca.data.auth

import io.ktor.client.call.HttpClientCall
import io.ktor.client.plugins.api.Send
import io.ktor.client.plugins.api.createClientPlugin
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import it.attendance100.mybicocca.data.local.credentials.AccountCredentials
import it.attendance100.mybicocca.data.local.credentials.CredentialsStore
import it.attendance100.mybicocca.data.network.neverReachedServer
import it.attendance100.mybicocca.data.remote.esse3.exception.Esse3Exception
import it.attendance100.mybicocca.domain.model.account.AccountId
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.io.IOException
import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.CoroutineContext

/**
 * Keeps an account's saved Esse3 password from being sent again after a refusal, which could lock
 * the student's university account. Every request carries the password, so it stands before all of
 * them:
 *
 * - Until Esse3 has accepted the password within the last minute, requests go one at a time. The
 *   first one tells the others whether the password still works.
 * - Within that minute they go together, but [Limits] says how many: few until the first answer
 *   after a pause, then as many as the HTTP client sends to one host anyway. A refusal holds back
 *   all that haven't left. A password changed in that very minute so leaves that many times at
 *   most, and once more with the sign-in that settles it.
 * - After a refusal the public side of Esse3 is asked first ([ServiceHealth]). While that is down
 *   nothing is sent and nothing is concluded. When it answers, one sign-in settles it: accepted
 *   means that only that one address said no; a second refusal is final.
 * - The refusals are counted beside the password ([CredentialsStore]), so the background refresh
 *   and a restart of the app go on from there. Only a password typed by the student starts anew.
 */
class SavedPassword(
    private val accountId: AccountId,
    private val credentials: AccountCredentials,
    private val store: CredentialsStore,
    private val health: ServiceHealth,
    limits: Limits = Limits(),
    private val now: () -> Long = System::currentTimeMillis,
) {
    /** How many requests may be on their way: [afterPause] until one is answered, [atOnce] then. */
    class Limits(val afterPause: Int = 3, val atOnce: Int = 5)

    /** Signs in with the password, to learn whether Esse3 accepts it; throws as any request does. */
    lateinit var signIn: suspend () -> Unit

    private val turn = Mutex()
    private val afterPause = Semaphore(limits.afterPause)
    private val onTheirWay = Semaphore(limits.atOnce)

    @Volatile
    private var acceptedAt = NEVER

    @Volatile
    private var refusedAt = NEVER

    /** A refusal is still to be settled, so nobody sends anything but the sign-in that does it. */
    @Volatile
    private var inDoubt = false

    /** When a sign-in last settled a refusal in the password's favour. */
    @Volatile
    private var settledAt = NEVER

    @Volatile
    private var outage: Outage? = null

    private class Outage(val at: Long, val cause: Throwable)

    /**
     * Sends a request with [proceed], once the password may leave. A request held back by another's
     * refusal or outage isn't sent at all; one that changes something ([isChange]) then fails with a
     * refusal or an unavailable service, never with a lost answer that could mean it went through.
     */
    suspend fun send(isChange: Boolean, proceed: suspend () -> HttpClientCall): HttpClientCall {
        if (currentCoroutineContext()[SettlingContext] != null) return proceed()
        while (true) {
            if (!acceptedWithin(TRUSTED_FOR_MS)) leadOrWait(isChange, proceed)?.let { return it }
            val sent = sendInTurn(proceed) ?: continue
            if (!sent.refused) return sent.call
            turn.withLock {
                when {
                    // Settled since this request went out: it may simply go again.
                    settledAt >= sent.at -> Unit
                    // Settled just before it went out: it is this address that says no.
                    sent.at - settledAt < TRUSTED_FOR_MS -> {
                        acceptedAt = maxOf(acceptedAt, settledAt)
                        inDoubt = false
                        return sent.call
                    }
                    else -> settleBefore(isChange)
                }
            }
            return proceed()
        }
    }

    private class Sent(val call: HttpClientCall, val at: Long, val refused: Boolean)

    /** Sends when it is this request's turn; null when the password is in doubt by then. */
    private suspend fun sendInTurn(proceed: suspend () -> HttpClientCall): Sent? {
        if (!acceptedWithin(PAUSE_MS)) {
            // The first answer lets everyone else go on, so nobody waits for these to end.
            afterPause.withPermit {
                if (!acceptedWithin(PAUSE_MS)) return onTheirWay.withPermit { sendIfTrusted(proceed) }
            }
        }
        return onTheirWay.withPermit { sendIfTrusted(proceed) }
    }

    private suspend fun sendIfTrusted(proceed: suspend () -> HttpClientCall): Sent? {
        // While this one waited, another may have been refused.
        if (!acceptedWithin(TRUSTED_FOR_MS)) return null
        val sentAt = now()
        val call = proceed()
        val refused = call.refusesPassword()
        if (!refused) noteAnswer(call, sentAt)
        // Before the next one takes the turn.
        else if (sentAt > settledAt) distrust()
        return Sent(call, sentAt, refused)
    }

    /** The request's answer when it was the one to go first, null when another has meanwhile. */
    private suspend fun leadOrWait(isChange: Boolean, proceed: suspend () -> HttpClientCall): HttpClientCall? {
        val askedAt = now()
        turn.withLock {
            // Whoever waited for a request that got no answer won't get one either.
            outage?.takeIf { it.at > askedAt }?.let { throw if (isChange) it.cause.asNotSent() else it.cause }
            if (acceptedWithin(TRUSTED_FOR_MS)) return null
            try {
                if (store.refusals(accountId) == 0 && !inDoubt) {
                    val sentAt = now()
                    val call = proceed()
                    if (!call.refusesPassword()) {
                        noteAnswer(call, sentAt)
                        return call
                    }
                }
                settleBefore(isChange)
            } catch (cause: Throwable) {
                if (currentCoroutineContext().isActive) outage = Outage(now(), cause)
                throw cause
            }
        }
        return null
    }

    private suspend fun settleBefore(isChange: Boolean) = try {
        settle()
    } catch (cause: IOException) {
        throw if (isChange) cause.asNotSent() else cause
    }

    /** Returns when Esse3 accepts the password after all; throws when it doesn't, or can't be asked. */
    private suspend fun settle() {
        distrust()
        if (store.refusals(accountId) == 0) store.setRefusals(accountId, credentials, 1)
        if (store.refusals(accountId) >= CredentialsStore.FINAL_REFUSALS) throw refused()
        if (!health.esse3Answers()) throw unavailable()
        try {
            withContext(SettlingContext()) { signIn() }
        } catch (cause: Esse3Exception) {
            if (!cause.refusesPassword()) throw cause
            store.setRefusals(accountId, credentials, CredentialsStore.FINAL_REFUSALS)
            throw refused()
        }
        store.setRefusals(accountId, credentials, 0)
        settledAt = now()
        inDoubt = false
        acceptedAt = settledAt
    }

    private fun distrust() {
        inDoubt = true
        refusedAt = now()
        acceptedAt = NEVER
    }

    private fun acceptedWithin(ms: Long) = now() - acceptedAt in 0 until ms

    /** An error page says nothing about the password, so only an answer of Esse3 itself counts. */
    private fun noteAnswer(call: HttpClientCall, sentAt: Long) {
        val response = call.response
        val fromEsse3 = response.status.value < 500 &&
            response.status != HttpStatusCode.TooManyRequests &&
            response.contentType()?.match(ContentType.Text.Html) != true
        if (fromEsse3 && sentAt > refusedAt) acceptedAt = maxOf(acceptedAt, sentAt)
    }

    /** Marks what [settle] itself sends, which must not wait for its own turn. */
    private class SettlingContext : AbstractCoroutineContextElement(Key) {
        companion object Key : CoroutineContext.Key<SettlingContext>
    }

    private companion object {
        const val NEVER = Long.MIN_VALUE / 2
        const val TRUSTED_FOR_MS = 60_000L
        const val PAUSE_MS = 10_000L

        /** For a change that was held back: what stopped it, without a doubt whether it was sent. */
        fun Throwable.asNotSent(): Throwable = if (this is IOException && !neverReachedServer()) unavailable() else this

        fun refused() = Esse3Exception(
            statusCode = HttpStatusCode.Unauthorized.value,
            errorCode = null,
            errorMessage = "Esse3 refused the saved password; the student has to type it.",
        )

        fun unavailable() = Esse3Exception(
            statusCode = HttpStatusCode.ServiceUnavailable.value,
            errorCode = null,
            errorMessage = "Esse3 is unavailable, so its refusal says nothing about the password.",
        )
    }
}

class SavedPasswordConfig {
    lateinit var password: SavedPassword
}

/** Sends every request of an account's Esse3 client through its [SavedPassword]. */
val SavedPasswordGuard = createClientPlugin("SavedPasswordGuard", ::SavedPasswordConfig) {
    val password = pluginConfig.password
    on(Send) { request ->
        val isChange = request.method != HttpMethod.Get && request.method != HttpMethod.Head
        password.send(isChange) { proceed(request) }
    }
}

/** Esse3 refuses a password with a 401, or with a 403 that names the "credenziali". */
private suspend fun HttpClientCall.refusesPassword(): Boolean = when (response.status) {
    HttpStatusCode.Unauthorized -> true
    HttpStatusCode.Forbidden -> try {
        CREDENTIALS in response.bodyAsText().lowercase()
    } catch (_: IOException) {
        false
    }
    else -> false
}

internal fun Esse3Exception.refusesPassword(): Boolean =
    statusCode == 401 || (statusCode == 403 && CREDENTIALS in errorMessage.lowercase())

private const val CREDENTIALS = "credenziali"
