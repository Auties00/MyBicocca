package it.attendance100.mybicocca.data.calendar

import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.Serializable
import org.junit.Test

/** Snapshot names against the fixture the web app's exporter is checked on too. */
class SnapshotTextTest {

    @Serializable
    private data class Case(val input: String, val expected: String)

    @Serializable
    private data class Cases(val cases: List<Case>)

    @Test
    fun `names in capitals get the web app's title case and others stay as written`() {
        for (case in Fixtures.decode<Cases>("calendar/snapshot-names.json").cases) {
            assertWithMessage(case.input).that(SnapshotText.name(case.input)).isEqualTo(case.expected)
        }
    }
}
