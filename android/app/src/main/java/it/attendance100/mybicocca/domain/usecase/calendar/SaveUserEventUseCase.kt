package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.calendar.SeriesScope
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import javax.inject.Inject

/**
 * Saves a personal event, offline like every calendar edit. On a repeating event [SeriesScope.Only]
 * changes just one occurrence ("Solo questo") and [SeriesScope.All] the whole series ("Tutta la
 * serie").
 */
class SaveUserEventUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
) {
    suspend operator fun invoke(series: UserEventSeries, scope: SeriesScope = SeriesScope.All): UserEventSeries =
        repository.upsertSeries(series, scope)
}
