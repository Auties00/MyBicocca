package it.attendance100.mybicocca.data.auth

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** The turns Esse3 leaves a credential in a minute, as its answers report them. */
class Esse3BudgetTest {
    private var now = 1_000_000L
    private val budget = Esse3Budget { now }

    @Test
    fun `nothing is held back before Esse3 has said how many requests are left`() {
        repeat(100) { assertThat(budget.tryStart()).isEqualTo(0L) }
    }

    @Test
    fun `calls go while turns are left beyond the reserve`() {
        budget.observe(remaining = 10, resetSeconds = 30)

        assertThat(budget.tryStart()).isEqualTo(0L)
        budget.finished()
    }

    @Test
    fun `the last turns are left alone until the minute starts over`() {
        budget.observe(remaining = 2, resetSeconds = 30)

        val wait = budget.tryStart()
        assertThat(wait).isAtLeast(30_000L)
        assertThat(wait).isLessThan(31_000L)

        now += wait
        assertThat(budget.tryStart()).isEqualTo(0L)
    }

    @Test
    fun `calls in flight count against the turns left`() {
        budget.observe(remaining = 5, resetSeconds = 30)

        assertThat(budget.tryStart()).isEqualTo(0L)
        assertThat(budget.tryStart()).isEqualTo(0L)
        assertThat(budget.tryStart()).isEqualTo(0L)
        // Three are out and two must stay: the fourth waits.
        assertThat(budget.tryStart()).isGreaterThan(0L)

        budget.finished()
        assertThat(budget.tryStart()).isEqualTo(0L)
    }

    @Test
    fun `an answer that arrives late does not raise the count`() {
        budget.observe(remaining = 3, resetSeconds = 30)
        now += 100
        budget.observe(remaining = 9, resetSeconds = 30)

        assertThat(budget.tryStart()).isEqualTo(0L)
        assertThat(budget.tryStart()).isGreaterThan(0L)
    }

    @Test
    fun `a new minute starts the count over`() {
        budget.observe(remaining = 0, resetSeconds = 5)
        now += 6_000
        budget.observe(remaining = 59, resetSeconds = 59)

        assertThat(budget.tryStart()).isEqualTo(0L)
    }

    @Test
    fun `a 429 uses up the minute when Esse3 said when it ends`() {
        assertThat(budget.exhausted()).isFalse()

        budget.observe(remaining = 20, resetSeconds = 12)
        assertThat(budget.exhausted()).isTrue()
        assertThat(budget.tryStart()).isAtLeast(12_000L)
    }
}
