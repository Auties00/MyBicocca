package it.attendance100.mybicocca.data.elearning

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/**
 * Verifies in-place `MoodleSession` cookie rotation on [ElearningApi] without closing or
 * rebuilding the underlying HTTP clients.
 */
class ElearningApiSessionCookieTest {

    @Test
    fun `moodleSessionCookie can be seeded, rotated in place, and cleared`() {
        ElearningApi(moodleSessionCookie = "initial").use { api ->
            assertThat(api.moodleSessionCookie).isEqualTo("initial")

            api.updateMoodleSessionCookie("rotated")
            assertThat(api.moodleSessionCookie).isEqualTo("rotated")

            api.updateMoodleSessionCookie("   ")
            assertThat(api.moodleSessionCookie).isNull()

            api.updateMoodleSessionCookie("restored")
            assertThat(api.moodleSessionCookie).isEqualTo("restored")

            api.updateMoodleSessionCookie(null)
            assertThat(api.moodleSessionCookie).isNull()
        }
    }

    @Test
    fun `closing ElearningApi clears the stored MoodleSession cookie`() {
        val api = ElearningApi(moodleSessionCookie = "active")
        assertThat(api.moodleSessionCookie).isEqualTo("active")

        api.close()
        assertThat(api.moodleSessionCookie).isNull()
    }
}
