package it.attendance100.mybicocca.data.calendar.ics

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.Serializable
import org.junit.Test
import java.time.LocalDate

/** Imported rules against `calendar/recurrence/expand-cases.json`, shared with the web app. */
class IcsRecurrenceFixtureTest {

    @Serializable
    private data class Case(
        val name: String,
        val start: String,
        val rrule: String,
        val windowStart: String,
        val windowEnd: String,
        val kept: Boolean? = null,
        val expected: List<String>? = null,
        val invalid: Boolean = false,
    )

    @Serializable
    private data class Cases(val cases: List<Case>)

    private val cases = Fixtures.decode<Cases>("calendar/recurrence/expand-cases.json").cases

    @Test
    fun `each rule is kept, expanded or refused as the fixture says, on the same days`() {
        assertThat(cases).isNotEmpty()
        for (case in cases) {
            val read = IcsRecurrence.read(case.rrule, startTime = null, hasRdates = false)
            if (case.invalid) {
                assertWithMessage(case.name).that(read).isEqualTo(IcsRule.Invalid)
                continue
            }
            assertWithMessage("${case.name} kept").that(read is IcsRule.Kept).isEqualTo(case.kept)
            val spec = when (read) {
                is IcsRule.Kept -> read.rule.toSpec()
                is IcsRule.Expanded -> read.spec
                IcsRule.Invalid -> error("${case.name}: refused")
            }
            val windowStart = LocalDate.parse(case.windowStart)
            val windowEnd = LocalDate.parse(case.windowEnd)
            val dates = spec.dates(LocalDate.parse(case.start), from = windowStart)
                .takeWhile { it <= windowEnd }
                .filter { it >= windowStart }
                .map { it.toString() }
                .toList()
            assertWithMessage(case.name).that(dates).isEqualTo(case.expected)
        }
    }
}
