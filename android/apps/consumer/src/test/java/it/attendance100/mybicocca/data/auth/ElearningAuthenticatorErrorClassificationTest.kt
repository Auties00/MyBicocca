package it.attendance100.mybicocca.data.auth

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import org.junit.Test

/**
 * Verifies how Moodle web-service errors from `tool_mobile_get_autologin_key` map onto typed
 * [ElearningSessionRenewalException] subclasses while preserving the root cause.
 */
class ElearningAuthenticatorErrorClassificationTest {

    @Test
    fun `autologinkeygenerationlockout maps to RateLimited with the 6-minute cooldown`() {
        val cause = MoodleException(200, "autologinkeygenerationlockout", "Too many requests")

        val classified = ElearningAuthenticator.classifyAutologinError(cause)

        assertThat(classified).isInstanceOf(ElearningSessionRenewalException.RateLimited::class.java)
        val rateLimited = classified as ElearningSessionRenewalException.RateLimited
        assertThat(rateLimited.retryAfter).isEqualTo(ElearningAuthenticator.AUTOLOGIN_COOLDOWN)
        assertThat(rateLimited.cause).isSameInstanceAs(cause)
    }

    @Test
    fun `invalidtoken, invalidprivatetoken, and accessexception map to InvalidToken`() {
        listOf(
            MoodleException.INVALID_TOKEN,
            "invalidprivatetoken",
            MoodleException.ACCESS_EXCEPTION,
        ).forEach { code ->
            val cause = MoodleException(200, code, "Rejected")

            val classified = ElearningAuthenticator.classifyAutologinError(cause)

            assertThat(classified).isInstanceOf(ElearningSessionRenewalException.InvalidToken::class.java)
            assertThat(classified.cause).isSameInstanceAs(cause)
        }
    }

    @Test
    fun `unknown Moodle error codes map to Failed`() {
        val cause = MoodleException(500, "unexpectederror", "Server error")

        val classified = ElearningAuthenticator.classifyAutologinError(cause)

        assertThat(classified).isInstanceOf(ElearningSessionRenewalException.Failed::class.java)
        assertThat(classified.cause).isSameInstanceAs(cause)
    }
}
