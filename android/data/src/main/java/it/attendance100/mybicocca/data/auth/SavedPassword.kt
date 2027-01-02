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
import it.attendance100.mybicocca.data.network.NOT_SENT
import it.attendance100.mybicocca.data.network.neverReachedServer
import it.attendance100.mybicocca.data.remote.esse3.exception.Esse3Exception
import it.attendance100.mybicocca.domain.model.account.AccountId
import kotlinx.coroutines.CancellationException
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
 *   means that only that one address said no; a second refusal is final. Every refusal is settled
 *   like this, also one right after another: the password may have been changed in between.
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

    /** How many refusals there have been: an answer to a request sent before the last one is old. */
    @Volatile
    private var refusals = 0

    /** A refusal is still to be settled, so nobody sends anything but the sign-in that does it. */
    @Volatile
    private var inDoubt = false

    /** How often a sign-in has settled a refusal in the password's favour. */
    @Volatile
    private var settled = 0

    /** When a sign-in that was to settle a refusal last got no answer about the password. */
    @Volatile
    private var unansweredAt = NEVER

    @Volatile
    private var signInLeft = false

    /** A sign-in has a connection and goes out on it: from here on Esse3 may read the password. */
    fun signInLeaves() {
        signInLeft = true
    }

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
        val settledBefore = settled
        while (true) {
            if (!acceptedWithin(TRUSTED_FOR_MS)) leadOrWait(isChange, proceed)?.let { return it }
            val sent = sendInTurn(proceed) ?: continue
            // Refused although Esse3 accepted the password while this request waited: it is its
            // address that says no. The next request settles again whether it still is.
            if (!sent.refused || sent.settled != settledBefore) return sent.call
            turn.withLock {
                // Settled since this request went out: it may simply go again.
                if (settled == sent.settled) settleBefore(isChange)
            }
        }
    }

    private class Sent(val call: HttpClientCall, val settled: Int, val refused: Boolean)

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
        val settledThen = settled
        val refusalsThen = refusals
        val sentAt = now()
        val call = proceed()
        val refused = call.refusesPassword()
        // Before the next one takes the turn. A sign-in accepted in the meantime doesn't outweigh
        // the refusal: nobody can tell which of the two Esse3 answered last.
        if (refused) distrust() else noteAnswer(call, sentAt, refusalsThen)
        return Sent(call, settledThen, refused)
    }

    /** The request's answer when it was the one to go first, null when another has meanwhile. */
    private suspend fun leadOrWait(isChange: Boolean, proceed: suspend () -> HttpClientCall): HttpClientCall? {
        val askedAt = now()
        turn.withLock {
            // Whoever waited for a request that got no answer won't get one either.
            outage?.takeIf { it.at > askedAt }?.let { throw if (isChange) it.cause.asHeldBack() else it.cause }
            if (acceptedWithin(TRUSTED_FOR_MS)) return null
            try {
                if (store.refusals(accountId) == 0) {
                    // Those that left while the password was trusted may still be on their way.
                    onTheirWay.withPermit { if (inDoubt) null else sendFirst(proceed) }?.let { return it }
                }
                settleBefore(isChange)
            } catch (cause: Throwable) {
                if (currentCoroutineContext().isActive) outage = Outage(now(), cause)
                throw cause
            }
        }
        return null
    }

    /** The answer, or null when it refuses the password. */
    private suspend fun sendFirst(proceed: suspend () -> HttpClientCall): HttpClientCall? {
        val refusalsThen = refusals
        val sentAt = now()
        val call = proceed()
        if (call.refusesPassword()) return null
        noteAnswer(call, sentAt, refusalsThen)
        return call
    }

    private suspend fun settleBefore(isChange: Boolean) = try {
        settle()
    } catch (cause: CancellationException) {
        throw cause
    } catch (cause: Exception) {
        throw if (isChange) cause.asHeldBack() else cause
    }

    /**
     * Returns when Esse3 accepts the password after all; throws when it doesn't, or can't be asked.
     * A refusal that arrives in the meantime keeps the password in doubt, for the next one to settle.
     */
    private suspend fun settle() {
        distrust()
        val refusalsThen = refusals
        val refusedAt = now()
        if (store.refusals(accountId) == 0) store.setRefusals(accountId, credentials, 1)
        if (store.refusals(accountId) >= CredentialsStore.FINAL_REFUSALS) throw refused()
        // Esse3 may have read the password and refused it all the same.
        if (now() - unansweredAt in 0 until UNANSWERED_FOR_MS) throw unavailable()
        if (!health.esse3Answers(since = refusedAt)) throw unavailable()
        signInLeft = false
        try {
            withContext(SettlingContext()) { signIn() }
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            if ((cause as? Esse3Exception)?.refusesPassword() != true) {
                // While it was still looking for a connection, it can be tried again right away.
                if (signInLeft) unansweredAt = now()
                throw cause
            }
            store.setRefusals(accountId, credentials, CredentialsStore.FINAL_REFUSALS)
            throw refused()
        }
        store.setRefusals(accountId, credentials, 0)
        synchronized(this) {
            settled++
            if (refusals == refusalsThen) {
                inDoubt = false
                acceptedAt = now()
            }
        }
    }

    @Synchronized
    private fun distrust() {
        inDoubt = true
        refusals++
        acceptedAt = NEVER
    }

    private fun acceptedWithin(ms: Long) = !inDoubt && now() - acceptedAt in 0 until ms

    /** An error page says nothing about the password, so only an answer of Esse3 itself counts. */
    @Synchronized
    private fun noteAnswer(call: HttpClientCall, sentAt: Long, refusalsThen: Int) {
        val response = call.response
        val fromEsse3 = response.status.value < 500 &&
            response.status != HttpStatusCode.TooManyRequests &&
            response.contentType()?.match(ContentType.Text.Html) != true
        if (fromEsse3 && refusals == refusalsThen) acceptedAt = maxOf(acceptedAt, sentAt)
    }

    /** Marks what [settle] itself sends, which must not wait for its own turn. */
    private class SettlingContext : AbstractCoroutineContextElement(Key) {
        companion object Key : CoroutineContext.Key<SettlingContext>
    }

    private companion object {
        const val NEVER = Long.MIN_VALUE / 2
        const val TRUSTED_FOR_MS = 60_000L
        const val PAUSE_MS = 10_000L
        const val UNANSWERED_FOR_MS = 5 * 60_000L

        /** For a change that was held back: what stopped it, without a doubt whether it was sent. */
        fun Throwable.asHeldBack(): Throwable =
            if (neverReachedServer() || (this as? Esse3Exception)?.refusesPassword() == true) this else unavailable()

        fun refused() = Esse3Exception(
            statusCode = HttpStatusCode.Unauthorized.value,
            errorCode = null,
            errorMessage = "Esse3 refused the saved password; the student has to type it.",
        )

        fun unavailable() = Esse3Exception(
            statusCode = HttpStatusCode.ServiceUnavailable.value,
            errorCode = NOT_SENT,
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
