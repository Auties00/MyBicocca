package it.attendance100.mybicocca.core.observability

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import java.util.Random

/**
 * Coverage for the diagnostic id helpers: ids have the web's shape (ten Crockford base32
 * characters), each random byte maps to one character, and the support code is the id split in
 * two groups of five.
 */
class DiagnosticIdTest {

    /** A [Random] whose bytes are [bytes], to pin the byte-to-character mapping. */
    private class FixedBytes(private val bytes: ByteArray) : Random() {
        override fun nextBytes(target: ByteArray) {
            bytes.copyInto(target, endIndex = target.size)
        }
    }

    @Test
    fun `a new id is ten Crockford base32 characters`() {
        repeat(200) {
            val id = newDiagnosticId()

            assertThat(id).matches("[0-9A-HJKMNP-TV-Z]{10}")
            assertThat(isDiagnosticId(id)).isTrue()
        }
    }

    @Test
    fun `each byte becomes the character its low five bits pick`() {
        val bytes = byteArrayOf(0, 1, 9, 10, 17, 18, 31, 32, -1, 0x7F)

        assertThat(newDiagnosticId(FixedBytes(bytes))).isEqualTo("019AHJZ0ZZ")
    }

    @Test
    fun `ids differ between calls`() {
        val ids = List(100) { newDiagnosticId() }.toSet()

        assertThat(ids).hasSize(100)
    }

    @Test
    fun `isDiagnosticId rejects other shapes`() {
        assertThat(isDiagnosticId(null)).isFalse()
        assertThat(isDiagnosticId("")).isFalse()
        assertThat(isDiagnosticId("ABCDE1234")).isFalse()
        assertThat(isDiagnosticId("ABCDE123456")).isFalse()
        assertThat(isDiagnosticId("abcde12345")).isFalse()
        assertThat(isDiagnosticId("ABCDE1234I")).isFalse()
        assertThat(isDiagnosticId("ABCDE-1234")).isFalse()
        assertThat(isDiagnosticId("ABCDE12345")).isTrue()
    }

    @Test
    fun `supportCode splits the id into two groups of five`() {
        assertThat(supportCode("ABCDE12345")).isEqualTo("ABCDE-12345")
        assertThat(supportCode("0123456789")).isEqualTo("01234-56789")
    }
}
