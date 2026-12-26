package it.attendance100.mybicocca.domain.model.library

import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/**
 * Real-time status of a library, from Affluences live data. Occupancy is reported either as an
 * exact percentage (the Bicocca libraries have sensors) or, as a fallback, an estimated crowd
 * level. Shown on the Biblioteca landing cards and library detail page.
 *
 * It describes the moment it was given: whether the library is open now is told by [holdsAt] and
 * [libraryOpenAt], never by [isOpen] alone. All times are on the libraries' wall clock
 * ([LibraryZoneId]).
 *
 * @property isOpen Whether the library was open when Affluences answered.
 * @property statusText Localized message such as "Chiude alle 22:00" / "Apre alle 08:30"; null
 * when unknown.
 * @property occupancyPercentage Sensor-measured occupancy percentage; null when unavailable.
 * @property crowdLevel Estimated crowd level used as the fallback when no exact percentage is
 * reported; null when unknown.
 * @property todayForecast The day's occupancy forecast ranges; empty in the light children
 * listing, populated by the full per-library status.
 * @property forecastDate Calendar date carried inside the forecast ranges (site zone, Europe/Rome);
 * null when the payload carries no date.
 * @property answeredAt When Affluences gave this answer; null when unknown.
 * @property closesAt When an open library closes; null when closed or not told.
 * @property opensAt When a closed library opens again; null when open or not told.
 */
data class LibraryLiveStatus(
    val isOpen: Boolean,
    val statusText: String?,
    val occupancyPercentage: Int?,
    val crowdLevel: LibraryCrowd?,
    val todayForecast: List<LibraryForecastPoint>,
    val forecastDate: LocalDate? = null,
    val answeredAt: LocalDateTime? = null,
    val closesAt: LocalDateTime? = null,
    val opensAt: LocalDateTime? = null,
)

/** How long an answer that names no closing or opening still to come is taken at its word. */
private val FreshAnswer: Duration = Duration.ofMinutes(5)

/**
 * Whether this answer can still be repeated at [now]: it is good until the closing or the opening
 * it names, and without one still to come only while it has just been given.
 */
fun LibraryLiveStatus.holdsAt(now: LocalDateTime): Boolean {
    val until = if (isOpen) closesAt else opensAt
    if (until != null && now.isBefore(until)) return true
    val answeredAt = answeredAt ?: return false
    val justGiven = !now.isBefore(answeredAt) &&
        answeredAt.toLocalDate() == now.toLocalDate() &&
        Duration.between(answeredAt, now) < FreshAnswer
    return justGiven && (until == null || !answeredAt.isBefore(until))
}

/**
 * Whether a library is open at [now], or null when nothing proves it either way. The [status]
 * answers while it holds; after that the timetable does, if [now]'s own day is in [hours] (or the
 * evening before runs on into it) and the answer has not shown it wrong the same day (an unusual
 * closing). An evening before that is not in [hours] and may run on proves nothing.
 */
fun libraryOpenAt(status: LibraryLiveStatus?, hours: LibraryWeekHours?, now: LocalDateTime): Boolean? {
    if (status != null) {
        if (status.holdsAt(now)) return status.isOpen
        val answeredAt = status.answeredAt
        if (answeredAt != null && answeredAt.toLocalDate() == now.toLocalDate()) {
            val then = hours?.openRangeAt(answeredAt)
            if ((then != null) != status.isOpen) return null
            if (status.closesAt != null && status.closesAt.toLocalTime() != then?.close) return null
        }
    }
    if (hours?.openRangeAt(now) != null) return true
    if (hours?.on(now.toLocalDate()) == null || hours.mayRunOnFromUnknownEvening(now)) return null
    return false
}

/** The opening range [now] falls in: one of its own day, or one of the evening before past midnight. */
fun LibraryWeekHours.openRangeAt(now: LocalDateTime): LibraryOpeningRange? {
    val time = now.toLocalTime()
    return on(now.toLocalDate())?.ranges?.firstOrNull {
        !time.isBefore(it.open) && (time.isBefore(it.close) || it.endsNextDay())
    } ?: on(now.toLocalDate().minusDays(1))?.ranges?.firstOrNull { it.endsNextDay() && time.isBefore(it.close) }
}

/**
 * Whether the evening before [now] is missing from these hours and may still be running: the library
 * has an evening past midnight, and [now] is before the latest of their closing times.
 */
private fun LibraryWeekHours.mayRunOnFromUnknownEvening(now: LocalDateTime): Boolean =
    on(now.toLocalDate().minusDays(1)) == null &&
        days.any { day -> day.ranges.any { it.endsNextDay() && now.toLocalTime().isBefore(it.close) } }

private fun LibraryWeekHours.on(date: LocalDate): LibraryDayHours? = days.firstOrNull { it.day == date }

private fun LibraryOpeningRange.endsNextDay(): Boolean = !close.isAfter(open)

/** Estimated crowd level reported by Affluences when no exact occupancy percentage is available. */
enum class LibraryCrowd { Fluid, Moderate, Dense }

/**
 * One range of the day's occupancy forecast curve.
 *
 * @property time Start of the forecast range.
 * @property endTime End of the forecast range; defaults to 30 minutes after [time] when omitted.
 * @property occupancyPercentage Forecast occupancy over that range.
 * @property rising Trend versus the previous point: true rising, false falling, null flat or
 * unknown.
 */
data class LibraryForecastPoint(
    val time: LocalTime,
    val occupancyPercentage: Int,
    val rising: Boolean?,
    val endTime: LocalTime = time.plusMinutes(30),
)

fun LibraryForecastPoint.toCrowdingSlot(): LibraryCrowdingSlot =
    LibraryCrowdingSlot(start = time, end = endTime, occupancyPercentage = occupancyPercentage)
