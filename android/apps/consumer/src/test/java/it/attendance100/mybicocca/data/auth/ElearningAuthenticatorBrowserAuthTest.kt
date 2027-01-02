package it.attendance100.mybicocca.data.auth

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import kotlin.io.encoding.Base64

class ElearningAuthenticatorBrowserAuthTest {

    private val authenticator = ElearningAuthenticator()

    @Test
    fun `createBrowserLoginUrl includes service passport and custom url scheme`() {
        val url = authenticator.createBrowserLoginUrl(passport = "abc123")

        assertThat(url).startsWith("https://elearning.unimib.it/admin/tool/mobile/launch.php?")
        assertThat(url).contains("service=moodle_mobile_app")
        assertThat(url).contains("passport=abc123")
        assertThat(url).contains("urlscheme=mybicocca")
    }

    @Test
    fun `parseCallbackUri extracts wsToken and privateToken from moodle mobile payload`() {
        val encoded = Base64.encode("sig:::ws-token-123:::priv-token-456".encodeToByteArray())

        val result = authenticator.parseCallbackUri("mybicocca://token=$encoded")

        assertThat(result).isEqualTo(ElearningLogin(wsToken = "ws-token-123", privateToken = "priv-token-456"))
    }

    @Test
    fun `parseCallbackUri accepts payload without private token`() {
        val encoded = Base64.encode("sig:::ws-token-only".encodeToByteArray())

        val result = authenticator.parseCallbackUri("mybicocca://token=$encoded")

        assertThat(result).isEqualTo(ElearningLogin(wsToken = "ws-token-only", privateToken = null))
    }

    @Test
    fun `parseCallbackUri returns null for malformed callback`() {
        assertThat(authenticator.parseCallbackUri("mybicocca://invalid")).isNull()
        assertThat(authenticator.parseCallbackUri("mybicocca://token=not-base64!!!")).isNull()
    }
}
