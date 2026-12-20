package it.attendance100.mybicocca.data.notification

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.ExamRepository
import it.attendance100.mybicocca.domain.repository.TaxRepository
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import java.time.YearMonth

/** Refreshes the active account's career data periodically so new results and invoices are found. */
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
        val careers = account.academic.careers
        if (careers.isEmpty()) return Result.success()
        return runCatching {
            coroutineScope {
                careers.map { career -> async {
                    runCatching {
                        exams.getExamResults(career.id)
                        exams.getExamCalls(career.id)
                        taxes.getInvoices(career.id)
                        calendar.refreshMonth(account.id, YearMonth.now(), listOf(CalendarScope.Career(career.id)), force = true)
                    }
                } }.forEach { it.await() }
            }
            Result.success()
        }.getOrElse { Result.retry() }
    }
}
