package it.attendance100.mybicocca.data.calendar

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.Serializable
import org.junit.Test
import java.time.DayOfWeek
import java.time.LocalDate

/** The expander against `calendar/recurrence/cases.json`, shared with the web app. */
class RecurrenceExpanderFixtureTest {

    @Serializable
    private data class Series(
        val startDate: String,
        val endDate: String,
        val allDay: Boolean,
        val startTime: String? = null,
        val endTime: String? = null,
        val rrule: String? = null,
        val exDates: List<String>,
    )

    @Serializable
    private data class Case(
        val name: String,
        val series: Series,
        val rangeStart: String,
        val rangeEnd: String,
        val expected: List<String>? = null,
        val expectedCount: Int? = null,
        val expectedFirst: String? = null,
        val expectedLast: String? = null,
        val lastDate: String? = null,
    )

    @Serializable
    private data class Cases(val cases: List<Case>)

    private val cases = Fixtures.decode<Cases>("calendar/recurrence/cases.json").cases

    @Test
    fun `each case yields its occurrences and last date`() {
        assertThat(cases).isNotEmpty()
        for (case in cases) {
            val start = LocalDate.parse(case.series.startDate)
            val end = LocalDate.parse(case.series.endDate)
            val rule = case.series.rrule?.let { requireNotNull(RecurrenceRule.parse(it)) { "${case.name}: ${case.series.rrule}" } }
            val starts = RecurrenceExpander.starts(
                startDate = start,
                endDate = end,
                rule = rule,
                exDates = case.series.exDates.map(LocalDate::parse),
                rangeStart = LocalDate.parse(case.rangeStart),
                rangeEnd = LocalDate.parse(case.rangeEnd),
            ).map { it.toString() }
            if (case.expected != null) {
                assertWithMessage(case.name).that(starts).isEqualTo(case.expected)
            } else {
                assertWithMessage(case.name).that(starts.size).isEqualTo(case.expectedCount)
                assertWithMessage(case.name).that(starts.first()).isEqualTo(case.expectedFirst)
                assertWithMessage(case.name).that(starts.last()).isEqualTo(case.expectedLast)
            }
            assertWithMessage("${case.name} last date")
                .that(RecurrenceExpander.lastDate(start, end, rule)?.toString())
                .isEqualTo(case.lastDate)
        }
    }

    @Test
    fun `stored rules read back in their canonical form`() {
        val canonical = listOf(
            "FREQ=DAILY",
            "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=10",
            "FREQ=MONTHLY;BYMONTHDAY=31",
            "FREQ=YEARLY;UNTIL=20301224",
        )
        for (rule in canonical) {
            assertThat(RecurrenceRule.parse(rule)?.format()).isEqualTo(rule)
        }
        assertThat(RecurrenceRule.parse("byday=we,mo;freq=weekly;interval=1;wkst=MO")?.format())
            .isEqualTo("FREQ=WEEKLY;BYDAY=MO,WE")
        assertThat(RecurrenceRule.parse("FREQ=WEEKLY;BYDAY=SU,MO")!!.byDay)
            .containsExactly(DayOfWeek.MONDAY, DayOfWeek.SUNDAY)
    }

    @Test
    fun `rules outside the subset are not read`() {
        val outside = listOf(
            "",
            "FREQ=HOURLY",
            "FREQ=MONTHLY;BYDAY=1MO",
            "FREQ=DAILY;BYDAY=MO",
            "FREQ=MONTHLY;BYMONTHDAY=-1",
            "FREQ=WEEKLY;WKST=SU",
            "FREQ=YEARLY;BYMONTH=3",
            "FREQ=WEEKLY;UNTIL=20261216T080000Z",
            "FREQ=DAILY;COUNT=0",
            "FREQ=DAILY;FREQ=WEEKLY",
        )
        for (rule in outside) {
            assertWithMessage(rule).that(RecurrenceRule.parse(rule)).isNull()
        }
    }
}
