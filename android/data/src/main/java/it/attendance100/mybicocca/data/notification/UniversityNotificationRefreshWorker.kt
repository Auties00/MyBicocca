package it.attendance100.mybicocca.data.notification

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.network.isOutage
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.ExamRepository
import it.attendance100.mybicocca.domain.repository.TaxRepository
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import java.time.YearMonth

/**
 * Refreshes the active account's career data periodically so new results and invoices are found.
 * It comes back sooner after an outage, and does nothing while Esse3 waits for the student's
 * password.
 */
@HiltWorker
class UniversityNotificationRefreshWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val sessionManager: SessionManager,
    private val exams: ExamRepository,
    private val taxes: TaxRepository,
    private val calendar: CalendarRepository,
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val account = sessionManager.activeAccount.value ?: return Result.success()
        if (sessionManager.endedAccess(account.id)?.services.orEmpty().contains(AccountService.ESSE3)) return Result.success()
        val failures = coroutineScope {
            account.academic.careers.map { career ->
                async {
                    runCatching {
                        exams.getExamResults(career.id)
                        exams.getExamCalls(career.id)
                        taxes.getInvoices(career.id)
                        calendar.refreshMonth(account.id, YearMonth.now(), listOf(CalendarScope.Career(career.id)), force = true)
                    }.exceptionOrNull()
                }
            }.awaitAll().filterNotNull()
        }
        currentCoroutineContext().ensureActive()
        return if (failures.any { it.isOutage() }) Result.retry() else Result.success()
    }
}
