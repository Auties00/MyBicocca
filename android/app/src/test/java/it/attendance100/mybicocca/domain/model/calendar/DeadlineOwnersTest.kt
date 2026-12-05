package it.attendance100.mybicocca.domain.model.calendar

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.career.CareerId
import org.junit.Test

class DeadlineOwnersTest {

    private val l = CareerId(1)
    private val lm = CareerId(2)

    @Test
    fun `a course's id number names its activity code, never a part of another one`() {
        assertThat(DeadlineOwners.activityCodeOf("2627-1-F1802Q117-T1")).isEqualTo("F1802Q117")
        assertThat(DeadlineOwners.activityCodeOf("2526-2-E3101Q142")).isEqualTo("E3101Q142")
        assertThat(DeadlineOwners.activityCodeOf("Basi di dati")).isNull()
    }

    @Test
    fun `a deadline goes to the career that has its course, a host's included, else to the account`() {
        val owners = DeadlineOwners(
            courseCodes = mapOf(10 to "2627-1-F1802Q117", 11 to "2526-1-ESM02Q005", 12 to "2627-3-E3303M024", 13 to "SANDBOX"),
            careerCodes = mapOf(l to setOf("E3101Q142", "ESM02Q005"), lm to setOf("F1802Q117")),
        )
        assertThat(owners.scopesOf(10)).containsExactly(CalendarScope.Career(lm))
        assertThat(owners.scopesOf(11)).containsExactly(CalendarScope.Career(l))
        assertThat(owners.scopesOf(12)).containsExactly(CalendarScope.Account)
        assertThat(owners.scopesOf(13)).containsExactly(CalendarScope.Account)
        assertThat(owners.scopesOf(99)).containsExactly(CalendarScope.Account)
    }
}
