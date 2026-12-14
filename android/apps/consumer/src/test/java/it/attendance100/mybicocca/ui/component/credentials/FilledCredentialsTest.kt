package it.attendance100.mybicocca.ui.component.credentials

import com.google.common.truth.Truth.assertThat
import org.junit.Test

class FilledCredentialsTest {

    @Test
    fun `insertedLength tells a fill from typing`() {
        assertThat(insertedLength("", "secret")).isEqualTo(6)
        assertThat(insertedLength("secre", "secret")).isEqualTo(1)
        assertThat(insertedLength("secret", "secre")).isEqualTo(0)
        assertThat(insertedLength("old-password", "new-password")).isEqualTo(3)
        assertThat(insertedLength("m.rossi", "l.bianchi@campus.unimib.it")).isAtLeast(4)
    }

    @Test
    fun `a fill of both fields matches until either changes`() {
        val filled = FilledCredentials()
        filled.onEmailChange("", "a@b.it")
        filled.onPasswordChange("", "secret", "a@b.it")

        assertThat(filled.matches("a@b.it", "secret")).isTrue()
        assertThat(filled.matches("a@b.it", "secret2")).isFalse()
        assertThat(filled.matches("c@d.it", "secret")).isFalse()
    }

    @Test
    fun `a filled password keeps the email that was already shown`() {
        val filled = FilledCredentials()
        "a@b.it".indices.forEach { filled.onEmailChange("a@b.it".take(it), "a@b.it".take(it + 1)) }
        filled.onPasswordChange("", "secret", "a@b.it")

        assertThat(filled.matches("a@b.it", "secret")).isTrue()
    }

    @Test
    fun `editing and retyping the filled password still matches`() {
        val filled = FilledCredentials()
        filled.onPasswordChange("", "secret", "a@b.it")
        filled.onPasswordChange("secret", "secre", "a@b.it")
        filled.onPasswordChange("secre", "secret", "a@b.it")

        assertThat(filled.matches("a@b.it", "secret")).isTrue()
    }

    @Test
    fun `typed credentials never match`() {
        val filled = FilledCredentials()
        "pw12".indices.forEach { filled.onPasswordChange("pw12".take(it), "pw12".take(it + 1), "a@b.it") }

        assertThat(filled.matches("a@b.it", "pw12")).isFalse()
    }

    @Test
    fun `emails compare after normalization`() {
        val filled = FilledCredentials { it.trim().lowercase() }
        filled.onEmailChange("", "A@B.it")
        filled.onPasswordChange("", "secret", "A@B.it")

        assertThat(filled.matches(" a@b.it ", "secret")).isTrue()
    }
}
