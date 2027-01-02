package it.attendance100.mybicocca.data.auth

import android.util.Log
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.career.RefreshCareersUseCase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import java.time.Duration
import java.time.Instant
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Keeps the active account's careers current, as the web app does: once a day, checked when an
 * account becomes the active one (a sign-in, a switch, the app starting) and whenever the app
 * comes to the foreground. A career that started or ended since the last read shows up without
 * signing in again. Failures wait for the next check.
 */
@Singleton
class CareerRefresher @Inject constructor(
    private val observeActiveAccount: ObserveActiveAccountUseCase,
    private val refreshCareers: RefreshCareersUseCase,
    @ApplicationScope private val scope: CoroutineScope,
) : DefaultLifecycleObserver {

    private val running = Mutex()
    private var started = false

    /** Idempotent: the activity's onCreate can run more than once per process. */
    fun start() {
        if (started) return
        started = true
        scope.launch {
            observeActiveAccount().map { it?.id }.distinctUntilChanged().collect { refreshIfStale() }
        }
        scope.launch(Dispatchers.Main) { ProcessLifecycleOwner.get().lifecycle.addObserver(this@CareerRefresher) }
    }

    override fun onStart(owner: LifecycleOwner) {
        scope.launch { refreshIfStale() }
    }

    private suspend fun refreshIfStale() {
        if (!running.tryLock()) return
        try {
            val account = observeActiveAccount().first() ?: return
            if (Duration.between(account.lastSyncedAt, Instant.now(AppClock.clock)) < MAX_AGE) return
            refreshCareers(account.id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Refreshing the careers failed", e)
        } finally {
            running.unlock()
        }
    }

    private companion object {
        const val TAG = "CareerRefresher"
        val MAX_AGE: Duration = Duration.ofDays(1)
    }
}
