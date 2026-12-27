package it.unimib.indoornav.lab.format

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class RecordingIdTest {
    private val manifest = SessionManifest(
        app_version = "0",
        phone = PhoneInfo("A1", "Example 9", "16", "example"),
        capabilities = CapabilitiesInfo(barometer = true, gyroscope = true, wifi_rtt = false, arcore = false),
        setup = SetupManifestInfo("", "", "U14", 1, "E5", "hand-low", "guided"),
        clock = ClockInfo(wall_ms = 1_790_000_000_000, elapsed_ns = 123_456_789),
    )

    @Test
    fun `an old recording gets the id labtools gives it, whatever is corrected later`() {
        val expected = "fd66e903-625f-5096-b4d4-bf000535480a"
        assertEquals(expected, RecordingId.of(manifest))
        assertEquals(expected, RecordingId.of(manifest.copy(phone = manifest.phone.copy(label = "A3"), setup = manifest.setup.copy(test_id = "E6"))))
    }

    @Test
    fun `a recording that has an id keeps it, also through the file`() {
        val own = manifest.copy(recording_id = "its-own", venue_rev = 12, venue_edit = "b")
        assertEquals("its-own", RecordingId.of(SessionManifest.fromJsonString(own.toJsonString())))
        assertEquals(12, SessionManifest.fromJsonString(own.toJsonString()).venue_rev)
    }
}
