package it.attendance100.mybicocca.domain.model.library

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/** Coverage for what can still be said of a library some time after Affluences answered. */
class LibraryLiveStatusTest {

    private val thursday: LocalDate = LocalDate.of(2026, 6, 18)
    private val answeredAt: LocalDateTime = thursday.atTime(10, 30)

    private fun status(isOpen: Boolean, closesAt: LocalDateTime? = null, opensAt: LocalDateTime? = null) =
        LibraryLiveStatus(
            isOpen = isOpen,
            statusText = null,
            occupancyPercentage = null,
            crowdLevel = null,
            todayForecast = emptyList(),
            answeredAt = answeredAt,
            closesAt = closesAt,
            opensAt = opensAt,
        )

    private fun hours(vararg days: Pair<LocalDate, List<Pair<LocalTime, LocalTime>>>) = LibraryWeekHours(
        days.map { (day, ranges) ->
            LibraryDayHours(day, isToday = false, ranges = ranges.map { (open, close) -> LibraryOpeningRange(open, close) })
        },
    )

    private val nineToTen = listOf(LocalTime.of(9, 0) to LocalTime.of(22, 0))

    @Test
    fun `an open library is open until the closing time it was answered with`() {
        val open = status(isOpen = true, closesAt = thursday.atTime(22, 0))

        assertThat(libraryOpenAt(open, null, thursday.atTime(21, 59))).isTrue()
        assertThat(libraryOpenAt(open, null, thursday.atTime(22, 0))).isNull()
        assertThat(libraryOpenAt(open, null, thursday.plusDays(1).atTime(10, 30))).isNull()
    }

    @Test
    fun `a closed library is closed until the opening time it was answered with`() {
        val closed = status(isOpen = false, opensAt = thursday.plusDays(1).atTime(8, 30))

        assertThat(libraryOpenAt(closed, null, thursday.atTime(23, 0))).isFalse()
        assertThat(libraryOpenAt(closed, null, thursday.plusDays(1).atTime(8, 30))).isNull()
    }

    @Test
    fun `an answer without a time to come holds only while it is fresh`() {
        val open = status(isOpen = true)

        assertThat(libraryOpenAt(open, null, answeredAt)).isTrue()
        assertThat(libraryOpenAt(open, null, answeredAt.plusMinutes(4))).isTrue()
        assertThat(libraryOpenAt(open, null, answeredAt.plusMinutes(5))).isNull()
        assertThat(libraryOpenAt(open.copy(answeredAt = null), null, answeredAt)).isNull()

        val justBeforeMidnight = open.copy(answeredAt = thursday.atTime(23, 58))
        assertThat(libraryOpenAt(justBeforeMidnight, null, thursday.plusDays(1).atStartOfDay())).isNull()
    }

    @Test
    fun `the timetable of the same day answers once the status no longer does`() {
        val open = status(isOpen = true, closesAt = thursday.atTime(22, 0))
        val friday = thursday.plusDays(1)
        val hours = hours(thursday to nineToTen, friday to nineToTen)

        assertThat(libraryOpenAt(open, hours, thursday.atTime(22, 0))).isFalse()
        assertThat(libraryOpenAt(open, hours, friday.atTime(8, 59))).isFalse()
        assertThat(libraryOpenAt(open, hours, friday.atTime(9, 0))).isTrue()
        assertThat(libraryOpenAt(open, hours, friday.plusDays(1).atTime(10, 0))).isNull()
        assertThat(libraryOpenAt(null, hours, thursday.atTime(10, 0))).isTrue()
    }

    @Test
    fun `a timetable the answer contradicted the same day proves nothing`() {
        val hours = hours(thursday to nineToTen)
        val closedToday = status(isOpen = false)
        val closesEarly = status(isOpen = true, closesAt = thursday.atTime(13, 0))

        assertThat(libraryOpenAt(closedToday, hours, thursday.atTime(15, 0))).isNull()
        assertThat(libraryOpenAt(closesEarly, hours, thursday.atTime(15, 0))).isNull()
    }

    @Test
    fun `opening hours that end at or after midnight cover the evening`() {
        val hours = hours(thursday to listOf(LocalTime.of(9, 0) to LocalTime.MIDNIGHT))

        assertThat(libraryOpenAt(null, hours, thursday.atTime(23, 30))).isTrue()
    }

    @Test
    fun `a library open past midnight is still open on the next day until it closes`() {
        val friday = thursday.plusDays(1)
        val late = listOf(LocalTime.of(9, 0) to LocalTime.of(2, 0))
        val hours = hours(thursday to late, friday to nineToTen)

        assertThat(libraryOpenAt(null, hours, friday.atTime(0, 30))).isTrue()
        assertThat(libraryOpenAt(null, hours, friday.atTime(2, 0))).isFalse()
        // The answer given after midnight agrees with that evening, not with the new day's hours.
        val open = status(isOpen = true, closesAt = friday.atTime(2, 0)).copy(answeredAt = friday.atTime(0, 30))
        assertThat(libraryOpenAt(open, hours, friday.atTime(2, 0))).isFalse()

        val untilMidnight = hours(thursday to listOf(LocalTime.of(9, 0) to LocalTime.MIDNIGHT), friday to nineToTen)
        assertThat(libraryOpenAt(null, untilMidnight, friday.atTime(0, 0))).isFalse()
    }

    @Test
    fun `after midnight a library with late evenings is unknown while the evening before is missing`() {
        val oneAtNight = listOf(LocalTime.of(9, 0) to LocalTime.of(1, 0))
        val twoAtNight = listOf(LocalTime.of(9, 0) to LocalTime.of(2, 0))
        val fromToday = hours(
            thursday to nineToTen,
            thursday.plusDays(1) to twoAtNight,
            thursday.plusDays(2) to oneAtNight,
        )

        assertThat(libraryOpenAt(null, fromToday, thursday.atTime(0, 30))).isNull()
        assertThat(libraryOpenAt(null, fromToday, thursday.atTime(1, 59))).isNull()
        assertThat(libraryOpenAt(null, fromToday, thursday.atTime(2, 0))).isFalse()
        assertThat(libraryOpenAt(null, fromToday, thursday.atTime(22, 0))).isFalse()

        val withEveningBefore = LibraryWeekHours(hours(thursday.minusDays(1) to nineToTen).days + fromToday.days)
        assertThat(libraryOpenAt(null, withEveningBefore, thursday.atTime(0, 30))).isFalse()
    }

    @Test
    fun `after midnight a library without late evenings is closed even if the evening before is missing`() {
        val untilMidnight = listOf(LocalTime.of(9, 0) to LocalTime.MIDNIGHT)
        val fromToday = hours(thursday to nineToTen, thursday.plusDays(1) to untilMidnight)

        assertThat(libraryOpenAt(null, fromToday, thursday.atTime(0, 0))).isFalse()
        assertThat(libraryOpenAt(null, fromToday, thursday.atTime(0, 30))).isFalse()
    }
}
