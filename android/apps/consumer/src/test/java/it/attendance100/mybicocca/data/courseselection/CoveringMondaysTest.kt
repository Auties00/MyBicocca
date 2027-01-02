package it.attendance100.mybicocca.data.courseselection

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import java.time.LocalDate
import java.time.YearMonth

class CoveringMondaysTest {

    @Test
    fun `a month starting midweek begins with the Monday of the month before`() {
        assertThat(YearMonth.of(2026, 12).coveringMondays()).containsExactly(
            LocalDate.of(2026, 11, 30),
            LocalDate.of(2026, 12, 7),
            LocalDate.of(2026, 12, 14),
            LocalDate.of(2026, 12, 21),
            LocalDate.of(2026, 12, 28),
        ).inOrder()
    }

    @Test
    fun `a month starting on Monday begins with its first day`() {
        assertThat(YearMonth.of(2027, 2).coveringMondays()).containsExactly(
            LocalDate.of(2027, 2, 1),
            LocalDate.of(2027, 2, 8),
            LocalDate.of(2027, 2, 15),
            LocalDate.of(2027, 2, 22),
        ).inOrder()
    }
}
