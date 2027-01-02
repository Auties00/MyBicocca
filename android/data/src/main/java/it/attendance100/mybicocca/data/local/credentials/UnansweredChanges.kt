package it.attendance100.mybicocca.data.local.credentials

import android.content.SharedPreferences
import dagger.Lazy
import it.attendance100.mybicocca.domain.model.account.AccountId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * Remembers an order, a top-up or a payment from just before it goes out until its answer is known.
 * One that never got a clear answer stays, also when the app is closed meanwhile, until the student
 * has been told about it: not knowing is what makes them pay twice.
 */
internal class UnansweredChanges(
    private val key: String,
    private val prefs: Lazy<SharedPreferences>,
    private val now: () -> Long = System::currentTimeMillis,
) {
    /**
     * @property account The account it was sent under, to forget it with that.
     * @property user Whom the service knows the student as.
     * @property at When it was sent, which no two have in common.
     */
    data class Change(val kind: String, val account: String, val user: String, val at: Long, val isTold: Boolean = false)

    /** @property sentHere Those of this run of the app; [underWay] still wait for an answer. */
    private data class State(val all: List<Change>, val sentHere: Set<Long> = emptySet(), val underWay: Set<Long> = emptySet())

    private val state = MutableStateFlow<State?>(null)
    private val turn = Mutex()

    /** Those the student has to be told about, the oldest first. */
    val untold: Flow<List<Change>> = flow {
        update { it }
        emitAll(state.filterNotNull().map { now -> now.all.filterNot { it.isTold || it.at in now.underWay } })
    }.distinctUntilChanged()

    /** Runs [send], which gives up with an exception that [isUnclear] when nothing tells what became of the change. */
    suspend inline fun <T> during(kind: String, account: String, user: String, isUnclear: (Throwable) -> Boolean, send: () -> T): T {
        val change = begin(kind, account, user)
        var unclear = false
        try {
            return send()
        } catch (cause: Throwable) {
            unclear = isUnclear(cause)
            throw cause
        } finally {
            end(change, unclear)
        }
    }

    /** To be called right before the change goes out, and [end] once nothing more is awaited of it. */
    suspend fun begin(kind: String, account: String, user: String): Change {
        lateinit var change: Change
        update { state ->
            change = Change(kind, account, user, at = maxOf(now(), (state.all.maxOfOrNull { it.at } ?: 0) + 1))
            State(state.all + change, state.sentHere + change.at, state.underWay + change.at)
        }
        return change
    }

    /** @param isUnclear Nothing tells whether it was carried out. */
    suspend fun end(change: Change, isUnclear: Boolean) = update { state ->
        state.copy(
            all = if (isUnclear) state.all else state.all.filterNot { it.at == change.at },
            underWay = state.underWay - change.at,
        )
    }

    suspend fun told(kind: String, user: String) = update { state ->
        state.copy(all = state.all.map { if (it.kind == kind && it.user == user && it.at !in state.underWay) it.copy(isTold = true) else it })
    }

    /**
     * Whether a change from before the app was closed may still arrive: until then it would look
     * like the next one.
     */
    suspend fun mayStillArrive(kind: String, user: String): Boolean {
        update { it }
        val state = state.value ?: return false
        return state.all.any { it.kind == kind && it.user == user && it.at !in state.sentHere && !it.isPast() }
    }

    suspend fun forgetAccount(account: AccountId) = update { state ->
        state.copy(all = state.all.filterNot { it.account == account.value })
    }

    private fun Change.isPast() = now() - at !in 0 until MAY_ARRIVE_FOR_MS

    /** Not in the background: it has to be written before the change goes out. */
    private suspend fun update(change: (State) -> State) = withContext(NonCancellable + Dispatchers.IO) {
        turn.withLock {
            val before = state.value ?: State(runCatching { prefs.get().getString(key, null) }.getOrNull().toChanges())
            val after = change(before).let { state -> state.copy(all = state.all.filterNot { it.isTold && it.isPast() }) }
            if (after.all != before.all) runCatching {
                prefs.get().edit().apply { if (after.all.isEmpty()) remove(key) else putString(key, after.all.toText()) }.commit()
            }
            state.value = after
        }
    }

    private fun List<Change>.toText() = joinToString("\n") { "${it.kind}|${it.account}|${it.at}|${it.isTold}|${it.user}" }

    private fun String?.toChanges(): List<Change> = this?.lines().orEmpty().mapNotNull { line ->
        val parts = line.split('|', limit = 5)
        if (parts.size < 5) return@mapNotNull null
        Change(parts[0], parts[1], parts[4], at = parts[2].toLongOrNull() ?: return@mapNotNull null, isTold = parts[3].toBoolean())
    }

    private companion object {
        /** Far longer than a request can be on its way. */
        const val MAY_ARRIVE_FOR_MS = 24 * 60 * 60_000L
    }
}
