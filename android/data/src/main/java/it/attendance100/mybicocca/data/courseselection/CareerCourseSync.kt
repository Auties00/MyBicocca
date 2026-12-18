package it.attendance100.mybicocca.data.courseselection

import android.util.Log
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.inDisplayOrder
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.repository.CareerCourseRepository
import it.attendance100.mybicocca.domain.repository.TranscriptRepository
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Reads the transcript and the plan of every career of the active account in the background, one
 * career at a time, open careers first: the e-learning filters and the search need them for every
 * career, not only the one a page shows. Checked when an account becomes the active one and when
 * the app comes to the foreground; each read is skipped while its copy is fresh. The Esse3 calls
 * wait their turn in the credential's budget, so pages the student opens are not starved.
 */
@Singleton
class CareerCourseSync @Inject constructor(
    private val observeActiveAccount: ObserveActiveAccountUseCase,
    private val transcriptRepository: TranscriptRepository,
    private val careerCourseRepository: CareerCourseRepository,
    @ApplicationScope private val scope: CoroutineScope,
) : DefaultLifecycleObserver {

    private val running = Mutex()
    private var started = false

    /** Idempotent: the activity's onCreate can run more than once per process. */
    fun start() {
        if (started) return
        started = true
        scope.launch {
            observeActiveAccount()
                .map { account -> account?.academic?.careers?.map { it.id } }
                .distinctUntilChanged()
                .collect {
                    // What the student opens first gets the budget first.
                    delay(START_DELAY_MS)
                    syncAll()
                }
        }
        scope.launch(Dispatchers.Main) { ProcessLifecycleOwner.get().lifecycle.addObserver(this@CareerCourseSync) }
    }

    override fun onStart(owner: LifecycleOwner) {
        scope.launch { syncAll() }
    }

    private suspend fun syncAll() {
        if (!running.tryLock()) return
        try {
            val careers = observeActiveAccount().first()?.academic?.careers.orEmpty().inDisplayOrder()
            careers.forEach { sync(it) }
        } finally {
            running.unlock()
        }
    }

    private suspend fun sync(career: Career) {
        try {
            transcriptRepository.refresh(career.id)
            careerCourseRepository.refresh(career, maxAgeMs = if (career.status.isOpen) OPEN_MAX_AGE_MS else CLOSED_MAX_AGE_MS)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Reading the courses of career ${career.id.value} failed", e)
        }
    }

    private companion object {
        const val TAG = "CareerCourseSync"
        const val START_DELAY_MS = 5_000L
        const val OPEN_MAX_AGE_MS = 24L * 60L * 60_000L

        /** A closed career's plan no longer changes, so it is read again only once a week. */
        const val CLOSED_MAX_AGE_MS = 7L * 24L * 60L * 60_000L
    }
}
